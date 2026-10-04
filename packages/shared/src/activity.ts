import { z } from 'zod';
import { daysInCalendarMonth, eachCalendarDate } from './calendar';
import {
  accountSchema,
  balanceSnapshotSchema,
  calendarDateSchema,
  contributionCreateSchema,
  contributionSchema,
  providerSchema,
  rateHistorySchema,
  type Contribution,
  type SavingsAccount,
} from './savings';
import { ukTaxYear } from './tax-year';
import { limitsForTaxYear, summariseIsaAllowance } from './isa-allowance';

export const ACTIVITY_LABELS = {
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  interest: 'Interest',
  government_bonus: 'Government bonus',
  fee: 'Fee',
  transfer_in: 'Transfer in',
  transfer_out: 'Transfer out',
  adjustment: 'Adjustment',
  card_payment: 'Credit card repayment',
} as const;
export type ActivityKind = keyof typeof ACTIVITY_LABELS;
export const activityEntrySchema = contributionCreateSchema.superRefine((entry, ctx) => {
  if (entry.kind === 'government_bonus' && (!entry.affectsBalance || entry.isaTreatment !== 'none' || entry.isIsaSubscription))
    ctx.addIssue({ code: 'custom', message: 'Government bonuses must affect the balance and must not use ISA allowance.' });
  if (entry.kind !== 'government_bonus' && entry.bonusForTaxYear != null)
    ctx.addIssue({ code: 'custom', message: 'Only a government bonus can refer to a contribution tax year.' });
  if (
    !Number.isSafeInteger(entry.amountPence) ||
    entry.amountPence === 0 ||
    Math.abs(entry.amountPence) > 2_147_483_647
  )
    ctx.addIssue({
      code: 'custom',
      path: ['amountPence'],
      message: 'Enter a non-zero amount within the supported range.',
    });
  const outgoing = ['withdrawal', 'fee', 'transfer_out', 'card_payment'].includes(entry.kind);
  if (
    entry.kind !== 'adjustment' &&
    ((outgoing && entry.amountPence > 0) || (!outgoing && entry.amountPence < 0))
  )
    ctx.addIssue({
      code: 'custom',
      path: ['amountPence'],
      message: 'The amount does not match the activity type.',
    });
  if (entry.isaTreatment === 'subscription' && entry.kind !== 'deposit')
    ctx.addIssue({
      code: 'custom',
      path: ['isaTreatment'],
      message: 'Only a deposit can be an ISA subscription.',
    });
  if (entry.isaTreatment === 'flexible_withdrawal' && entry.kind !== 'withdrawal')
    ctx.addIssue({
      code: 'custom',
      path: ['isaTreatment'],
      message: 'Flexible withdrawal treatment requires a withdrawal.',
    });
  if (entry.isaTreatment === 'flexible_replacement' && entry.kind !== 'deposit')
    ctx.addIssue({
      code: 'custom',
      path: ['isaTreatment'],
      message: 'Flexible replacement treatment requires a deposit.',
    });
});
export const activityBulkSchema = z.object({
  entries: z
    .array(z.object({ id: z.string().uuid(), entry: activityEntrySchema }))
    .min(1)
    .max(200),
});
export const transferSchema = z
  .object({
    id: z.string().uuid(),
    fromAccountId: z.string().min(1),
    toAccountId: z.string().min(1),
    amountPence: z.number().int().positive().max(2_147_483_647),
    sentOn: calendarDateSchema,
    receivedOn: calendarDateSchema,
    isPlanned: z.boolean().default(false),
    isIsaTransfer: z.boolean().default(false),
    note: z.string().max(2000).nullable().default(null),
  })
  .refine((value) => value.fromAccountId !== value.toAccountId, {
    message: 'Choose two different accounts.',
  })
  .refine((value) => value.sentOn <= value.receivedOn, {
    message: 'Receipt cannot be before the money was sent.',
  });
export const activityResponseSchema = z.object({
  asOf: calendarDateSchema,
  dateOfBirth: calendarDateSchema.nullable().optional(),
  accounts: z.array(accountSchema),
  providers: z.array(providerSchema),
  entries: z.array(contributionSchema),
  snapshots: z.array(balanceSnapshotSchema),
  rates: z.array(rateHistorySchema),
});
export type ActivityResponse = z.infer<typeof activityResponseSchema>;
export type ActivityEntryInput = z.infer<typeof activityEntrySchema>;
export type TransferInput = z.infer<typeof transferSchema>;

