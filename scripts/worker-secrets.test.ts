import { describe, expect, it } from 'vitest';
import {
  generateBetterAuthSecret,
  generateVapidKeys,
  mergeDevVars,
  parseDotenv,
  resolveWorkerSecrets,
  selectWorkerSecrets,
} from './worker-secrets';

describe('worker secrets', () => {
  it('parses dotenv assignments and ignores comments', () => {
    const parsed = parseDotenv('# note\nDATABASE_URL="postgres://db"\nexport RESEND_API_KEY=re_test\n\n');
    expect(parsed).toEqual({
      DATABASE_URL: 'postgres://db',
      RESEND_API_KEY: 're_test',
    });
  });

  it('uploads only the worker secrets and reports missing names', () => {
    const selected = selectWorkerSecrets({
      DATABASE_URL: 'postgres://db',
      DATABASE_URL_UNPOOLED: 'postgres://direct',
      NEON_BRANCH: 'production',
      WEB_ORIGIN: 'https://finance.example.com',
      RESEND_API_KEY: '',
    });
    expect(selected.secrets).toEqual({ DATABASE_URL: 'postgres://db' });
    expect(selected.missing).toEqual(['RESEND_API_KEY', 'BETTER_AUTH_SECRET']);
  });

  it('lets the process environment override the file', () => {
    const selected = resolveWorkerSecrets(
      { DATABASE_URL: 'postgres://file', RESEND_API_KEY: 're_file', BETTER_AUTH_SECRET: 'file-secret' },
      { DATABASE_URL: 'postgres://process' },
    );
    expect(selected.missing).toEqual([]);
    expect(selected.secrets.DATABASE_URL).toBe('postgres://process');
  });

  it('updates secret lines in .dev.vars without dropping the OTP hook', () => {
    const merged = mergeDevVars(
      '# local\nDATABASE_URL=\nWEB_ORIGIN=http://127.0.0.1:5173\nOTP_TEST_HOOK=1\n',
      { DATABASE_URL: 'postgres://db', RESEND_API_KEY: 're_test' },
    );
    expect(merged).toBe(
      '# local\nDATABASE_URL=postgres://db\nWEB_ORIGIN=http://127.0.0.1:5173\nOTP_TEST_HOOK=1\nRESEND_API_KEY=re_test\n',
    );
  });

  it('uploads optional VAPID secrets only when present', () => {
    const base = {
      DATABASE_URL: 'postgres://example',
      RESEND_API_KEY: 're_test',
      BETTER_AUTH_SECRET: 'secret',
    };
    expect(selectWorkerSecrets(base).missing).toEqual([]);
    expect(selectWorkerSecrets(base).secrets).not.toHaveProperty('VAPID_PUBLIC_KEY');
    const withVapid = selectWorkerSecrets({
      ...base,
      VAPID_PUBLIC_KEY: 'public',
      VAPID_PRIVATE_KEY: 'private',
    });
    expect(withVapid.secrets).toMatchObject({
      VAPID_PUBLIC_KEY: 'public',
      VAPID_PRIVATE_KEY: 'private',
    });
    expect(withVapid.missing).toEqual([]);
  });

  it('generates a VAPID pair with RFC 8292 key sizes', () => {
    const keys = generateVapidKeys();
    const publicBytes = Buffer.from(keys.VAPID_PUBLIC_KEY, 'base64url');
    const privateBytes = Buffer.from(keys.VAPID_PRIVATE_KEY, 'base64url');
    expect(publicBytes).toHaveLength(65);
    expect(publicBytes[0]).toBe(0x04);
    expect(privateBytes).toHaveLength(32);
    expect(generateVapidKeys().VAPID_PUBLIC_KEY).not.toBe(keys.VAPID_PUBLIC_KEY);
  });

  it('generates a Better Auth secret of at least 32 characters', () => {
    const first = generateBetterAuthSecret();
    const second = generateBetterAuthSecret();
    expect(first.length).toBeGreaterThanOrEqual(32);
    expect(first).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(second).not.toBe(first);
  });
});
