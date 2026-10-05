import { describe, expect, it } from 'vitest';
import { backupSchema, restoreRequestSchema } from './backup';
import { accountCreateSchema } from './savings';

const empty = {
  version: 1 as const,
  providers: [],
  accounts: [],
  balanceSnapshots: [],
  rateHistory: [],
  contributions: [],
};

describe('backup schema', () => {
  it('accepts an empty version 1 backup and rejects restore without confirm', () => {
    expect(backupSchema.safeParse(empty).success).toBe(true);
    expect(restoreRequestSchema.safeParse({ confirm: true, backup: empty }).success).toBe(true);
    expect(restoreRequestSchema.safeParse({ confirm: false, backup: empty }).success).toBe(false);
    expect(backupSchema.safeParse({ ...empty, version: 5 }).success).toBe(true);
    expect(backupSchema.safeParse({ ...empty, version: 6 }).success).toBe(false);
  });
  it('accepts version 3 tax preferences and defaults legacy account payment timing', () => {
    const parsed = backupSchema.parse({ ...empty, version: 3,
      userSettings: { dateOfBirth: '1990-01-01', taxBandByYear: { '2026/27': 'higher' }, otherIncomePenceByYear: { '2026/27': 6_000_000 } } });
    expect(parsed.userSettings?.taxBandByYear['2026/27']).toBe('higher');
    expect(backupSchema.safeParse({ ...empty, version: 3, userSettings: { taxBandByYear: { '2026/27': 'wrong' } } }).success).toBe(false);
    const { interestPayment: _payment, ...legacy } = accountCreateSchema.parse({ providerId: 'bank', name: 'Term', type: 'fixed_term', isIsa: false, isaType: null, openedOn: '2022-03-08' });
    const account = { ...legacy, id: 'term', userId: 'owner', createdAt: '2022-03-08T00:00:00Z' };
    expect(backupSchema.parse({ ...empty, accounts: [account] }).accounts[0]?.interestPayment).toBe('at_maturity');
  });

  it('accepts version 2 with reference rates and checks their kind', () => {
    const rate = { id: 'r1', userId: 'u1', kind: 'boe_base', rateBps: 375, effectiveFrom: '2026-08-07' };
    expect(backupSchema.safeParse({ ...empty, version: 2, referenceRates: [rate] }).success).toBe(true);
    expect(
      backupSchema.safeParse({ ...empty, version: 2, referenceRates: [{ ...rate, kind: 'libor' }] }).success,
    ).toBe(false);
  });
});
