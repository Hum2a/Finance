import { describe, expect, it } from 'vitest';
import { authTrustedOrigins, consumePasskeyAttempt, relyingParty } from './passkey';
import { memoryRateLimitStore } from './rate-limit';

describe('relyingParty', () => {
  it('uses the production hostname and exact origin', () => {
    expect(relyingParty('https://finance.humza.website')).toEqual({
      rpID: 'finance.humza.website',
      origins: ['https://finance.humza.website'],
      rpName: 'Finance',
    });
  });

  it('maps local loopback origins to localhost, since an IP cannot be an RP ID', () => {
    expect(relyingParty('http://127.0.0.1:5173')).toMatchObject({
      rpID: 'localhost',
      origins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    });
    expect(relyingParty('http://localhost:5173/')).toMatchObject({ rpID: 'localhost', origins: ['http://localhost:5173'] });
  });
});

describe('authTrustedOrigins', () => {
  it('trusts the http route origin that local Wrangler substitutes for port 8787', () => {
    expect(authTrustedOrigins('http://127.0.0.1:5173')).toEqual([
      'http://127.0.0.1:5173',
      'http://localhost:5173',
      'http://finance.humza.website',
      'https://finance.humza.website',
    ]);
  });

  it('keeps production passkey origins on https while still accepting the http route', () => {
    expect(relyingParty('https://finance.humza.website').origins).toEqual(['https://finance.humza.website']);
    expect(authTrustedOrigins('https://finance.humza.website')).toEqual([
      'https://finance.humza.website',
      'http://finance.humza.website',
    ]);
  });
});

describe('consumePasskeyAttempt', () => {
  it('allows five attempts per IP in the window', async () => {
    const store = memoryRateLimitStore();
    const results = [];
    for (let attempt = 0; attempt < 6; attempt += 1) results.push(await consumePasskeyAttempt(store, '203.0.113.9'));
    expect(results).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'limited']);
    expect(await consumePasskeyAttempt(store, '203.0.113.10')).toBe('ok');
  });
});
