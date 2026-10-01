import { normalizeEmail } from './allowlist';

const codes = new Map<string, string>();

/** True only for an explicit local http dev flag. Production https never qualifies. */
export function testOtpHookEnabled(env: { OTP_TEST_HOOK?: string; WEB_ORIGIN?: string }): boolean {
  if (env.OTP_TEST_HOOK !== '1') return false;
  const origin = env.WEB_ORIGIN ?? '';
  if (!origin.startsWith('http://')) return false;
  if (origin.includes('finance.humza.website')) return false;
  return true;
}

export function rememberTestOtp(email: string, otp: string): void {
  codes.set(normalizeEmail(email), otp);
}

export function readTestOtp(email: string): string | null {
  return codes.get(normalizeEmail(email)) ?? null;
}
