import { PGlite } from '@electric-sql/pglite';
import { accounts, auditEvents, balanceSnapshots, contributions, providers, schema, setRlsContext, user } from '@finance/db';
import { activityBalances, pennyChallengeSchema, type PennyChallengeConfig } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { HttpError } from '../savings/http';
import { contributionJson, snapshotJson } from '../savings/rows';
import { replaceUserData } from '../data/restore';
import { registerPennyChallengeRoutes } from './routes';
import { catchUpPennyChallenges, configurePennyChallenge } from './service';

const client = new PGlite();
const db = drizzle(client, { schema });
const app = new Hono<ApiEnv>();
app.use('*', async (c, next) => { c.set('db', db as never); c.set('user', { id: 'owner', email: 'owner@example.com', name: 'Owner' }); await next(); });
app.onError((error, c) => c.json({ error: error.message }, error instanceof HttpError ? error.status : 500));
registerPennyChallengeRoutes(app);
const config: PennyChallengeConfig = { enabled: true, startOn: '2026-04-04', lengthDays: 365, incrementPence: 1, openingBalancePence: 0 };
const configure = (patch: Partial<PennyChallengeConfig> = {}, today = '2026-04-06') => configurePennyChallenge(db as never, 'owner', 'pot', { ...config, ...patch }, today);
const catchUp = (today: string) => catchUpPennyChallenges(db as never, 'owner', today);

