import { describe, expect, it } from 'vitest';
import { kvRateLimitStore, memoryRateLimitStore, consumeOtpRequest, OTP_REQUEST_LIMIT } from './rate-limit';

describe('consumeOtpRequest', () => {
  it('allows 5 requests per IP and per email, then limits', async () => {
    const store = memoryRateLimitStore();
    for (let i = 0; i < OTP_REQUEST_LIMIT; i += 1) {
      expect(await consumeOtpRequest(store, '203.0.113.8', 'Owner@Example.com')).toBe('ok');
    }
    expect(await consumeOtpRequest(store, '203.0.113.8', 'other@example.com')).toBe('limited');
    expect(await consumeOtpRequest(store, '198.51.100.4', 'owner@example.com')).toBe('limited');
  });

  it('stores counts in KV', async () => {
    const rows = new Map<string, string>();
    const kv = {
      async get(key: string, type: 'json') {
        const raw = rows.get(key);
        if (raw == null) return null;
        return type === 'json' ? (JSON.parse(raw) as { count: number; resetAt: number }) : null;
      },
      async put(key: string, value: string) {
        rows.set(key, value);
      },
    };
    const store = kvRateLimitStore(kv);
    expect((await store.increment('otp:ip:1', 60_000)).count).toBe(1);
    expect((await store.increment('otp:ip:1', 60_000)).count).toBe(2);
  });
});
