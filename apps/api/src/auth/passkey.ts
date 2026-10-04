import type { RateLimitStore } from './rate-limit';
import { OTP_REQUEST_WINDOW_MS } from './rate-limit';

/**
 * WebAuthn relying party from `WEB_ORIGIN`. In production the hostname is the
 * RP ID (`finance.humza.website`) and the only accepted origin. Locally an IP
 * cannot be an RP ID, so `127.0.0.1` and `localhost` both map to `localhost`,
 * and passkeys are used from http://localhost with the same port.
 */
export function relyingParty(webOrigin: string): { rpID: string; origins: string[]; rpName: string } {
  const url = new URL(webOrigin);
  const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (!loopback) return { rpID: url.hostname, origins: [url.origin], rpName: 'Finance' };
  const localhost = `${url.protocol}//localhost${url.port ? `:${url.port}` : ''}`;
  return { rpID: 'localhost', origins: [...new Set([localhost, url.origin])], rpName: 'Finance' };
}

/** Passkey sign-in attempts share the OTP limiter: 5 per 15 minutes per IP. */
export async function consumePasskeyAttempt(store: RateLimitStore, ip: string): Promise<'ok' | 'limited'> {
  const hit = await store.increment(`passkey:ip:${ip}`, OTP_REQUEST_WINDOW_MS);
  return hit.limited ? 'limited' : 'ok';
}

export const PASSKEY_PATHS = {
  register: '/api/auth/passkey/verify-registration',
  signIn: '/api/auth/passkey/verify-authentication',
  remove: '/api/auth/passkey/delete-passkey',
} as const;
