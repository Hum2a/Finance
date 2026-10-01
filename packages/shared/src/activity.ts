import { z } from 'zod';
import { eachCalendarDate } from './calendar';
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

export const ACTIVITY_LABELS = {
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  interest: 'Interest',
  fee: 'Fee',
  transfer_in: 'Transfer in',
  transfer_out: 'Transfer out',
  adjustment: 'Adjustment',
} as const;
export type ActivityKind = keyof typeof ACTIVITY_LABELS;
export const activityEntrySchema = contributionCreateSchema.superRefine((entry, ctx) => {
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
  const outgoing = ['withdrawal', 'fee', 'transfer_out'].includes(entry.kind);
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
  accounts: z.array(accountSchema),
  providers: z.array(providerSchema),
  entries: z.array(contributionSchema),
  snapshots: z.array(balanceSnapshotSchema),
  rates: z.array(rateHistorySchema),
});
export type ActivityResponse = z.infer<typeof activityResponseSchema>;
export type ActivityEntryInput = z.infer<typeof activityEntrySchema>;
export type TransferInput = z.infer<typeof transferSchema>;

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
    withdrawalsPence: -sum(['withdrawal']),
    interestPence: sum(['interest']),
    feesPence: -sum(['fee']),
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
  today: string
): string[] {
  const warnings: string[] = [];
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
  return warnings;
}

export function contributionForTransfer(
  input: TransferInput,
  accountId: string,
  incoming: boolean,
  subscription: boolean
): ActivityEntryInput {
  const date = incoming ? input.receivedOn : input.sentOn;
  // An ordinary movement from a non-ISA to an ISA is a new deposit, not an ISA transfer.
  return {
    accountId,
    amountPence: (incoming ? 1 : -1) * input.amountPence,
    contributedOn: date,
    taxYear: ukTaxYear(date),
    kind: incoming && subscription ? 'deposit' : incoming ? 'transfer_in' : 'transfer_out',
    affectsBalance: true,
    isPlanned: input.isPlanned,
    transferId: input.id,
    isIsaSubscription: subscription,
    isaTreatment: subscription ? 'subscription' : 'none',
    note: input.note,
  };
}
