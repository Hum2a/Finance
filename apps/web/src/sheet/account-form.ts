import {
  accountCreateSchema,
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
  const locked = lockedIsaType(input.type);
  const isa = locked != null || input.isIsa;
  const showMaturity = input.type === 'regular_saver' || input.type === 'fixed_term';
  const parsed = accountCreateSchema.safeParse({
    providerId: options.providerId,
    name: input.name.trim(),
    type: input.type,
    isIsa: isa,
    isaType: isa ? (locked ?? input.isaType) : null,
    isFlexibleIsa: isa ? input.flexible : false,
    openedOn: input.openedOn,
    maturesOn: showMaturity && input.maturesOn !== '' ? input.maturesOn : null,
    noticeDays: input.type === 'notice' ? notice : null,
    monthlyLimitPence: input.type === 'regular_saver' ? limit : null,
    depositDay: input.type === 'regular_saver' ? day : null,
    notes: input.notes.trim() === '' ? null : input.notes.trim(),
    sortOrder: options.sortOrder,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the account details' };
  }
  return { ok: true, account: parsed.data, aerBps: rate };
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
    maturesOn: account.maturesOn,
    noticeDays: account.noticeDays,
    monthlyLimitPence: account.monthlyLimitPence,
    depositDay: account.depositDay,
    notes: account.notes,
  };
}

function parseOptionalInt(raw: string, min: number, max: number): number | null {
  if (raw.trim() === '') return null;
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  if (!Number.isInteger(value) || value < min || value > max) return null;
  return value;
}
