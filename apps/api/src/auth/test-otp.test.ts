import { describe, expect, it } from 'vitest';
import { testOtpHookEnabled } from './test-otp';

describe('OTP test hook gate', () => {
  it('stays off for https and for the production host', () => {
    expect(testOtpHookEnabled({ OTP_TEST_HOOK: '1', WEB_ORIGIN: 'http://127.0.0.1:5173' })).toBe(true);
    expect(testOtpHookEnabled({ OTP_TEST_HOOK: '1', WEB_ORIGIN: 'https://finance.humza.website' })).toBe(false);
    expect(testOtpHookEnabled({ OTP_TEST_HOOK: '1', WEB_ORIGIN: 'http://finance.humza.website' })).toBe(false);
    expect(testOtpHookEnabled({ WEB_ORIGIN: 'http://127.0.0.1:5173' })).toBe(false);
  });
});
