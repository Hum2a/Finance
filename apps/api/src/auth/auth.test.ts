import { PGlite } from '@electric-sql/pglite';
import { AUTH_SCHEMA_SQL, authSchema, user, verification, type FinanceAuthDb } from '@finance/db';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { LOGIN_MESSAGE } from '@finance/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from '../app';
import type { LoginEmail } from './email';
import { memoryRateLimitStore } from './rate-limit';

const origin = 'http://127.0.0.1:8787';
const allowed = 'owner@humza.website';
const secret = 'test-secret-at-least-32-characters-long';

async function testDb() {
  const client = new PGlite();
  await client.exec(AUTH_SCHEMA_SQL);
  await client.exec(`
    CREATE TABLE IF NOT EXISTS audit_events (
      id text PRIMARY KEY,
      user_id text REFERENCES "user"(id) ON DELETE CASCADE,
      action text NOT NULL,
      entity text,
      entity_id text,
      detail text,
      ip text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  return drizzle(client, { schema: authSchema });
}

function buildApp(db: Awaited<ReturnType<typeof testDb>>, sent: LoginEmail[]) {
  const deps: AppDeps = {
    openDb: () => ({ db: db as unknown as FinanceAuthDb }),
    secret,
    resendApiKey: 're_test',
    webOrigin: origin,
    secureCookies: false,
    rateLimit: memoryRateLimitStore(),
    sendEmail: async (message) => {
      sent.push(message);
    },
  };
  return createApp(() => deps);
}

function headers(extra?: HeadersInit): Headers {
  const result = new Headers(extra);
  result.set('origin', origin);
  result.set('content-type', 'application/json');
  return result;
}

describe('login allowlist', () => {
  let db: Awaited<ReturnType<typeof testDb>>;
  let sent: LoginEmail[];

  beforeEach(async () => {
    db = await testDb();
    sent = [];
  });

  it('returns 429 after 5 requests from the same IP', async () => {
    const app = buildApp(db, sent);
    for (let i = 0; i < 5; i += 1) {
      const response = await app.request('/api/auth/login/request', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ email: `person${i}@example.com` }),
      });
      expect(response.status).toBe(200);
    }
    const limited = await app.request('/api/auth/login/request', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: 'again@example.com' }),
    });
    expect(limited.status).toBe(429);
    expect(sent).toHaveLength(5);
  });

  it('sends one email for any valid address and the same message', async () => {
    const app = buildApp(db, sent);
    const response = await app.request('/api/auth/login/request', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: 'someone-else@example.com' }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: LOGIN_MESSAGE });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('someone-else@example.com');
    expect(sent[0]?.otp).toMatch(/^\d{6}$/);
    expect(sent[0]?.url).toContain('/api/auth/magic-link/verify');
  });

  it('rejects an invalid email without sending', async () => {
    const app = buildApp(db, sent);
    const response = await app.request('/api/auth/login/request', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    expect(response.status).toBe(400);
    expect(sent).toEqual([]);
  });

  it('sends one email with the code and the link for the allowed address', async () => {
    const app = buildApp(db, sent);
    const response = await app.request('/api/auth/login/request', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email: 'Owner@humza.website' }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: LOGIN_MESSAGE });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.otp).toMatch(/^\d{6}$/);
    expect(sent[0]?.url).toContain('/api/auth/magic-link/verify');
    expect(sent[0]?.to).toBe(allowed);
  });
});

describe('OTP rules', () => {
  let db: Awaited<ReturnType<typeof testDb>>;
  let sent: LoginEmail[];

  beforeEach(async () => {
    db = await testDb();
    sent = [];
  });

  it('rejects an expired code', async () => {
    const app = buildApp(db, sent);
    await requestLogin(app);
    await db.update(verification).set({ expiresAt: new Date(Date.now() - 60_000) });

    const response = await signIn(app, sent[0]?.otp ?? '');
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'OTP_EXPIRED' });
  });

  it('locks the code after 5 failed attempts', async () => {
    const app = buildApp(db, sent);
    await requestLogin(app);
    const otp = sent[0]?.otp ?? '';
    const wrong = otp === '000000' ? '111111' : '000000';

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await signIn(app, wrong);
      expect(response.status).toBe(400);
    }

    const locked = await signIn(app, otp);
    expect(locked.status).toBe(403);
    await expect(locked.json()).resolves.toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
  });

  it('creates the user on the first successful code', async () => {
    const app = buildApp(db, sent);
    await requestLogin(app);
    const response = await signIn(app, sent[0]?.otp ?? '');
    expect(response.status).toBe(200);
    const rows = await db.select().from(user).where(eq(user.email, allowed));
    expect(rows).toHaveLength(1);
  });
});

describe('sign-in origin', () => {
  it('accepts the http site origin Wrangler uses for the local Worker', async () => {
    const db = await testDb();
    const app = buildApp(db, []);
    const response = await signInFrom(app, 'http://finance.humza.website');
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'INVALID_OTP' });
  });

  it('rejects a foreign origin', async () => {
    const db = await testDb();
    const app = buildApp(db, []);
    const response = await signInFrom(app, 'https://evil.example');
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: 'INVALID_ORIGIN' });
  });
});

describe('requireAuth', () => {
  it('returns 401 without a session', async () => {
    const db = await testDb();
    const app = buildApp(db, []);
    const response = await app.request('/api/me');
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
    expect(response.headers.get('X-Request-Id')).toBeTruthy();
  });
});

async function requestLogin(app: ReturnType<typeof buildApp>) {
  const response = await app.request('/api/auth/login/request', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ email: allowed }),
  });
  expect(response.status).toBe(200);
}

async function signIn(app: ReturnType<typeof buildApp>, otp: string) {
  return app.request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ email: allowed, otp }),
  });
}

async function signInFrom(app: ReturnType<typeof buildApp>, requestOrigin: string) {
  const requestHeaders = headers({
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'sec-fetch-dest': 'empty',
  });
  requestHeaders.set('origin', requestOrigin);
  requestHeaders.set('cookie', 'better-auth.session_token=not-a-session');
  return app.request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: requestHeaders,
    body: JSON.stringify({ email: allowed, otp: '000000' }),
  });
}
