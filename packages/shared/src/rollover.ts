import { z } from 'zod';
import { addCalendarDays, calendarDaysBetween } from './calendar';
import { projectRegularSaverInterest } from './interest';
import { currentAerBps, type RateObservation } from './overview';
import {
  accountTypeSchema,
  calendarDateSchema,
  isaTypeSchema,
  type AccountStatus,
  type AccountType,
} from './savings';
import { ukTaxYear } from './tax-year';

/** Fixed terms and regular savers that have reached maturity and still hold money. */
export function awaitingRollover(
  account: { type: AccountType; status: AccountStatus; maturesOn: string | null; archivedAt?: string | null },
  today: string,
): boolean {
  if (account.type !== 'fixed_term' && account.type !== 'regular_saver') return false;
  if (account.status !== 'active' || account.archivedAt) return false;
  return account.maturesOn != null && account.maturesOn <= today;
}

/** Money usually leaves the day after maturity; on the maturity day itself it leaves that day. */
export function defaultMovedOn(maturesOn: string, today: string): string {
  const next = addCalendarDays(maturesOn, 1);
  return next <= today ? next : maturesOn;
}

/**
 * A pre-fill for the final balance at maturity. Fixed terms grow the last
 * known balance at the current AER for the days left (AER is an annual rate,
 * so (1 + AER)^(days/365)). Regular savers add the projected interest on their
 * deposits. Rounded to whole pence; the user confirms or edits it.
 */
export function projectedMaturityBalance(input: {
  type: AccountType;
  maturesOn: string;
  latestBalancePence: number | null;
  latestRecordedOn: string | null;
  rates: readonly RateObservation[];
  deposits?: readonly { contributedOn: string; amountPence: number }[];
}): number | null {
  if (input.type === 'regular_saver' && input.deposits && input.deposits.length > 0) {
    const principal = input.deposits
      .filter((deposit) => deposit.contributedOn <= input.maturesOn)
      .reduce((sum, deposit) => sum + deposit.amountPence, 0);
    return principal + projectRegularSaverInterest({ maturesOn: input.maturesOn, deposits: input.deposits, rates: input.rates });
  }
  if (input.latestBalancePence == null || input.latestRecordedOn == null) return null;
  const days = Math.max(0, calendarDaysBetween(input.latestRecordedOn, input.maturesOn));
  const aer = currentAerBps(input.rates, input.maturesOn) ?? currentAerBps(input.rates, input.latestRecordedOn) ?? 0;
  return Math.round(input.latestBalancePence * (1 + aer / 10_000) ** (days / 365));
}

export const rolloverNewAccountSchema = z.object({
  providerId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  type: accountTypeSchema,
  isIsa: z.boolean().default(false),
  isaType: isaTypeSchema.nullable().default(null),
  isFlexibleIsa: z.boolean().default(false),
  maturesOn: calendarDateSchema.nullable().default(null),
  aerBps: z.number().int().min(0).max(100_000).nullable().default(null),
});

export const rolloverRequestSchema = z
  .object({
    finalBalancePence: z.number().int().min(0).max(2_147_483_647),
    movedOn: calendarDateSchema,
    logInterest: z.boolean().default(false),
    isIsaTransfer: z.boolean().default(false),
    destinationAccountId: z.string().min(1).nullable().default(null),
    newAccount: rolloverNewAccountSchema.nullable().default(null),
  })
  .refine((value) => (value.destinationAccountId == null) !== (value.newAccount == null), {
    message: 'Choose an existing account or open a new one.',
  });

export type RolloverRequest = z.infer<typeof rolloverRequestSchema>;
export type RolloverNewAccount = z.infer<typeof rolloverNewAccountSchema>;

export type RolloverPlan = {
  snapshots: { accountId: string; recordedOn: string; balancePence: number }[];
  interest: {
    accountId: string;
    contributedOn: string;
    taxYear: string;
    amountPence: number;
    kind: 'interest';
    affectsBalance: true;
    isPlanned: false;
    isIsaSubscription: false;
    note: string;
  } | null;
  transfer: {
    id: string;
    fromAccountId: string;
    toAccountId: string;
    amountPence: number;
    sentOn: string;
    receivedOn: string;
    isPlanned: false;
    isIsaTransfer: boolean;
    note: string;
  } | null;
  maturedPatch: { status: 'matured'; rolledIntoAccountId: string };
};

/**
 * Everything a rollover writes, built without touching the database.
 *
 * Statement balances are end-of-day and include that day's movements. So when
 * the money leaves after the maturity date, the matured account's final
 * balance is recorded on the maturity date and the transfer follows on
 * `movedOn`. When it leaves on the maturity date itself, that day closes at £0
 * and the transfer carries the final balance. A new destination opened for
 * the rollover gets a £0 balance the day before it opens, so the transfer in
 * gives it a known balance.
 *
 * Optional interest is the final balance minus the last known principal
 * (the balance the day before maturity), logged on the maturity date.
 */
export function buildRollover(input: {
  matured: { id: string; name: string; maturesOn: string };
  destinationId: string;
  destinationIsNew: boolean;
  principalPence: number | null;
  finalBalancePence: number;
  movedOn: string;
  logInterest: boolean;
  isIsaTransfer: boolean;
  transferId: string;
}): RolloverPlan {
  const { matured } = input;
  if (input.movedOn < matured.maturesOn) throw new Error('The money cannot move before the account matures.');
  const sameDay = input.movedOn === matured.maturesOn;
  const snapshots: RolloverPlan['snapshots'] = [
    { accountId: matured.id, recordedOn: matured.maturesOn, balancePence: sameDay ? 0 : input.finalBalancePence },
  ];
  if (input.destinationIsNew)
    snapshots.push({ accountId: input.destinationId, recordedOn: addCalendarDays(input.movedOn, -1), balancePence: 0 });
  const interestPence = input.principalPence == null ? 0 : input.finalBalancePence - input.principalPence;
  return {
    snapshots,
    interest:
      input.logInterest && interestPence > 0
        ? {
            accountId: matured.id,
            contributedOn: matured.maturesOn,
            taxYear: ukTaxYear(matured.maturesOn),
            amountPence: interestPence,
            kind: 'interest',
            affectsBalance: true,
            isPlanned: false,
            isIsaSubscription: false,
            note: 'Interest at maturity',
          }
        : null,
    transfer:
      input.finalBalancePence > 0
        ? {
            id: input.transferId,
            fromAccountId: matured.id,
            toAccountId: input.destinationId,
            amountPence: input.finalBalancePence,
            sentOn: input.movedOn,
            receivedOn: input.movedOn,
            isPlanned: false,
            isIsaTransfer: input.isIsaTransfer,
            note: `Rolled over from ${matured.name}`,
          }
        : null,
    maturedPatch: { status: 'matured', rolledIntoAccountId: input.destinationId },
  };
}
