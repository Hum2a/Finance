import {
  accountCategory,
  accountCreateSchema,
  accountInterestPaymentDefault,
  type InterestPayment,
  countsAsSavings,
  parsePercentToBps,
  parsePoundsToPence,
  type AccountType,
  type IsaType,
  type SavingsAccountCreate,
  type SavingsAccountUpdate,
} from '@finance/shared';

export type AccountFormValues = {
  name: string;
  type: AccountType;
  aer: string;
  openedOn: string;
  notes: string;
  monthlyLimit: string;
  depositDay: string;
  maturesOn: string;
  noticeDays: string;
  isIsa: boolean;
  isaType: IsaType;
  flexible: boolean;
  interestPayment?: InterestPayment;
  /** Liabilities only. */
  apr?: string;
  monthlyPayment?: string;
  endsOn?: string;
  /** Blank means the default of 30 days. */
  staleAfterDays?: string;
};

export function lockedIsaType(type: AccountType): IsaType | null {
  if (type === 'cash_isa') return 'cash';
  if (type === 'stocks_shares_isa') return 'stocks_shares';
  if (type === 'lifetime_isa') return 'lifetime';
  return null;
}

/** Whole pounds stay as `250`. Pence stay as `250.50`. */
export function penceToPoundsInput(pence: number | null): string {
  if (pence == null) return '';
  const sign = pence < 0 ? '-' : '';
  const abs = Math.abs(pence);
  const pounds = Math.trunc(abs / 100);
  const remainder = abs % 100;
  return remainder === 0 ? `${sign}${pounds}` : `${sign}${pounds}.${String(remainder).padStart(2, '0')}`;
}

export function parseAccountForm(
  input: AccountFormValues,
  options: { providerId: string; sortOrder: number },
): { ok: true; account: SavingsAccountCreate; aerBps: number | null } | { ok: false; error: string } {
  const limit =
    input.type === 'regular_saver' && input.monthlyLimit.trim() !== ''
      ? parsePoundsToPence(input.monthlyLimit)
      : null;
  if (input.type === 'regular_saver' && input.monthlyLimit.trim() !== '' && limit == null) {
    return { ok: false, error: 'Enter a monthly limit like 250 or £250' };
  }
  const rate = input.aer.trim() === '' ? null : parsePercentToBps(input.aer);
  if (input.aer.trim() !== '' && rate == null) {
    return { ok: false, error: 'Enter an AER like 5.25' };
  }
  const day = parseOptionalInt(input.depositDay, 1, 31);
  if (input.type === 'regular_saver' && input.depositDay.trim() !== '' && day == null) {
    return { ok: false, error: 'Deposit day must be from 1 to 31' };
  }
  const notice = parseOptionalInt(input.noticeDays, 1, 3650);
  if (input.type === 'notice' && input.noticeDays.trim() !== '' && notice == null) {
    return { ok: false, error: 'Notice must be a number of days' };
  }
  const liability = accountCategory(input.type) === 'liability';
  const savings = countsAsSavings(input.type);
  const staleAfterDays = (input.staleAfterDays ?? '').trim() === '' ? 30 : parseOptionalInt(input.staleAfterDays ?? '', 1, 3660);
  if (staleAfterDays == null) return { ok: false, error: 'Stale after must be from 1 to 3660 days' };
  const aprBps = liability && (input.apr ?? '').trim() !== '' ? parsePercentToBps(input.apr ?? '') : null;
  if (liability && (input.apr ?? '').trim() !== '' && aprBps == null) return { ok: false, error: 'Enter an APR like 6.9' };
  const monthlyPayment = liability && (input.monthlyPayment ?? '').trim() !== '' ? parsePoundsToPence(input.monthlyPayment ?? '') : null;
  if (liability && (input.monthlyPayment ?? '').trim() !== '' && (monthlyPayment == null || monthlyPayment < 0))
    return { ok: false, error: 'Enter a monthly payment like 450' };
  const locked = lockedIsaType(input.type);
  // Pensions and liabilities are never ISAs.
  const isa = savings && (locked != null || input.isIsa);
  const showMaturity = input.type === 'regular_saver' || input.type === 'fixed_term';
  const parsed = accountCreateSchema.safeParse({
    providerId: options.providerId,
    name: input.name.trim(),
    type: input.type,
    isIsa: isa,
    isaType: isa ? (locked ?? input.isaType) : null,
    isFlexibleIsa: isa ? input.flexible : false,
    openedOn: input.openedOn,
    interestPayment: input.interestPayment ?? accountInterestPaymentDefault(input.type),
    maturesOn: showMaturity && input.maturesOn !== '' ? input.maturesOn : null,
    noticeDays: input.type === 'notice' ? notice : null,
    monthlyLimitPence: input.type === 'regular_saver' ? limit : null,
    depositDay: input.type === 'regular_saver' ? day : null,
    notes: input.notes.trim() === '' ? null : input.notes.trim(),
    sortOrder: options.sortOrder,
    staleAfterDays,
    aprBps,
    monthlyPaymentPence: monthlyPayment,
    endsOn: liability && (input.endsOn ?? '') !== '' ? input.endsOn : null,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the account details' };
  }
  // A loan's APR is stored on the account; AER history is for savings only.
  return { ok: true, account: parsed.data, aerBps: savings ? rate : null };
}

/** Fields a person can change. Status, source, and sort stay as they are. */
export function accountEditPatch(account: SavingsAccountCreate): SavingsAccountUpdate {
  return {
    providerId: account.providerId,
    name: account.name,
    type: account.type,
    isIsa: account.isIsa,
    isaType: account.isaType,
    isFlexibleIsa: account.isFlexibleIsa,
    openedOn: account.openedOn,
    interestPayment: account.interestPayment,
    maturesOn: account.maturesOn,
    noticeDays: account.noticeDays,
    monthlyLimitPence: account.monthlyLimitPence,
    depositDay: account.depositDay,
    notes: account.notes,
    staleAfterDays: account.staleAfterDays,
    aprBps: account.aprBps,
    monthlyPaymentPence: account.monthlyPaymentPence,
    endsOn: account.endsOn,
  };
}

function parseOptionalInt(raw: string, min: number, max: number): number | null {
  if (raw.trim() === '') return null;
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  if (!Number.isInteger(value) || value < min || value > max) return null;
  return value;
}