export type ActivityLedgerRow = {
  id: string;
  date: string;
  entry: Contribution;
  sent: Contribution | null;
  received: Contribution | null;
};

/** Group matching movements once per transfer, retaining both sides when only one side matches a filter. */
export function groupActivityEntries(
  matching: readonly Contribution[],
  allEntries: readonly Contribution[] = matching,
  newestFirst = true
): { date: string; rows: ActivityLedgerRow[] }[] {
  const pairs = new Map<string, Contribution[]>();
  for (const entry of allEntries) {
    if (entry.transferId)
      pairs.set(entry.transferId, [...(pairs.get(entry.transferId) ?? []), entry]);
  }
  const rows = new Map<string, ActivityLedgerRow>();
  for (const entry of matching) {
    const id = entry.transferId ? `transfer:${entry.transferId}` : entry.id;
    const existing = rows.get(id);
    if (existing) {
      if (entry.contributedOn > existing.date) existing.date = entry.contributedOn;
      continue;
    }
    const pair = entry.transferId ? (pairs.get(entry.transferId) ?? []) : [];
    rows.set(id, {
      id,
      date: entry.contributedOn,
      entry,
      sent: pair.find((side) => side.amountPence < 0) ?? null,
      received: pair.find((side) => side.amountPence > 0) ?? null,
    });
  }
  const dates = new Map<string, ActivityLedgerRow[]>();
  for (const row of rows.values()) dates.set(row.date, [...(dates.get(row.date) ?? []), row]);
  return [...dates]
    .sort(([a], [b]) => (newestFirst ? -1 : 1) * a.localeCompare(b))
    .map(([date, grouped]) => ({ date, rows: grouped.sort((a, b) => a.id.localeCompare(b.id)) }));
}

/** Regular-saver payday suggestions use this month's configured day, clamped to month end. */
export function paydayDefaults(
  account: Pick<SavingsAccount, 'monthlyLimitPence' | 'depositDay' | 'openedOn'>,
  today: string
) {
  const end = daysInCalendarMonth(today);
  const scheduled =
    account.depositDay == null
      ? today
      : `${today.slice(0, 7)}-${String(Math.min(account.depositDay, end)).padStart(2, '0')}`;
  const date = scheduled < account.openedOn ? account.openedOn : scheduled;
  return { amountPence: account.monthlyLimitPence, contributedOn: date, isPlanned: date > today };
}

/** End-of-day statement checkpoints include that day's movements. Unknown opening balances stay unknown. */
export function activityBalances(input: {
  from: string;
  to: string;
  snapshots: readonly { accountId: string; recordedOn: string; balancePence: number }[];
  entries: readonly Pick<
    Contribution,
    'accountId' | 'contributedOn' | 'amountPence' | 'affectsBalance' | 'isPlanned'
  >[];
  accountIds: readonly string[];
}) {
  const byAccount: Record<string, { date: string; balancePence: number | null }[]> = {};
  for (const id of input.accountIds) {
    const checkpoints = input.snapshots
      .filter((row) => row.accountId === id && row.recordedOn <= input.to)
      .sort((a, b) => a.recordedOn.localeCompare(b.recordedOn));
    const movements = input.entries
      .filter(
        (row) =>
          row.accountId === id &&
          row.affectsBalance &&
          !row.isPlanned &&
          row.contributedOn <= input.to
      )
      .sort((a, b) => a.contributedOn.localeCompare(b.contributedOn));
    let si = 0;
    let ei = 0;
    let balance: number | null = null;
    byAccount[id] = eachCalendarDate(input.from, input.to).map((date) => {
      // Merge by day, processing movements first and then the authoritative closing statement.
      while (si < checkpoints.length || ei < movements.length) {
        const snapshot = checkpoints[si];
        const entry = movements[ei];
        const nextDay = !snapshot
          ? entry?.contributedOn
          : !entry
            ? snapshot.recordedOn
            : snapshot.recordedOn < entry.contributedOn
              ? snapshot.recordedOn
              : entry.contributedOn;
        if (!nextDay || nextDay > date) break;
        while (movements[ei]?.contributedOn === nextDay) {
          if (balance != null) balance += movements[ei]!.amountPence;
          ei++;
        }
        while (checkpoints[si]?.recordedOn === nextDay) {
          balance = checkpoints[si]!.balancePence;
          si++;
        }
      }
      return { date, balancePence: balance };
    });
  }
  const total = eachCalendarDate(input.from, input.to).map((date, index) => {
    const known = input.accountIds.flatMap((id) => {
      const value = byAccount[id]?.[index]?.balancePence;
      return value == null ? [] : [value];
    });
    return {
      date,
      balancePence: known.length ? known.reduce((sum, value) => sum + value, 0) : null,
    };
  });
  return { byAccount, total };
}

