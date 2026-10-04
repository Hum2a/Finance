import { normalizeEmail } from './allowlist';

export const OTP_REQUEST_LIMIT = 5;
export const OTP_REQUEST_WINDOW_MS = 15 * 60 * 1000;

export type RateHit = { count: number; limited: boolean };

export type RateLimitStore = {
  increment(key: string, windowMs: number): Promise<RateHit>;
};

type Bucket = { count: number; resetAt: number };

/** `limit` is for local test servers only; production always uses OTP_REQUEST_LIMIT. */
export function memoryRateLimitStore(limit = OTP_REQUEST_LIMIT): RateLimitStore {
  const buckets = new Map<string, Bucket>();
  return {
    async increment(key, windowMs) {
      return hit(buckets, key, windowMs, Date.now(), limit);
    },
  };
}

type KvLike = {
  get(key: string, type: 'json'): Promise<Bucket | null>;
  put(key: string, value: string, options: { expirationTtl: number }): Promise<void>;
};

export function kvRateLimitStore(kv: KvLike): RateLimitStore {
  return {
    async increment(key, windowMs) {
      const now = Date.now();
      const current = await kv.get(key, 'json');
      if (!current || current.resetAt <= now) {
        const next = { count: 1, resetAt: now + windowMs };
        await kv.put(key, JSON.stringify(next), {
          expirationTtl: Math.max(60, Math.ceil(windowMs / 1000)),
        });
        return { count: 1, limited: false };
      }
      const count = current.count + 1;
      await kv.put(key, JSON.stringify({ count, resetAt: current.resetAt }), {
        expirationTtl: Math.max(60, Math.ceil((current.resetAt - now) / 1000)),
      });
      return { count, limited: count > OTP_REQUEST_LIMIT };
    },
  };
}

export async function consumeOtpRequest(
  store: RateLimitStore,
  ip: string,
  email: string,
): Promise<'ok' | 'limited'> {
  const ipHit = await store.increment(`otp:ip:${ip}`, OTP_REQUEST_WINDOW_MS);
  const emailHit = await store.increment(
    `otp:email:${normalizeEmail(email)}`,
    OTP_REQUEST_WINDOW_MS,
  );
  if (ipHit.limited || emailHit.limited) return 'limited';
  return 'ok';
}

export function clientIp(headers: Headers): string {
  const forwarded = headers.get('cf-connecting-ip') ?? headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  return first || 'unknown';
}

function hit(buckets: Map<string, Bucket>, key: string, windowMs: number, now: number, limit = OTP_REQUEST_LIMIT): RateHit {
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { count: 1, limited: false };
  }
  current.count += 1;
  return { count: current.count, limited: current.count > limit };
}
