import { PGlite } from '@electric-sql/pglite';
import {
  accounts,
  auditEvents,
  providers,
  schema,
  setRlsContext,
  user,
  userSettings,
  type FinanceAuthDb,
  type RlsContext,
} from '@finance/db';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import { createApp } from '../app';
import type { LoginEmail } from './email';
import { memoryRateLimitStore } from './rate-limit';

const origin = 'http://127.0.0.1:8787';
const secret = 'rls-secret-at-least-32-characters-long';
const client = new PGlite();
const db = drizzle(client, { schema });
const sent: LoginEmail[] = [];

const app = createApp(() => ({
  openDb: () => ({
    db: db as unknown as FinanceAuthDb,
    setContext: (ctx: RlsContext) => setRlsContext(db, ctx),
  }),
  secret,
  resendApiKey: 're_test',
  webOrigin: origin,
  secureCookies: false,
  rateLimit: memoryRateLimitStore(100),
  sendEmail: async (message) => {
    sent.push(message);
  },
}));

beforeAll(async () => {
  await client.exec(migrationSql());
  await client.exec('SET ROLE finance_app');
  const now = new Date();
  await setRlsContext(db, { loginEmail: 'alice@example.com' });
  await db.insert(user).values({
    id: 'alice',
    name: 'Alice',
    email: 'alice@example.com',
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  await setRlsContext(db, { loginEmail: 'bob@example.com' });
  await db.insert(user).values({
    id: 'bob',
    name: 'Bob',
    email: 'bob@example.com',
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  await setRlsContext(db, { userId: 'alice' });
  await db.insert(providers).values({ id: 'alice-bank', userId: 'alice', name: 'Alice bank', colour: '#123456' });
  await db.insert(accounts).values({
    id: 'alice-account',
    userId: 'alice',
    providerId: 'alice-bank',
    name: 'Alice private saver',
    type: 'easy_access',
    openedOn: '2026-01-01',
  });
  await db.insert(userSettings).values({ userId: 'alice', dateOfBirth: '1990-01-02' });
  await db.insert(auditEvents).values({ id: 'alice-audit', userId: 'alice', action: 'login', detail: 'alice-only' });
});

describe('row level security', () => {
  it('returns only the bound user when a query has no user filter', async () => {
    await setRlsContext(db, { userId: 'bob' });
    expect(await db.select().from(accounts)).toEqual([]);
    expect(await db.select().from(userSettings)).toEqual([]);
    expect(await db.select().from(auditEvents)).toEqual([]);

    await setRlsContext(db, { userId: 'alice' });
    const rows = await db.select().from(accounts);
    expect(rows.map((row) => row.id)).toEqual(['alice-account']);
  });

  it('rejects an insert for a different user', async () => {
    await setRlsContext(db, { userId: 'bob' });
    const failed = await db
      .insert(accounts)
      .values({
        id: 'stolen',
        userId: 'alice',
        providerId: 'alice-bank',
        name: 'Stolen',
        type: 'easy_access',
        openedOn: '2026-01-01',
      })
      .then(
        () => null,
        (error: unknown) => error,
      );
    const cause = failed instanceof Error && failed.cause instanceof Error ? failed.cause.message : '';
    expect(`${failed instanceof Error ? failed.message : ''} ${cause}`).toMatch(/row-level security/i);
    expect(await db.select().from(accounts)).toEqual([]);
  });

  it('creates an account for a new email and hides other people', async () => {
    const cookie = await signIn('carol@example.com');
    const me = await app.request('/api/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ user: { email: 'carol@example.com' } });
    const accountsResponse = await app.request('/api/accounts', { headers: { cookie } });
    expect(JSON.stringify(await accountsResponse.json())).not.toContain('Alice private saver');
  });

  it('creates an account from a magic link', async () => {
    const requested = await app.request('/api/auth/login/request', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'dave@example.com' }),
    });
    expect(requested.status).toBe(200);
    const url = new URL(sent.at(-1)?.url ?? 'http://127.0.0.1/missing');
    const response = await app.request(`${url.pathname}${url.search}`, { headers: { origin } });
    expect(response.status).toBe(302);
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .find((value) => value?.includes('session_token'));
    expect(cookie).toBeTruthy();
    const me = await app.request('/api/me', { headers: { cookie: cookie! } });
    expect(await me.json()).toMatchObject({ user: { email: 'dave@example.com' } });
  });

  it('lets a second email sign in without reading the first user', async () => {
    const cookie = await signIn('bob@example.com');
    const accountsResponse = await app.request('/api/accounts', { headers: { cookie } });
    expect(accountsResponse.status).toBe(200);
    expect(JSON.stringify(await accountsResponse.json())).not.toContain('Alice private saver');

    const settings = await app.request('/api/settings', { headers: { cookie } });
    expect(settings.status).toBe(200);
    expect(JSON.stringify(await settings.json())).not.toContain('1990-01-02');

    const audit = await app.request('/api/audit', { headers: { cookie } });
    expect(audit.status).toBe(200);
    expect(JSON.stringify(await audit.json())).not.toContain('alice-only');
  });
});

async function signIn(email: string): Promise<string> {
  const requested = await app.request('/api/auth/login/request', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  expect(requested.status).toBe(200);
  const otp = sent.at(-1)?.otp ?? '';
  const response = await app.request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email, otp }),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .find((value) => value?.includes('session_token'));
  expect(cookie).toBeTruthy();
  return cookie!;
}
