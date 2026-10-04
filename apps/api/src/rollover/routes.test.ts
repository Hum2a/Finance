import { PGlite } from '@electric-sql/pglite';
import { accounts, auditEvents, balanceSnapshots, contributions, providers, rateHistory, schema, user } from '@finance/db';
import { activityBalances, addCalendarDays, contributionSchema, londonDate } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { HttpError } from '../savings/http';
import { registerRolloverRoutes } from './routes';

const client = new PGlite();
const db = drizzle(client, { schema });
const app = new Hono<ApiEnv>();
app.use('*', async (c, next) => {
  c.set('db', db as never);
  c.set('user', { id: 'owner', email: 'owner@example.com', name: 'Owner' });
  await next();
});
app.onError((error, c) => c.json({ error: error.message }, error instanceof HttpError ? error.status : 500));
registerRolloverRoutes(app);

const today = londonDate();
const maturesOn = addCalendarDays(today, -2);
const post = (path: string, body: unknown) =>
  app.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

beforeAll(async () => {
  await client.exec(migrationSql());
  for (const id of ['owner', 'other'])
    await db.insert(user).values({ id, name: id, email: `${id}@example.com`, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
  await db.insert(providers).values({ id: 'bank', userId: 'owner', name: 'Bank', colour: '#123456' });
  await db.insert(providers).values({ id: 'other-bank', userId: 'other', name: 'Other', colour: '#123456' });
});

beforeEach(async () => {
  await db.delete(contributions);
  await db.delete(balanceSnapshots);
  await db.delete(rateHistory);
  await db.delete(accounts);
  await db.insert(accounts).values([
    { id: 'bond', userId: 'owner', providerId: 'bank', name: 'Bond', type: 'fixed_term', openedOn: '2025-01-01', maturesOn },
    { id: 'easy', userId: 'owner', providerId: 'bank', name: 'Easy', type: 'easy_access', openedOn: '2025-01-01' },
    { id: 'theirs', userId: 'other', providerId: 'other-bank', name: 'Theirs', type: 'easy_access', openedOn: '2025-01-01' },
  ]);
  await db.insert(balanceSnapshots).values([
    { id: 's1', userId: 'owner', accountId: 'bond', balancePence: 1_000_000, recordedOn: '2025-01-01' },
    { id: 's2', userId: 'owner', accountId: 'easy', balancePence: 50_000, recordedOn: '2025-01-01' },
  ]);
});

async function balances(ids: string[]) {
  const [snapshots, entries] = await Promise.all([db.select().from(balanceSnapshots), db.select().from(contributions)]);
  return activityBalances({
    from: today,
    to: today,
    snapshots,
    entries: entries.map((row) => contributionSchema.parse({ ...row })),
    accountIds: ids,
  });
}

describe('POST /api/accounts/:id/rollover', () => {
  it('rolls into an existing account with interest, in one go', async () => {
    const response = await post('/api/accounts/bond/rollover', {
      finalBalancePence: 1_045_000,
      movedOn: addCalendarDays(maturesOn, 1),
      logInterest: true,
      destinationAccountId: 'easy',
    });
    expect(response.status).toBe(201);
    const [bond] = await db.select().from(accounts).where(eq(accounts.id, 'bond'));
    expect(bond).toMatchObject({ status: 'matured', rolledIntoAccountId: 'easy' });
    const interest = await db.select().from(contributions).where(eq(contributions.kind, 'interest'));
    expect(interest.map((row) => row.amountPence)).toEqual([45_000]);
    const result = await balances(['bond', 'easy']);
    expect(result.byAccount.bond?.[0]?.balancePence).toBe(0);
    expect(result.byAccount.easy?.[0]?.balancePence).toBe(1_095_000);
    const audit = await db.select().from(auditEvents).where(eq(auditEvents.action, 'rollover'));
    expect(JSON.parse(audit[0]!.detail!)).toEqual({ fromAccountId: 'bond', toAccountId: 'easy', amountPence: 1_045_000 });
  });

  it('opens a new account for the money', async () => {
    const response = await post('/api/accounts/bond/rollover', {
      finalBalancePence: 1_000_000,
      movedOn: maturesOn,
      newAccount: { providerId: 'bank', name: 'New Easy', type: 'easy_access', aerBps: 450 },
    });
    expect(response.status).toBe(201);
    const { destinationAccountId } = (await response.json()) as { destinationAccountId: string };
    const [created] = await db.select().from(accounts).where(eq(accounts.id, destinationAccountId));
    expect(created).toMatchObject({ name: 'New Easy', openedOn: maturesOn, status: 'active' });
    const rates = await db.select().from(rateHistory).where(eq(rateHistory.accountId, destinationAccountId));
    expect(rates.map((row) => row.aerBps)).toEqual([450]);
    const result = await balances(['bond', destinationAccountId]);
    expect(result.byAccount[destinationAccountId]?.[0]?.balancePence).toBe(1_000_000);
    expect(result.total[0]?.balancePence).toBe(1_000_000);
  });

  it('refuses another user’s destination, an account not yet matured, and leaves nothing behind', async () => {
    expect((await post('/api/accounts/bond/rollover', { finalBalancePence: 1, movedOn: maturesOn, destinationAccountId: 'theirs' })).status).toBe(404);
    await db.update(accounts).set({ maturesOn: addCalendarDays(today, 10) }).where(eq(accounts.id, 'bond'));
    expect((await post('/api/accounts/bond/rollover', { finalBalancePence: 1, movedOn: today, destinationAccountId: 'easy' })).status).toBe(400);
    expect(await db.select().from(contributions)).toEqual([]);
    const [bond] = await db.select().from(accounts).where(and(eq(accounts.id, 'bond'), eq(accounts.userId, 'owner')));
    expect(bond?.status).toBe('active');
  });
});