export function activityTotals(entries: readonly Contribution[], from: string, to: string) {
  const posted = entries.filter(
    (entry) => !entry.isPlanned && entry.contributedOn >= from && entry.contributedOn <= to
  );
  const sum = (kinds: ActivityKind[]) =>
    posted
      .filter((entry) => !entry.transferId && kinds.includes(entry.kind))
      .reduce((total, entry) => total + entry.amountPence, 0);
  return {
    depositsPence: sum(['deposit']),
    withdrawalsPence: 0 - sum(['withdrawal']),
    interestPence: sum(['interest']),
    governmentBonusPence: sum(['government_bonus']),
    feesPence: 0 - sum(['fee']),
    cardRepaymentsPence: 0 - sum(['card_payment']),
    netFundingPence: sum(['deposit', 'withdrawal']),
    transfersPence: posted
      .filter((entry) => entry.transferId != null)
      .reduce((sum, entry) => sum + entry.amountPence, 0),
    count: posted.length,
  };
}

/** Flexible withdrawals consume current-year subscriptions first; replacements restore previous-year funds first. */
export function activityIsaSubscriptions(
  accounts: readonly Pick<SavingsAccount, 'id' | 'isIsa' | 'isaType' | 'isFlexibleIsa'>[],
  entries: readonly Contribution[],
  taxYear: string,
  asOf: string
) {
  return accounts.flatMap((account) => {
    if (!account.isIsa || !account.isaType) return [];
    let used = 0;
    let previousRoom = 0;
    let currentRoom = 0;
    const rows = entries
      .filter(
        (entry) =>
          entry.accountId === account.id &&
          !entry.isPlanned &&
          entry.taxYear === taxYear &&
          entry.contributedOn <= asOf
      )
      .sort(
        (a, b) =>
          a.contributedOn.localeCompare(b.contributedOn) ||
          order(a) - order(b) ||
          a.id.localeCompare(b.id)
      );
    for (const entry of rows) {
      if (entry.isaTreatment === 'subscription') {
        const amount = Math.max(0, entry.amountPence);
        used += amount;
        currentRoom = Math.max(0, currentRoom - amount);
      }
      if (account.isFlexibleIsa && account.isaType !== 'lifetime') {
        if (entry.isaTreatment === 'flexible_withdrawal') {
          const withdrawn = Math.abs(entry.amountPence);
          const current = Math.min(used, withdrawn);
          used -= current;
          currentRoom += current;
          previousRoom += withdrawn - current;
        }
        if (entry.isaTreatment === 'flexible_replacement') {
          const amount = Math.max(0, entry.amountPence);
          const previous = Math.min(previousRoom, amount);
          previousRoom -= previous;
          used += amount - previous;
          currentRoom = Math.max(0, currentRoom - (amount - previous));
        }
      }
    }
    return [
      {
        isaType: account.isaType,
        amountPence: used,
        accountId: account.id,
        replacementRoomPence: previousRoom + currentRoom,
      },
    ];
  });
}
function order(entry: Contribution) {
  return entry.isaTreatment === 'subscription'
    ? 0
    : entry.isaTreatment === 'flexible_withdrawal'
      ? 1
      : 2;
}

export function reconcileStatements(
  snapshots: readonly { id: string; accountId: string; recordedOn: string; balancePence: number }[],
  entries: readonly Contribution[]
) {
  const result: Record<string, { expectedPence: number; differencePence: number } | null> = {};
  const previous = new Map<string, (typeof snapshots)[number]>();
  for (const snapshot of [...snapshots].sort((a, b) => a.recordedOn.localeCompare(b.recordedOn))) {
    const prior = previous.get(snapshot.accountId);
    if (!prior) result[snapshot.id] = null;
    else {
      const movements = entries
        .filter(
          (entry) =>
            entry.accountId === snapshot.accountId &&
            entry.affectsBalance &&
            !entry.isPlanned &&
            entry.contributedOn > prior.recordedOn &&
            entry.contributedOn <= snapshot.recordedOn
        )
        .reduce((sum, entry) => sum + entry.amountPence, 0);
      const expectedPence = prior.balancePence + movements;
      result[snapshot.id] = {
        expectedPence,
        differencePence: snapshot.balancePence - expectedPence,
      };
    }
    previous.set(snapshot.accountId, snapshot);
  }
  return result;
}

