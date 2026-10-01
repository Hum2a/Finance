import { describe, expect, it } from 'vitest';
import { auditDetail } from './audit-detail';

describe('audit detail', () => {
  it('refuses an OTP or a magic link', () => {
    expect(() => auditDetail({ otp: '123456' })).toThrow(/secret/);
    expect(() => auditDetail({ url: 'https://example.test/verify' })).toThrow(/secret/);
    expect(auditDetail({ email: 'owner@humza.website', method: 'otp' })).toContain('owner@humza.website');
  });
});
