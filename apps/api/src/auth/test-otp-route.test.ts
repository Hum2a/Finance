import { PGlite } from '@electric-sql/pglite';
import { AUTH_SCHEMA_SQL, authSchema, type FinanceAuthDb } from '@finance/db';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from '../app';
import type { LoginEmail } from './email';
import { memoryRateLimitStore } from './rate-limit';

const origin = 'http://127.0.0.1:8787';
const allowed = 'owner@humza.website';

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

function buildApp(db: Awaited<ReturnType<typeof testDb>>, sent: LoginEmail[], testOtpHook: boolean) {
  const deps: AppDeps = {
    openDb: () => ({ db: db as unknown as FinanceAuthDb }),
    secret: 'test-secret-at-least-32-characters-long',
    allowedEmail: allowed,
    resendApiKey: 're_test',
    webOrigin: origin,
    secureCookies: false,
    rateLimit: memoryRateLimitStore(),
    testOtpHook,
    sendEmail: async (message) => {
      sent.push(message);
    },
  };
  return createApp(() => deps);
}

describe('OTP test route', () => {
  let db: Awaited<ReturnType<typeof testDb>>;

  beforeEach(async () => {
    db = await testDb();
  });

  it('returns 404 when the hook is off', async () => {
    const app = buildApp(db, [], false);
    const response = await app.request('/api/auth/test/otp?email=owner@humza.website');
    expect(response.status).toBe(404);
    const body = (await response.json()) as { otp?: string };
    expect(body.otp).toBeUndefined();
  });

  it('returns the code captured at send time when the hook is on', async () => {
    const sent: LoginEmail[] = [];
    const app = buildApp(db, sent, true);
    const requested = await app.request('/api/auth/login/request', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'Owner@humza.website' }),
    });
    expect(requested.status).toBe(200);
    const response = await app.request('/api/auth/test/otp?email=owner@humza.website');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ otp: sent[0]?.otp });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('sets the security headers on a public response', async () => {
    const app = buildApp(db, [], false);
    const response = await app.request('/api/health');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(response.headers.get('strict-transport-security')).toContain('max-age=31536000');
  });
});
