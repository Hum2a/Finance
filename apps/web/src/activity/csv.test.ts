import { describe, expect, it } from 'vitest';
import { accountCreateSchema, accountSchema, type ActivityResponse } from '@finance/shared';
import { csvCell, previewImport, readCsv } from './csv';
const account = accountSchema.parse({
  ...accountCreateSchema.parse({
    providerId: 'bank',
    name: 'Saver',
    type: 'easy_access',
    isIsa: false,
    isaType: null,
    openedOn: '2026-01-01',
  }),
  id: 'account',
  userId: 'owner',
  createdAt: '2026-01-01T00:00:00Z',
});
const data: ActivityResponse = {
  asOf: '2026-10-01',
  accounts: [account],
  providers: [],
  entries: [],
  snapshots: [],
  rates: [],
};
describe('payment CSV import and export', () => {
  it('preserves a bonus contribution year separately from its payment year', () => {
    const lisa = { ...account, type: 'lifetime_isa' as const, isIsa: true, isaType: 'lifetime' as const };
    const rows = previewImport('date,amount,type,bonus_for_tax_year\n2026-04-28,1000,government_bonus,2025/26', lisa, { ...data, accounts: [lisa] });
    expect(rows[0]?.error).toBe('');
    expect(rows[0]?.entry).toMatchObject({ kind: 'government_bonus', taxYear: '2026/27', bonusForTaxYear: '2025/26', isaTreatment: 'none', affectsBalance: true });
  });
  it('reads quoted commas, escaped quotes and multi-line notes', () => {
    expect(readCsv('date,amount,note\r\n2026-09-01,250,"First, second\n""quoted"""')).toEqual([
      ['date', 'amount', 'note'],
      ['2026-09-01', '250', 'First, second\n"quoted"'],
    ]);
  });
  it('converts exact pennies and creates dated signed entries', () => {
    const rows = previewImport(
      'date,amount,type\n2026-04-05,0.01,deposit\n2026-04-06,12.34,withdrawal',
      account,
      data
    );
    expect(rows[0]?.entry).toMatchObject({
      amountPence: 1,
      taxYear: '2025/26',
      affectsBalance: true,
    });
    expect(rows[1]?.entry).toMatchObject({ amountPence: -1234, taxYear: '2026/27' });
  });
  it('marks duplicates and reports invalid dates and future payments before saving', () => {
    const rows = previewImport(
      'date,amount\n2026-09-01,250\n2026-09-01,250\n2026-02-30,250\n2027-01-01,250',
      account,
      data
    );
    expect(rows[1]?.duplicate).toBe(true);
    expect(rows[2]?.error).not.toBe('');
    expect(rows[3]?.error).toContain('Future');
  });
  it('requires headers, caps import size and rejects broken quoted fields', () => {
    expect(() => previewImport('2026-09-01,250', account, data)).toThrow('header');
    expect(() =>
      previewImport('date,amount\n' + '2026-09-01,250\n'.repeat(201), account, data)
    ).toThrow('200');
    expect(() => readCsv('"not closed')).toThrow('closed');
  });
  it('escapes spreadsheet formulas in text fields', () => {
    expect(csvCell('=SUM(A1)')).toBe('"\'=SUM(A1)"');
    expect(csvCell('a"b')).toBe('"a""b"');
  });
  it('preserves plans and history-only balances when importing exported rows', () => {
    const rows = previewImport(
      'date,amount,planned,affects_balance,account_id\n2027-01-01,10.01,true,false,account',
      account,
      data
    );
    expect(rows[0]?.error).toBe('');
    expect(rows[0]?.entry).toMatchObject({
      amountPence: 1001,
      isPlanned: true,
      affectsBalance: false,
    });
  });
  it('rejects another account, linked transfers and ambiguous flags', () => {
    expect(
      previewImport('date,amount,account_id\n2026-09-01,10,other', account, data)[0]?.error
    ).toContain('different account');
    expect(
      previewImport('date,amount,transfer_id\n2026-09-01,10,transfer', account, data)[0]?.error
    ).toContain('transfer form');
    expect(
      previewImport('date,amount,planned\n2026-09-01,10,perhaps', account, data)[0]?.error
    ).toContain('true or false');
  });
});
