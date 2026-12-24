import { PGlite } from '@electric-sql/pglite';
import { accounts, balanceSnapshots, contributions, providers, rateHistory, schema, transactions, user } from '@finance/db';
import { interestReportSchema, londonDate, ukTaxYear } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { Hono } from 'hono';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { registerInterestRoutes } from './routes';

const client = new PGlite();
const db = drizzle(client, { schema });
const app = new Hono<ApiEnv>();
app.use('*', async (c, next) => {
  c.set('db', db as never);
  c.set('user', { id: 'owner', email: 'owner@example.com', name: 'Owner' });
  await next();
});
registerInterestRoutes(app);
const today = londonDate();

beforeAll(async () => {
  await client.exec(migrationSql());
  for (const id of ['owner', 'other']) {
    await db.insert(user).values({ id, name: id, email: `${id}@example.com`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await db.insert(providers).values({ id: `${id}-bank`, userId: id, name: 'Bank', colour: '#123456' });
    await db.insert(accounts).values({
      id: `${id}-saver`,
      userId: id,
      providerId: `${id}-bank`,
      name: 'Saver',
      type: 'easy_access',
      openedOn: '2026-01-01',
    });
    await db.insert(balanceSnapshots).values({ id: `${id}-balance`, userId: id, accountId: `${id}-saver`, balancePence: 100_000, recordedOn: '2026-01-01' });
    await db.insert(rateHistory).values({ id: `${id}-rate`, userId: id, accountId: `${id}-saver`, aerBps: 400, effectiveFrom: '2026-01-01' });
    await db.insert(transactions).values({
      id: `${id}-imported-interest`,
      userId: id,
      accountId: `${id}-saver`,
      postedOn: today,
      amountPence: 203,
      description: 'Interest for last month',
      source: 'emma_csv',
    });
    await db.insert(contributions).values({
      id: `${id}-interest`,
      userId: id,
      accountId: `${id}-saver`,
      amountPence: id === 'owner' ? 300 : 99_999,
      contributedOn: today,
      taxYear: ukTaxYear(today),
      kind: 'interest',
      affectsBalance: true,
    });
  }
});

describe('GET /api/interest', () => {
  it('reports only my accounts and interest', async () => {
    const response = await app.request('/api/interest');
    expect(response.status).toBe(200);
    const body = interestReportSchema.parse(await response.json());
    expect(body.accounts.map((row) => row.accountId)).toEqual(['owner-saver']);
    expect(body.headline.allTimePence).toBe(503);
    expect(body.accounts[0]?.expectedPence).toBeGreaterThan(0);
  });
});
