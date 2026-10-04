import { describe, expect, it } from 'vitest';
import { accountEditPatch, parseAccountForm, penceToPoundsInput, type AccountFormValues } from './account-form';

const base: AccountFormValues = {
  name: ' Saver ',
  type: 'easy_access',
  aer: '',
  openedOn: '2024-01-01',
  notes: '  ',
  monthlyLimit: '250',
  depositDay: '1',
  maturesOn: '2027-01-01',
  noticeDays: '90',
  isIsa: false,
  isaType: 'cash',
  flexible: true,
};

describe('parseAccountForm', () => {
  it('clears type-specific fields that do not apply', () => {
    const parsed = parseAccountForm(base, { providerId: 'chase', sortOrder: 2 });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.account).toMatchObject({
      name: 'Saver',
      type: 'easy_access',
      notes: null,
      maturesOn: null,
      noticeDays: null,
      monthlyLimitPence: null,
      depositDay: null,
      isIsa: false,
      isaType: null,
      isFlexibleIsa: false,
      sortOrder: 2,
    });
    expect(parsed.aerBps).toBeNull();
    expect(accountEditPatch(parsed.account)).not.toHaveProperty('status');
    expect(accountEditPatch(parsed.account)).not.toHaveProperty('sortOrder');
  });

  it('keeps regular saver limits and reads the rate', () => {
    const parsed = parseAccountForm(
      { ...base, type: 'regular_saver', aer: '5.25%', notes: 'Payday' },
      { providerId: 'nationwide', sortOrder: 0 },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.aerBps).toBe(525);
    expect(parsed.account).toMatchObject({
      monthlyLimitPence: 25000,
      depositDay: 1,
      maturesOn: '2027-01-01',
      noticeDays: null,
      notes: 'Payday',
    });
  });

  it('locks a cash ISA and rejects a bad monthly limit', () => {
    const isa = parseAccountForm({ ...base, type: 'cash_isa', flexible: true }, { providerId: 't212', sortOrder: 1 });
    expect(isa.ok).toBe(true);
    if (!isa.ok) return;
    expect(isa.account).toMatchObject({ isIsa: true, isaType: 'cash', isFlexibleIsa: true });

    const limit = parseAccountForm(
      { ...base, type: 'regular_saver', monthlyLimit: 'nope' },
      { providerId: 'nationwide', sortOrder: 0 },
    );
    expect(limit).toEqual({ ok: false, error: 'Enter a monthly limit like 250 or £250' });
  });

  it('checks notice days and deposit day', () => {
    expect(
      parseAccountForm({ ...base, type: 'notice', noticeDays: '0' }, { providerId: 'chase', sortOrder: 0 }),
    ).toEqual({ ok: false, error: 'Notice must be a number of days' });
    expect(
      parseAccountForm({ ...base, type: 'regular_saver', depositDay: '32' }, { providerId: 'chase', sortOrder: 0 }),
    ).toEqual({ ok: false, error: 'Deposit day must be from 1 to 31' });
    expect(parseAccountForm({ ...base, aer: '5.2.5' }, { providerId: 'chase', sortOrder: 0 })).toEqual({
      ok: false,
      error: 'Enter an AER like 5.25',
    });
  });
});

describe('penceToPoundsInput', () => {
  it('drops a trailing zero pence and keeps a remainder', () => {
    expect(penceToPoundsInput(25000)).toBe('250');
    expect(penceToPoundsInput(25050)).toBe('250.50');
    expect(penceToPoundsInput(null)).toBe('');
  });
});

describe('pensions and liabilities', () => {
  it('stores loan terms on the account, never an AER, and never an ISA', () => {
    const parsed = parseAccountForm(
      { ...base, type: 'loan', aer: '5.00', apr: '6.90', monthlyPayment: '450', endsOn: '2030-01-01', isIsa: true },
      { providerId: 'bank', sortOrder: 0 },
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.aerBps).toBeNull();
    expect(parsed.account).toMatchObject({ aprBps: 690, monthlyPaymentPence: 45_000, endsOn: '2030-01-01', isIsa: false, isaType: null, staleAfterDays: 30 });
  });

  it('keeps a per-account stale threshold and validates it', () => {
    const pension = parseAccountForm({ ...base, type: 'pension_sipp', staleAfterDays: '90' }, { providerId: 'p', sortOrder: 0 });
    expect(pension.ok && pension.account.staleAfterDays).toBe(90);
    expect(pension.ok && pension.account.aprBps).toBeNull();
    expect(parseAccountForm({ ...base, staleAfterDays: '0' }, { providerId: 'p', sortOrder: 0 }).ok).toBe(false);
  });
});
