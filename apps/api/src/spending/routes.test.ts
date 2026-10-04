import { PGlite } from '@electric-sql/pglite';
import { accounts, contributions, providers, schema, transactions, user } from '@finance/db';
import { categorySchema, importResponseSchema, transactionSchema } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { HttpError } from '../savings/http';
import { registerSpendingRoutes } from './routes';

const client = new PGlite();
const db = drizzle(client, { schema });
const app = new Hono<ApiEnv>();
app.use('*', async (c, next) => {
  c.set('db', db as never);
  c.set('user', { id: 'owner', email: 'owner@example.com', name: 'Owner' });
  await next();
});
app.onError((error, c) => c.json({ error: error.message }, error instanceof HttpError ? error.status : 500));
registerSpendingRoutes(app);

const send = (path: string, method: string, body: unknown) =>
  app.request(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const row = (patch: Record<string, unknown> = {}) => ({
  postedOn: '2026-09-02',
  amountPence: -5_610,
  description: 'TESCO STORES',
  merchant: 'Tesco',
  categoryId: null,
  externalRef: null,
  ...patch,
});

beforeAll(async () => {
  await client.exec(migrationSql());
  for (const id of ['owner', 'other']) {
    await db.insert(user).values({ id, name: id, email: `${id}@example.com`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await db.insert(providers).values({ id: `${id}-bank`, userId: id, name: 'Monzo', colour: '#000' });
    await db.insert(accounts).values({ id: `${id}-current`, userId: id, providerId: `${id}-bank`, name: 'Current', type: 'current_account', openedOn: '2020-01-01' });
  }
});

beforeEach(async () => {
  await db.delete(transactions);
});

describe('spending routes', () => {
  it('seeds default categories once', async () => {
    const first = categorySchema.array().parse(await (await app.request('/api/categories')).json());
    const second = categorySchema.array().parse(await (await app.request('/api/categories')).json());
    expect(first.length).toBeGreaterThan(5);
    expect(second.map((category) => category.id)).toEqual(first.map((category) => category.id));
    expect(first.some((category) => category.kind === 'transfer')).toBe(true);
  });

  it('re-imports rows with a reference idempotently and holds back unreferenced duplicates', async () => {
    const body = {
      accountId: 'owner-current',
      source: 'monzo_csv',
      filename: 'monzo.csv',
      rowCount: 3,
      rows: [row({ externalRef: 'tx_1', description: 'PRET' }), row(), row({ description: 'tesco  stores ' })],
    };
    const first = importResponseSchema.parse(await (await send('/api/imports', 'POST', body)).json());
    expect(first).toMatchObject({ imported: 2, duplicates: 1 });
    const again = importResponseSchema.parse(await (await send('/api/imports', 'POST', body)).json());
    expect(again).toMatchObject({ imported: 0, duplicates: 3 });
    const forced = importResponseSchema.parse(
      await (await send('/api/imports', 'POST', { ...body, rows: [{ ...row(), force: true }] })).json(),
    );
    expect(forced.imported).toBe(1);
    expect(await db.select().from(transactions)).toHaveLength(3);
    expect(await db.select().from(contributions)).toEqual([]);
  });

  it('refuses another user’s account and ignores another user’s category', async () => {
    const theirs = await send('/api/imports', 'POST', { accountId: 'other-current', source: 'emma_csv', filename: 'x.csv', rowCount: 1, rows: [row()] });
    expect(theirs.status).toBe(404);
    const ok = await send('/api/imports', 'POST', {
      accountId: 'owner-current',
      source: 'emma_csv',
      filename: 'x.csv',
      rowCount: 1,
      rows: [row({ categoryId: 'not-mine' })],
    });
    expect(ok.status).toBe(201);
    const [saved] = await db.select().from(transactions);
    expect(saved?.categoryId).toBeNull();
  });

  it('recategorises, creates a rule, and streams the CSV export', async () => {
    await send('/api/imports', 'POST', { accountId: 'owner-current', source: 'emma_csv', filename: 'x.csv', rowCount: 1, rows: [row()] });
    const categories = categorySchema.array().parse(await (await app.request('/api/categories')).json());
    const groceries = categories.find((category) => category.name === 'Groceries')!;
    const [saved] = await db.select().from(transactions);
    const patched = transactionSchema.parse(await (await send(`/api/transactions/${saved!.id}`, 'PATCH', { categoryId: groceries.id })).json());
    expect(patched.categoryId).toBe(groceries.id);
    expect((await send('/api/category-rules', 'POST', { match: 'equals', pattern: 'Tesco', field: 'merchant', categoryId: groceries.id })).status).toBe(201);
    const csv = await (await app.request('/api/export/transactions.csv')).text();
    expect(csv.split('\n')[0]).toContain('postedOn');
    expect(csv).toContain('TESCO STORES');
    const listed = transactionSchema.array().parse(await (await app.request('/api/transactions?q=tesco&from=2026-09-01&to=2026-09-30')).json());
    expect(listed).toHaveLength(1);
    expect(await db.select().from(transactions).where(eq(transactions.userId, 'other'))).toEqual([]);
  });
});
