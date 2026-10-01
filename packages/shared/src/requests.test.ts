import { describe, expect, it } from 'vitest';
import { balanceBulkSchema, balanceHistoryQuerySchema } from './requests';

describe('balanceBulkSchema', () => {
  it('accepts spreadsheet rows in pence and rejects a float', () => {
    const parsed = balanceBulkSchema.parse([
      { account_id: 'acct-chase', balance_pence: 842050, recorded_on: '2026-09-30' },
    ]);
    expect(parsed[0]?.balance_pence).toBe(842050);
    expect(
      balanceBulkSchema.safeParse([
        { account_id: 'acct-chase', balance_pence: 8420.5, recorded_on: '2026-09-30' },
      ]).success,
    ).toBe(false);
  });
});

describe('balanceHistoryQuerySchema', () => {
  it('rejects a reversed range', () => {
    expect(
      balanceHistoryQuerySchema.safeParse({ from: '2026-04-06', to: '2026-04-05' }).success,
    ).toBe(false);
  });
});