export function activityWarnings(
  account: SavingsAccount,
  entry: ActivityEntryInput,
  today: string,
  context?: Pick<ActivityResponse, 'accounts' | 'entries' | 'dateOfBirth'> & { excludeId?: string }
): string[] {
  const warnings: string[] = [];
  if (entry.kind === 'government_bonus' && (!account.isIsa || account.isaType !== 'lifetime'))
    warnings.push('Government bonuses can only be recorded on a Lifetime ISA.');
  if (entry.contributedOn < account.openedOn)
    warnings.push('This date is before the account was opened.');
  if (!entry.isPlanned && entry.contributedOn > today)
    warnings.push('Future payments must be saved as planned.');
  if (entry.isaTreatment !== 'none' && !account.isIsa)
    warnings.push('ISA treatment requires an ISA account.');
  if (
    entry.isaTreatment.startsWith('flexible_') &&
    (!account.isFlexibleIsa || account.isaType === 'lifetime')
  )
    warnings.push('Replacement treatment requires a flexible ISA, excluding Lifetime ISAs.');
  // Advisory: real overpayments must still be recordable. Callers use the first
  // three arguments alone for structural validation, and context for the preview.
  if (context && account.isIsa && ['subscription', 'flexible_replacement'].includes(entry.isaTreatment)) {
    const asOf = entry.contributedOn > today ? entry.contributedOn : today;
    const prior = context.entries.filter((row) => row.id !== context.excludeId);
    const limits = limitsForTaxYear(entry.taxYear, context.dateOfBirth ?? null);
    const summarise = (entries: readonly Contribution[]) => summariseIsaAllowance(
      activityIsaSubscriptions(context.accounts, entries, entry.taxYear, asOf), limits
    );
    const before = summarise(prior);
    const candidate: Contribution = {
      ...entry, id: 'preview:isa-subscription', userId: account.userId, isPlanned: false,
    };
    const after = summarise([...prior, candidate]);
    if (after.overall.remainingPence < 0 && after.overall.usedPence > before.overall.usedPence)
      warnings.push(`This payment would exceed the overall ISA allowance for ${entry.taxYear}.`);
    if (after.cash && after.cash.remainingPence < 0 && after.cash.usedPence > (before.cash?.usedPence ?? 0))
      warnings.push(`This payment would exceed the cash ISA allowance for ${entry.taxYear}.`);
  }
  return warnings;
}

/** Formal ISA transfers are not subscriptions; the non-cash → cash restriction is separate. */
export function isaTransferWarnings(
  input: TransferInput,
  accounts: readonly Pick<SavingsAccount, 'id' | 'isaType'>[],
  dateOfBirth: string | null = null
): string[] {
  const source = accounts.find((account) => account.id === input.fromAccountId);
  const destination = accounts.find((account) => account.id === input.toAccountId);
  if (!input.isIsaTransfer || destination?.isaType !== 'cash' ||
    !['stocks_shares', 'innovative_finance'].includes(source?.isaType ?? '')) return [];
  // Restriction applies when the transfer leaves the non-cash ISA.
  const limits = limitsForTaxYear(ukTaxYear(input.sentOn), dateOfBirth);
  return limits.cashPence == null ? [] : [
    'From 6 April 2027, formal transfers from stocks & shares or innovative finance ISAs into cash ISAs are not permitted unless you turn 65 by the end of the tax year.',
  ];
}

export function contributionForTransfer(
  input: TransferInput,
  accountId: string,
  incoming: boolean,
  subscription: boolean,
  account?: Pick<SavingsAccount, 'isIsa' | 'isFlexibleIsa' | 'isaType'>
): ActivityEntryInput {
  const date = incoming ? input.receivedOn : input.sentOn;
  // An ordinary movement from a non-ISA to an ISA is a new deposit, not an ISA transfer.
  const flexibleWithdrawal = !incoming && !input.isIsaTransfer && account?.isIsa &&
    account.isFlexibleIsa && account.isaType !== 'lifetime';
  return {
    accountId,
    amountPence: (incoming ? 1 : -1) * input.amountPence,
    contributedOn: date,
    taxYear: ukTaxYear(date),
    kind: flexibleWithdrawal ? 'withdrawal' : incoming && subscription ? 'deposit' : incoming ? 'transfer_in' : 'transfer_out',
    affectsBalance: true,
    isPlanned: input.isPlanned,
    transferId: input.id,
    isIsaSubscription: subscription,
    isaTreatment: flexibleWithdrawal ? 'flexible_withdrawal' : subscription ? 'subscription' : 'none',
    note: input.note,
  };
}
