import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  schema,
  session,
  user,
  setRlsContext,
  type FinanceAuthDb,
} from '@finance/db';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import { createApp } from '../app';
import { memoryRateLimitStore } from './rate-limit';
import { sessionTokenFromRequest } from './session-cookie';
import type { LoginEmail } from './email';

const pg = new PGlite(),
  db = drizzle(pg, { schema });
const origin = 'http://localhost:8787',
  secret = 'session-persistence-test-secret-long-enough',
  sent: LoginEmail[] = [];
const app = createApp(() => ({
  openDb: () => ({
    db: db as unknown as FinanceAuthDb,
    setContext: (ctx) => setRlsContext(db, ctx),
  }),
  secret,
  webOrigin: origin,
  secureCookies: false,
  resendApiKey: 're_test',
  rateLimit: memoryRateLimitStore(100),
  sendEmail: async (message) => {
    sent.push(message);
  },
}));
beforeAll(async () => {
  await pg.exec(migrationSql());
});
beforeEach(async () => {
  vi.restoreAllMocks();
  sent.length = 0;
  await pg.exec('RESET ROLE');
  await db.delete(user);
  await pg.exec('SET ROLE finance_app');
  await setRlsContext(db, {});
});
afterAll(async () => {
  await pg.close();
});
async function signIn() {
  const headers = { origin, 'content-type': 'application/json' },
    email = 'session@example.com';
  expect(
    (
      await app.request('/api/auth/login/request', {
        method: 'POST',
        headers,
        body: JSON.stringify({ email }),
      })
    ).status
  ).toBe(200);
  const result = await app.request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, otp: sent.at(-1)!.otp }),
  });
  expect(result.status).toBe(200);
  const cookie = result.headers
    .getSetCookie()
    .find((value) => value.startsWith('better-auth.session_token='))!;
  expect(cookie).toMatch(/Max-Age=7776000/i);
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Lax/i);
  return cookie.split(';')[0]!;
}
async function setExpiry(cookie: string, expiresAt: Date) {
  const token = await sessionTokenFromRequest(
    new Request(`${origin}/`, { headers: { cookie } }),
    secret
  );
  await setRlsContext(db, { sessionToken: token });
  await db
    .update(session)
    .set({ expiresAt, updatedAt: new Date(Date.now() - 88 * 86400000) })
    .where(eq(session.token, token!));
  return token!;
}
describe('persistent authenticated sessions with forced row security', () => {
  for (const path of ['/api/me', '/api/auth/get-session'])
    it(`renews the browser cookie as well as the database expiry on ${path}`, async () => {
      const cookie = await signIn(),
        token = await setExpiry(cookie, new Date(Date.now() + 2 * 86400000));
      const response = await app.request(path, { headers: { cookie } });
      expect(response.status).toBe(200);
      const renewed = response.headers
        .getSetCookie()
        .find((value) => value.startsWith('better-auth.session_token='));
      expect(renewed).toMatch(/Max-Age=7776000/i);
      expect(renewed).toMatch(/HttpOnly/i);
      await setRlsContext(db, { sessionToken: token });
      const [row] = await db
        .select()
        .from(session)
        .where(eq(session.token, token));
      expect(row!.expiresAt.getTime()).toBeGreaterThan(
        Date.now() + 89 * 86400000
      );
      const next = await app.request('/api/me', {
        headers: { cookie: renewed!.split(';')[0]! },
      });
      expect(next.status).toBe(200);
      expect(
        next.headers
          .getSetCookie()
          .some((value) => value.startsWith('better-auth.session_token='))
      ).toBe(false);
      expect(next.headers.get('cache-control')).toContain('no-store');
    });
  it('returns a retryable failure rather than logging out a valid session when a session read fails', async () => {
    const cookie = await signIn();
    const fail = vi.spyOn(db, 'select').mockImplementationOnce(() => {
      throw Error('Temporary test database interruption');
    });
    const failed = await app.request('/api/me', { headers: { cookie } });
    fail.mockRestore();
    expect(failed.status).toBe(503);
    expect(failed.headers.get('retry-after')).toBe('5');
    expect(failed.headers.getSetCookie()).toEqual([]);
    expect(await failed.json()).toEqual({
      error: 'Could not check your sign-in. Try again shortly.',
    });
    expect((await app.request('/api/me', { headers: { cookie } })).status).toBe(
      200
    );
  });
  it('rejects genuinely expired sessions and sends the clearing cookie to the browser', async () => {
    const cookie = await signIn();
    await setExpiry(cookie, new Date(Date.now() - 1000));
    const expired = await app.request('/api/me', { headers: { cookie } });
    expect(expired.status).toBe(401);
    expect(
      expired.headers
        .getSetCookie()
        .some((value) => /session_token=.*Max-Age=0/i.test(value))
    ).toBe(true);
    expect(
      (await app.request('/api/accounts', { headers: { cookie } })).status
    ).toBe(401);
  });
  it('honours explicit sign-out and declines malformed session cookies', async () => {
    const cookie = await signIn();
    expect(
      (
        await app.request('/api/auth/sign-out', {
          method: 'POST',
          headers: { cookie, origin, 'content-type': 'application/json' },
          body: '{}',
        })
      ).status
    ).toBe(200);
    expect((await app.request('/api/me', { headers: { cookie } })).status).toBe(
      401
    );
    for (const value of ['%broken', 'unsigned', `token.${'!'.repeat(43)}=`])
      expect(
        (
          await app.request('/api/me', {
            headers: { cookie: `better-auth.session_token=${value}` },
          })
        ).status
      ).toBe(401);
  });
});