beforeAll(async () => {
  await client.exec(migrationSql());
  for (const id of ['owner', 'other']) {
    await db.insert(user).values({ id, email: `${id}@example.com`, name: id, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await db.insert(providers).values({ id: `${id}-bank`, userId: id, name: `${id} Bank`, colour: '#32684b' });
  }
});
beforeEach(async () => {
  await client.exec('RESET ROLE; ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS reject_challenge_test;');
  await db.delete(accounts);
  await db.delete(auditEvents);
  for (const [id, userId] of [['pot', 'owner'], ['private', 'other']] as const) {
    await db.insert(accounts).values({ id, userId, providerId: `${userId}-bank`, name: id, type: 'easy_access', openedOn: '2026-01-01' });
  }
  await client.exec('SET ROLE finance_app');
  await setRlsContext(db, { userId: 'owner' });
});
afterAll(async () => { await client.close(); });

describe('login-triggered daily saver persistence', () => {
  it('catches up once with exact daily payments, London tax years and an explicit opening checkpoint', async () => {
    await configure();
    expect((await catchUp('2026-04-06')).updates).toEqual([]);
    const next = await catchUp('2026-04-08');
    expect(next.updates).toEqual([{ accountId: 'pot', days: 2, amountPence: 9 }]);
    expect((await catchUp('2026-04-08')).updates).toEqual([]);
    const entries = await db.select().from(contributions);
    expect(entries.map((row) => row.amountPence).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    expect(entries.find((row) => row.contributedOn === '2026-04-05')?.taxYear).toBe('2025/26');
    expect(entries.find((row) => row.contributedOn === '2026-04-06')?.taxYear).toBe('2026/27');
    expect(entries.every((row) => row.note?.includes('Calculated') && !row.isPlanned)).toBe(true);
    const snapshots = await db.select().from(balanceSnapshots);
    expect(snapshots).toHaveLength(1);
    expect(activityBalances({ entries: entries.map(contributionJson), snapshots: snapshots.map(snapshotJson), from: '2026-04-08', to: '2026-04-08', accountIds: ['pot'] }).total[0]?.balancePence).toBe(15);
  });
  it('treats same-day bank statements as authoritative and only adds later days', async () => {
    await db.insert(balanceSnapshots).values({ id: 'statement', userId: 'owner', accountId: 'pot', recordedOn: '2026-04-05', balancePence: 1000 });
    await configure();
    const entries = await db.select().from(contributions);
    expect(entries.map((entry) => entry.amountPence)).toEqual([3]);
    expect((await db.select().from(balanceSnapshots))[0]?.balancePence).toBe(1000);
    await db.insert(balanceSnapshots).values({ id: 'later', userId: 'owner', accountId: 'pot', recordedOn: '2026-04-08', balancePence: 1500 });
    expect((await catchUp('2026-04-09')).updates).toEqual([{ accountId: 'pot', days: 1, amountPence: 6 }]);
    expect((await db.select().from(contributions)).map((entry) => entry.contributedOn)).toEqual(['2026-04-06', '2026-04-09']);
  });
  it('preserves matching manual deposits and never resurrects a user-deleted calculated payment', async () => {
    await db.insert(contributions).values({ id: 'manual', userId: 'owner', accountId: 'pot', amountPence: 2, contributedOn: '2026-04-05', taxYear: '2025/26', kind: 'deposit', affectsBalance: true });
    await configure();
    expect(await db.select().from(contributions)).toHaveLength(3);
    await db.delete(contributions).where(eq(contributions.id, 'penny:pot:2026-04-06'));
    await catchUp('2026-04-06');
    expect(await db.select().from(contributions)).toHaveLength(2);
  });
  it('pauses without deleting history and resumes missed days, capped at the end', async () => {
    await configure();
    await configure({ enabled: false });
    expect((await catchUp('2026-04-09')).updates).toEqual([]);
    await configure({}, '2026-04-09');
    expect(await db.select().from(contributions)).toHaveLength(6);
    await catchUp('2028-01-01');
    expect(await db.select().from(contributions)).toHaveLength(365);
    expect((await catchUp('2028-01-02')).updates).toEqual([]);
    expect(pennyChallengeSchema.parse((await db.select().from(accounts).where(eq(accounts.id, 'pot')))[0]?.pennyChallenge).processedThrough).toBe('2027-04-03');
  });
  it('does not run before a future start or on archived accounts', async () => {
    await configure({ startOn: '2027-01-01' });
    expect(await db.select().from(balanceSnapshots)).toHaveLength(0);
    await db.update(accounts).set({ archivedAt: new Date() }).where(eq(accounts.id, 'pot'));
    expect((await catchUp('2027-01-02')).updates).toEqual([]);
  });
  it('enforces row security, rejects ineligible accounts and keeps the checkpoint server-owned', async () => {
    const payload = (value: unknown) => ({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    expect((await app.request('/api/accounts/private/penny-challenge', payload(config))).status).toBe(404);
    expect((await app.request('/api/accounts/pot/penny-challenge', payload({ ...config, processedThrough: '2026-10-04' }))).status).toBe(400);
    await db.update(accounts).set({ type: 'pension_sipp' }).where(eq(accounts.id, 'pot'));
    await expect(configure()).rejects.toThrow('cash account');
    expect(await db.select().from(contributions)).toHaveLength(0);
  });
  it('rolls back configuration, deposits, cursor and opening balance if auditing fails', async () => {
    await client.exec("RESET ROLE; ALTER TABLE audit_events ADD CONSTRAINT reject_challenge_test CHECK (entity <> 'penny_challenge'); SET ROLE finance_app;");
    await expect(configure()).rejects.toThrow();
    expect((await db.select().from(accounts).where(eq(accounts.id, 'pot')))[0]?.pennyChallenge).toBeNull();
    expect(await db.select().from(contributions)).toHaveLength(0);
    expect(await db.select().from(balanceSnapshots)).toHaveLength(0);
  });
  it('preserves a restored challenge cursor and disables tracking when an old backup omits it', async () => {
    await configure();
    const row = (await db.select().from(accounts).where(eq(accounts.id, 'pot')))[0]!;
    const { accountJson, providerJson } = await import('../savings/rows');
    const { backupSchema } = await import('@finance/shared');
    const backup = backupSchema.parse({ version: 4, providers: (await db.select().from(providers)).map(providerJson), accounts: [accountJson(row)],
      balanceSnapshots: (await db.select().from(balanceSnapshots)).map(snapshotJson), rateHistory: [], contributions: (await db.select().from(contributions)).map(contributionJson) });
    await replaceUserData(db as never, 'owner', backup);
    expect((await catchUp('2026-04-06')).updates).toEqual([]);
    const oldAccount = { ...backup.accounts[0] }; delete oldAccount.pennyChallenge;
    await replaceUserData(db as never, 'owner', backupSchema.parse({ ...backup, version: 1, accounts: [oldAccount] }));
    expect((await db.select().from(accounts).where(eq(accounts.id, 'pot')))[0]?.pennyChallenge).toBeNull();
  });
});
