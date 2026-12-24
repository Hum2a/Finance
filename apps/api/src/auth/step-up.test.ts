import { PGlite } from '@electric-sql/pglite';
import { schema, setRlsContext, session as sessionTable, type FinanceAuthDb, type RlsContext } from '@finance/db';
import { presetPermissions } from '@finance/shared';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import { createApp } from '../app';
import type { LoginEmail } from '../auth/email';
import { memoryRateLimitStore } from '../auth/rate-limit';
import { FRESH_SESSION_MAX_AGE_MS } from '../savings/http';

const origin = 'http://127.0.0.1:8787';
const secret = 'step-up-secret-at-least-32-characters-long';
const client = new PGlite();
const db = drizzle(client, { schema });
const sent: LoginEmail[] = [];
const app = createApp(() => ({
  openDb: () => ({ db: db as unknown as FinanceAuthDb, setContext: (ctx: RlsContext) => setRlsContext(db, ctx) }),
  secret,
  resendApiKey: 're_test',
  webOrigin: origin,
  secureCookies: false,
  rateLimit: memoryRateLimitStore(100),
  sendEmail: async (message) => { sent.push(message); },
}));

async function signIn(email: string): Promise<string> {
  await app.request('/api/auth/login/request', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const response = await app.request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email, otp: sent.at(-1)?.otp ?? '' }),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers.getSetCookie().map((v) => v.split(';')[0]).find((v) => v?.includes('session_token'));
  expect(cookie).toBeTruthy();
  return cookie!;
}

const json = (cookie: string) => ({ cookie, origin, 'content-type': 'application/json' });

beforeAll(async () => {
  await client.exec(migrationSql());
  await client.exec('SET ROLE finance_app');
});

describe('fresh-session step-up (PRJ-2055)', () => {
  it('allows sensitive actions on a fresh session and blocks them once stale', async () => {
    const cookie = await signIn('stepup@example.com');

    // Fresh session can create, reveal, and rotate an API token.
    const created = await app.request('/api/tokens', {
      method: 'POST',
      headers: json(cookie),
      body: JSON.stringify({ name: 'StepUpTest', permissions: presetPermissions('read') }),
    });
    expect(created.status).toBe(201);
    const { token } = await created.json() as { token: { id: string } };

    expect((await app.request(`/api/tokens/${token.id}/reveal`, { method: 'POST', headers: json(cookie), body: '{}' })).status).toBe(200);
    expect((await app.request(`/api/tokens/${token.id}/rotate`, { method: 'POST', headers: json(cookie), body: '{}' })).status).toBe(200);

    // Create a goal so we can verify archive works on stale session while confirm=true is blocked.
    const goalRes = await app.request('/api/goals', {
      method: 'POST',
      headers: json(cookie),
      body: JSON.stringify({ name: 'Emergency Fund', targetPence: 500_000, targetDate: '2028-12-31', accountIds: [] }),
    });
    expect(goalRes.status).toBe(201);
    const { id: goalId } = await goalRes.json() as { id: string };

    // Age the session past FRESH_SESSION_MAX_AGE_MS.
    const staleDate = new Date(Date.now() - FRESH_SESSION_MAX_AGE_MS - 60_000);
    await db.update(sessionTable).set({ createdAt: staleDate }).where(sql`true`);

    // Sensitive actions are refused with 403 FRESH_SESSION_REQUIRED.
    for (const req of [
      app.request('/api/tokens', {
        method: 'POST',
        headers: json(cookie),
        body: JSON.stringify({ name: 'Blocked', permissions: presetPermissions('read') }),
      }),
      app.request(`/api/tokens/${token.id}/reveal`, { method: 'POST', headers: json(cookie), body: '{}' }),
      app.request(`/api/tokens/${token.id}/rotate`, { method: 'POST', headers: json(cookie), body: '{}' }),
      app.request('/api/backup/restore', { method: 'POST', headers: json(cookie), body: '{}' }),
      app.request(`/api/goals/${goalId}?confirm=true`, { method: 'DELETE', headers: json(cookie) }),
    ]) {
      const res = await req;
      expect(res.status).toBe(403);
      const body = await res.json() as { error: string };
      expect(body.error).toContain('signing in again');
    }

    // Non-destructive archive (no confirm=true) still succeeds on a stale session.
    expect((await app.request(`/api/goals/${goalId}`, { method: 'DELETE', headers: json(cookie) })).status).toBe(200);
  });
});
