import { incomePreferencesSchema, summariseSelfAssessment, type IncomeContext } from './self-assessment';
import { z } from 'zod';
import {
  activityBalances,
  activityIsaSubscriptions,
  type ActivityResponse,
} from './activity';
import {
  addCalendarDays,
  calendarDaysBetween,
  eachCalendarDate,
} from './calendar';
import { APP_TIMEZONE } from './constants';
import {
  regularSaverDepositStatus,
  currentRate,
  isBalanceStale,
} from './overview';
import { summariseRegularSaver, scheduledDepositDates } from './interest';
import { limitsForTaxYear, summariseIsaAllowance } from './isa-allowance';
import { calendarDateSchema } from './savings';
import { projectPsa, taxPreferencesSchema, type TaxPreferences } from './psa';
import { formatPence } from './money';
import { fscsExposure, fscsLimitOn } from './fscs';
import { summariseLifetimeIsa } from './lifetime-isa';
import {
  daysUntilTaxYearEnd,
  londonDate,
  taxYearEndDate,
  ukTaxYear,
} from './tax-year';
import type { SavingsAccount } from './savings';

export const notificationSettingsSchema = z.object({
  regularSaverDeposit: z.boolean(),
  maturity: z.boolean(),
  bonusRate: z.boolean(),
  staleBalance: z.boolean(),
  isaAllowance: z.boolean(),
  fscsLimit: z.boolean(),
  psaAllowance: z.boolean(),
  lisaBonus: z.boolean(),
  lisaAllowance: z.boolean(),
  weeklyDigest: z.boolean(),
  taxDeadlines: z.boolean(), invoiceOverdue: z.boolean(), taxPotShortfall: z.boolean(),
});
export const notificationSettingsUpdateSchema = notificationSettingsSchema
  .partial()
  .strict();
export const userSettingsUpdateSchema = notificationSettingsUpdateSchema
  .extend({
    ...incomePreferencesSchema.partial().shape,
    dateOfBirth: calendarDateSchema.nullable().optional(),
    taxBandByYear: taxPreferencesSchema.shape.taxBandByYear.optional(),
    otherIncomePenceByYear:
      taxPreferencesSchema.shape.otherIncomePenceByYear.optional(),
  })
  .strict();
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  regularSaverDeposit: true,
  maturity: true,
  bonusRate: true,
  staleBalance: true,
  isaAllowance: true,
  fscsLimit: true,
  psaAllowance: true,
  lisaBonus: true,
  lisaAllowance: true,
  weeklyDigest: true,
  taxDeadlines: true, invoiceOverdue: true, taxPotShortfall: true,
};
export const notificationSettingsResponseSchema = z.object({
  settings: notificationSettingsSchema.extend({
    taxDeadlines: z.boolean().default(true), invoiceOverdue: z.boolean().default(true), taxPotShortfall: z.boolean().default(true),
    psaAllowance: z.boolean().default(true),
    lisaBonus: z.boolean().default(true),
    lisaAllowance: z.boolean().default(true),
  }),
  email: z.string().email(),
  dateOfBirth: calendarDateSchema.nullable().default(null),
  ...taxPreferencesSchema.shape,
  ...incomePreferencesSchema.shape,
});
export const notificationTestResponseSchema = z.object({
  sent: z.literal(true),
});
export type ReminderType = Exclude<keyof NotificationSettings, 'weeklyDigest'>;
export type Reminder = {
  key: string;
  dueOn: string;
  type: ReminderType;
  urgency: 'overdue' | 'today' | 'upcoming' | 'review';
  title: string;
  detail: string;
  path: '/' | '/dashboard' | '/activity' | '/income';
};
export type ReminderContext = ActivityResponse &
  Partial<TaxPreferences> & Partial<IncomeContext> & {
    estimatedFreelanceProfitPenceByYear?: Record<string, number>;
    incomePreferences?: import("./self-assessment").IncomePreferences;
    payrollSources?: import("./payroll").PayrollSource[];
    payrollPayments?: import("./payroll").PayrollPayment[];
  };

/** Cron timestamps are instants; calendar dates remain London dates throughout. */
export function londonNotificationSchedule(instant: Date | number) {
  const date = typeof instant === 'number' ? new Date(instant) : instant;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(date);
  const daily = parts.find((part) => part.type === 'hour')?.value === '07';
  return {
    today: londonDate(date),
    daily,
    weekly:
      daily && parts.find((part) => part.type === 'weekday')?.value === 'Sun',
  };
}

/** Monday's calendar date gives a stable seven-day bucket, including across year boundaries. */
export function notificationWeek(today: string): string {
  const day = new Date(`${today}T12:00:00Z`).getUTCDay();
  return addCalendarDays(today, -((day + 6) % 7));
}
function activeAccounts(context: ReminderContext) {
  return context.accounts.filter(
    (account) =>
      !account.archivedAt &&
      account.status === 'active' &&
      account.openedOn <= context.asOf
  );
}
function accountName(context: ReminderContext, account: SavingsAccount) {
  const provider = context.providers.find(
    (row) => row.id === account.providerId
  )?.name;
  return provider &&
    !account.name.toLowerCase().startsWith(provider.toLowerCase())
    ? `${provider} ${account.name}`
    : account.name;
}
function deposits(context: ReminderContext, id: string) {
  return context.entries.filter(
    (entry) =>
      entry.accountId === id &&
      entry.kind === 'deposit' &&
      entry.amountPence > 0 &&
      !entry.isPlanned &&
      entry.contributedOn <= context.asOf
  );
}
function rates(context: ReminderContext, id: string) {
  return context.rates.filter((rate) => rate.accountId === id);
}

export function regularSaverDepositReminders(
  context: ReminderContext
): Reminder[] {
  return activeAccounts(context).flatMap((account) => {
    if (account.type !== 'regular_saver' || account.depositDay == null)
      return [];
    const schedule = scheduledDepositDates(
      account.openedOn,
      account.depositDay,
      12
    );
    const dueOn = schedule.find(
      (day) => day.slice(0, 7) === context.asOf.slice(0, 7)
    );
    if (
      !dueOn ||
      (account.maturesOn && dueOn > account.maturesOn) ||
      (account.maturesOn && context.asOf > account.maturesOn)
    )
      return [];
    const paid = deposits(context, account.id);
    const status = regularSaverDepositStatus({
      today: context.asOf,
      depositDay: account.depositDay,
      contributionDates: paid.map((row) => row.contributedOn),
    });
    const summary = summariseRegularSaver({
      ...account,
      today: context.asOf,
      deposits: paid,
      rates: rates(context, account.id),
    });
    if (
      status === 'deposited' ||
      (dueOn !== context.asOf && !summary.depositLate)
    )
      return [];
    const late = summary.depositLate;
    return [
      {
        key: `deposit:${account.id}:${dueOn.slice(0, 7)}`,
        dueOn,
        type: 'regularSaverDeposit' as const,
        urgency: late ? ('overdue' as const) : ('today' as const),
        title: `${accountName(context, account)} deposit ${
          late ? 'overdue' : 'due today'
        }`,
        detail: `${
          account.monthlyLimitPence == null
            ? 'Your regular deposit'
            : `Up to ${formatPence(account.monthlyLimitPence)}`
        } was scheduled for ${dueOn}. Record it when paid.`,
        path: '/activity' as const,
      },
    ];
  });
}
export function maturityReminders(context: ReminderContext): Reminder[] {
  return activeAccounts(context).flatMap((account) => {
    if (!account.maturesOn) return [];
    const days = calendarDaysBetween(context.asOf, account.maturesOn);
    if (![14, 3, 0].includes(days)) return [];
    return [
      {
        key: `maturity:${account.id}:${account.maturesOn}:${days}`,
        dueOn: account.maturesOn,
        type: 'maturity' as const,
        urgency: days === 0 ? ('today' as const) : ('upcoming' as const),
        title: `${accountName(context, account)} ${
          days === 0 ? 'matures today' : `matures in ${days} days`
        }`,
        detail: `Maturity is ${account.maturesOn}. Review where the money should go next.`,
        path: '/' as const,
      },
    ];
  });
}
export function bonusRateReminders(context: ReminderContext): Reminder[] {
  return activeAccounts(context).flatMap((account) => {
    const rate = currentRate(rates(context, account.id), context.asOf);
    if (!rate?.isBonus || !rate.bonusEndsOn) return [];
    const days = calendarDaysBetween(context.asOf, rate.bonusEndsOn);
    if (![30, 7].includes(days)) return [];
    return [
      {
        key: `bonus:${account.id}:${rate.bonusEndsOn}:${days}`,
        dueOn: rate.bonusEndsOn,
        type: 'bonusRate' as const,
        urgency: 'upcoming' as const,
        title: `${accountName(context, account)} bonus ends in ${days} days`,
        detail: `The current bonus rate ends on ${rate.bonusEndsOn}. Compare your options.`,
        path: '/dashboard' as const,
      },
    ];
  });
}
export function staleBalanceReminders(context: ReminderContext): Reminder[] {
  return activeAccounts(context).flatMap((account) => {
    const latest = context.snapshots
      .filter(
        (row) => row.accountId === account.id && row.recordedOn <= context.asOf
      )
      .sort((a, b) => b.recordedOn.localeCompare(a.recordedOn))[0];
    if (
      !isBalanceStale(
        latest?.recordedOn ?? null,
        context.asOf,
        account.staleAfterDays
      )
    )
      return [];
    return [
      {
        key: `stale:${account.id}:${notificationWeek(context.asOf)}`,
        dueOn: latest
          ? addCalendarDays(latest.recordedOn, 30)
          : account.openedOn,
        type: 'staleBalance' as const,
        urgency: 'review' as const,
        title: `${accountName(context, account)} balance needs updating`,
        detail: latest
          ? `Your last statement balance was recorded on ${latest.recordedOn}.`
          : 'No statement balance has been recorded yet.',
        path: '/' as const,
      },
    ];
  });
}
export function reminderIsaAllowance(context: ReminderContext) {
  return summariseIsaAllowance(
    activityIsaSubscriptions(
      context.accounts,
      context.entries,
      ukTaxYear(context.asOf),
      context.asOf
    ),
    limitsForTaxYear(ukTaxYear(context.asOf), context.dateOfBirth ?? null)
  );
}
export function isaAllowanceReminders(context: ReminderContext): Reminder[] {
  const monthDay = context.asOf.slice(5);
  if (monthDay < '03-01' || monthDay > '04-05') return [];
  const remaining = reminderIsaAllowance(context).overall.remainingPence;
  if (remaining <= 0) return [];
  const days = daysUntilTaxYearEnd(context.asOf);
  return [
    {
      key: `isa:${ukTaxYear(context.asOf)}:${context.asOf}`,
      dueOn: taxYearEndDate(ukTaxYear(context.asOf)),
      type: 'isaAllowance',
      urgency: days === 0 ? 'today' : 'upcoming',
      title: `${formatPence(remaining)} ISA allowance remaining`,
      detail: `${
        days === 0 ? 'Today is the last day' : `${days} days left`
      } in tax year ${ukTaxYear(
        context.asOf
      )}. Unused allowance expires on 5 April.`,
      path: '/dashboard',
    },
  ];
}

/**
 * Once per banking licence group, the first time its cash goes over the FSCS
 * limit. The key has no date, so it is sent once and not repeated.
 */
export function fscsLimitReminders(context: ReminderContext): Reminder[] {
  const accounts = activeAccounts(context);
  const latest = (accountId: string) =>
    context.snapshots
      .filter(
        (row) => row.accountId === accountId && row.recordedOn <= context.asOf
      )
      .sort((a, b) => b.recordedOn.localeCompare(a.recordedOn))[0]
      ?.balancePence ?? null;
  const limit = fscsLimitOn(context.asOf);
  const exposure = fscsExposure(
    accounts.map((account) => ({
      providerId: account.providerId,
      type: account.type,
      isaType: account.isaType,
      status: account.status,
      balancePence: latest(account.id),
    })),
    context.providers,
    limit
  );
  return exposure.groups
    .filter((group) => group.state === 'red')
    .map((group) => ({
      key: `fscs:${group.key}`,
      dueOn: context.asOf,
      type: 'fscsLimit' as const,
      urgency: 'review' as const,
      title: `${group.label} is over the FSCS limit`,
      detail: `${formatPence(
        group.depositPence
      )} in cash shares one banking licence, ${formatPence(
        group.overPence
      )} over the ${formatPence(limit)} protection limit.`,
      path: '/dashboard' as const,
    }));
}

/** Extension point: add PSA, tax dates or consent expiry checks here with their own stable keys and setting. */
export function psaAllowanceReminders(context: ReminderContext): Reminder[] {
  const summary = projectPsa(context);
  const limit = summary.totalAllowancePence;
  const amount = summary.projectedTotalPence;
  return ([80, 100] as const).flatMap((threshold) => {
    if (
      threshold === 80
        ? limit === 0 || BigInt(amount) * 100n < BigInt(limit) * 80n
        : amount <= limit
    )
      return [];
    return [
      {
        key: `psa:${summary.taxYear}:${threshold}`,
        dueOn: taxYearEndDate(summary.taxYear),
        type: 'psaAllowance' as const,
        urgency:
          threshold === 100 ? ('review' as const) : ('upcoming' as const),
        title:
          threshold === 100
            ? 'Savings interest is projected over your tax-free allowance'
            : 'Savings interest has reached 80% of your projected tax-free allowance',
        detail: `${formatPence(
          amount
        )} projected by 5 April against ${formatPence(
          limit
        )} tax-free. Estimated savings tax: ${formatPence(
          summary.estimatedTaxPence
        )}.`,
        path: '/dashboard' as const,
      },
    ];
  });
}

export function lifetimeIsaBonusReminders(context: ReminderContext): Reminder[] {
  return activeAccounts(context).filter((a) => a.isIsa && a.isaType === 'lifetime').flatMap((account) => {
    const summary = summariseLifetimeIsa(context, account.id);
    return summary.byTaxYear.flatMap((year) => year.pending.filter((item) => item.overdue).map((item) => ({
      key: `lisa-bonus:${account.id}:${item.contributionId}`,
      dueOn: addCalendarDays(item.contributedOn, 61), type: 'lisaBonus' as const,
      urgency: 'overdue' as const, title: `${accountName(context, account)} bonus needs checking`,
      detail: `${formatPence(item.pendingPence)} of bonus remains unrecorded for a contribution more than 60 days ago. Check the provider statement and log any bonus received.`,
      path: '/activity' as const,
    })));
  });
}
export function lifetimeIsaAllowanceReminders(context: ReminderContext): Reminder[] {
  const monthDay = context.asOf.slice(5);
  if (!(monthDay >= '02-01' && monthDay <= '04-05')) return [];
  const accounts = activeAccounts(context).filter((a) => a.isIsa && a.isaType === 'lifetime');
  if (!accounts.length) return [];
  const summary = summariseLifetimeIsa(context);
  if (summary.canContribute === false || summary.current.remainingContributionRoomPence <= 0) return [];
  return [{ key: `lisa-room:${summary.current.taxYear}`, dueOn: taxYearEndDate(summary.current.taxYear),
    type: 'lisaAllowance', urgency: 'upcoming', title: 'Lifetime ISA bonus room remains this tax year',
    detail: `${formatPence(summary.current.remainingContributionRoomPence)} of contribution room could earn up to ${formatPence(summary.current.remainingBonusRoomPence)} bonus before 5 April${summary.stopsOn && summary.stopsOn <= taxYearEndDate(summary.current.taxYear) ? ` (contributions stop on ${summary.stopsOn})` : ''}.${summary.canContribute == null ? ' Add your date of birth in Settings to confirm age eligibility.' : ''}`,
    path: '/activity' }];
}

export function taxDeadlineReminders(context: ReminderContext): Reminder[] {
  if (!context.invoices || !context.expenses || !context.taxPayments) return [];
  const summary = summariseSelfAssessment({ ...context, invoices: context.invoices, expenses: context.expenses, taxPayments: context.taxPayments, taxPotBalancePence: context.taxPotBalancePence ?? null, taxPotBalanceOn: context.taxPotBalanceOn ?? null });
  return summary.deadlines.filter((d) => (d.kind === 'filing' || d.kind === 'mtd' || (d.outstandingPence > 0 && !summary.salaryIncomplete)) && [30, 7].includes(calendarDaysBetween(context.asOf, d.dueOn))).map((d) => ({ key: `tax-deadline:${d.key}:${calendarDaysBetween(context.asOf, d.dueOn)}`, dueOn: d.dueOn, type: 'taxDeadlines', urgency: 'upcoming', title: d.title, detail: `${d.dueOn}${d.outstandingPence > 0 ? ` · ${formatPence(d.outstandingPence)} outstanding` : ''}. Figures are estimates; confirm with HMRC.`, path: '/income' }));
}
export function overdueInvoiceReminders(context: ReminderContext): Reminder[] {
  return (context.invoices ?? []).filter((r) => r.status === 'sent' && calendarDaysBetween(r.dueOn, context.asOf) >= 14).map((r) => ({ key: `invoice-overdue:${r.id}:${r.dueOn}`, dueOn: r.dueOn, type: 'invoiceOverdue', urgency: 'overdue', title: `Invoice ${r.number} is overdue`, detail: `${formatPence(r.amountPence)} remains unpaid, due ${r.dueOn}.`, path: '/income' }));
}
export function taxPotReminders(context: ReminderContext): Reminder[] {
  if (!context.taxPotAccountId || context.taxPotBalancePence == null || !context.invoices || !context.expenses || !context.taxPayments) return [];
  const summary = summariseSelfAssessment({ ...context, invoices: context.invoices, expenses: context.expenses, taxPayments: context.taxPayments, taxPotBalancePence: context.taxPotBalancePence, taxPotBalanceOn: context.taxPotBalanceOn ?? null });
  const surplus = summary.taxPot.surplusPence;
  if (summary.salaryIncomplete) return [];
  return surplus != null && surplus < 0 ? [{ key: `tax-pot:${context.taxPotAccountId}:${notificationWeek(context.asOf)}`, dueOn: context.asOf, type: 'taxPotShortfall', urgency: 'review', title: 'Your tax pot is short', detail: `${formatPence(-surplus)} short of estimated unpaid bills due in the next 12 months, including overdue payments.`, path: '/income' }] : [];
}

export const REMINDER_CHECKS: readonly {
  type: ReminderType;
  check: (context: ReminderContext) => Reminder[];
}[] = [
  { type: 'taxDeadlines', check: taxDeadlineReminders },
  { type: 'invoiceOverdue', check: overdueInvoiceReminders },
  { type: 'taxPotShortfall', check: taxPotReminders },
  { type: 'regularSaverDeposit', check: regularSaverDepositReminders },
  { type: 'maturity', check: maturityReminders },
  { type: 'bonusRate', check: bonusRateReminders },
  { type: 'staleBalance', check: staleBalanceReminders },
  { type: 'isaAllowance', check: isaAllowanceReminders },
  { type: 'fscsLimit', check: fscsLimitReminders },
  { type: 'psaAllowance', check: psaAllowanceReminders },
  { type: 'lisaBonus', check: lifetimeIsaBonusReminders },
  { type: 'lisaAllowance', check: lifetimeIsaAllowanceReminders },
];
export function newReminders(
  reminders: readonly Reminder[],
  sent: readonly (string | { key: string; sentOn: string })[],
  today?: string
): Reminder[] {
  const seen = new Set(
    sent.map((row) => (typeof row === 'string' ? row : row.key))
  );
  const urgency = { overdue: 0, today: 1, upcoming: 2, review: 3 };
  return reminders
    .filter((reminder) => {
      if (seen.has(reminder.key)) return false;
      // Week keys de-duplicate cron retries; a rolling cooldown also prevents Sunday/Monday double sends.
      if (
        (reminder.type === 'staleBalance' || reminder.type === 'taxPotShortfall') &&
        today &&
        sent.some(
          (row) =>
            typeof row !== 'string' &&
            row.key.startsWith(reminder.key.slice(0, -10)) &&
            calendarDaysBetween(row.sentOn, today) < 7
        )
      )
        return false;
      seen.add(reminder.key);
      return true;
    })
    .sort(
      (a, b) =>
        urgency[a.urgency] - urgency[b.urgency] ||
        a.dueOn.localeCompare(b.dueOn) ||
        a.key.localeCompare(b.key)
    );
}

/** Unified in-app attention centre (PRJ-2090): every current reminder type in
 * one list, plus bill occurrences awaiting confirmation and credit-card data
 * gaps. Unlike the daily email this is current state, not "not yet sent", so
 * already-emailed items still show until the underlying thing is fixed. */
export type AttentionItem = {
  key: string;
  source: 'reminder' | 'bill' | 'credit' | 'income' | 'planning';
  type: string;
  urgency: Reminder['urgency'];
  title: string;
  detail: string;
  dueOn: string | null;
  path: string;
};
export const attentionItemSchema = z.object({
  key: z.string(),
  source: z.enum(['reminder', 'bill', 'credit', 'income', 'planning']),
  type: z.string(),
  urgency: z.enum(['overdue', 'today', 'upcoming', 'review']),
  title: z.string(),
  detail: z.string(),
  dueOn: calendarDateSchema.nullable(),
  path: z.string(),
});
export const attentionResponseSchema = z.object({
  asOf: calendarDateSchema,
  items: attentionItemSchema.array(),
  counts: z.object({
    total: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
    today: z.number().int().nonnegative(),
    upcoming: z.number().int().nonnegative(),
    review: z.number().int().nonnegative(),
  }),
});
export type AttentionResponse = z.infer<typeof attentionResponseSchema>;
export type AttentionBill = {
  id: string;
  name: string;
  dueOn: string;
  amountPence: number | null;
  status: string;
};
export type AttentionCard = {
  id: string;
  name: string;
  statementDay: number | null;
  purchaseAprBps: number;
  balanceTransferAprBps: number | null;
  archivedAt: string | null;
  /** 'none' when no Direct Debit is recorded (PRJ-2068). */
  directDebit?: string;
  purchasePromoAprBps?: number | null;
  purchasePromoEndsOn?: string | null;
  transferPromoAprBps?: number | null;
  transferPromoEndsOn?: string | null;
};
/** One active bill's current setup, for data-quality attention items
 * (PRJ-2069 unknown method/source, PRJ-2070 possible duplicates). */
export type AttentionBillSetup = {
  id: string;
  name: string;
  method: string;
  hasSource: boolean;
};
/** Planning setup state (PRJ-2075): goals and forecast destination. */
export type AttentionPlanning = {
  goalCount: number;
  forecastMonthlyPence: number;
  hasForecastDestination: boolean;
};
/** Normalise a bill name for duplicate detection: case, punctuation and a
 * trailing parenthetical qualifier are ignored, so "Google AI Pro" and
 * "Google AI Pro (business)" group together. Detection only ever flags for
 * review; nothing is cancelled or merged automatically. */
export function billDuplicateKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)\s*$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
/** Above 100% APR is treated as a data-entry error to review, never silently
 * used: the live Chase balance-transfer rate read 209.90% (PRJ-2068). */
export const IMPLAUSIBLE_APR_BPS = 10_000;
export function buildAttentionItems(input: {
  context: ReminderContext;
  settings: NotificationSettings;
  bills?: readonly AttentionBill[];
  cards?: readonly AttentionCard[];
  billSetups?: readonly AttentionBillSetup[];
  planning?: AttentionPlanning;
}): AttentionItem[] {
  const { context, settings } = input;
  const items: AttentionItem[] = [];
  for (const { type, check } of REMINDER_CHECKS) {
    if (!settings[type]) continue;
    for (const reminder of check(context))
      items.push({ ...reminder, source: 'reminder' });
  }
  for (const bill of input.bills ?? []) {
    if (bill.status !== 'needs_confirmation') continue;
    items.push({
      key: `bill-needs-confirmation:${bill.id}`,
      source: 'bill',
      type: 'billNeedsConfirmation',
      urgency: bill.dueOn < context.asOf ? 'overdue' : 'today',
      title: `${bill.name} needs confirmation`,
      detail:
        bill.amountPence == null
          ? `Due ${bill.dueOn}; confirm whether it was paid and for how much.`
          : `${formatPence(bill.amountPence)} due ${bill.dueOn} is not confirmed as paid.`,
      dueOn: bill.dueOn,
      path: '/bills',
    });
  }
  for (const card of input.cards ?? []) {
    if (card.archivedAt) continue;
    const implausible = (
      [
        ['purchase', card.purchaseAprBps],
        ['balance-transfer', card.balanceTransferAprBps],
      ] as const
    ).filter(([, bps]) => bps != null && bps > IMPLAUSIBLE_APR_BPS);
    for (const [kind, bps] of implausible)
      items.push({
        key: `card-apr:${card.id}:${kind}`,
        source: 'credit',
        type: 'cardAprReview',
        urgency: 'review',
        title: `${card.name} ${kind} APR looks wrong`,
        detail: `Recorded as ${((bps as number) / 100).toFixed(2)}% APR, above 100%. Check the card terms and correct it before relying on interest estimates.`,
        dueOn: null,
        path: '/cards',
      });
    if (card.statementDay == null)
      items.push({
        key: `card-statement-day:${card.id}`,
        source: 'credit',
        type: 'cardStatementDayMissing',
        urgency: 'review',
        title: `${card.name} has no statement day`,
        detail:
          'Add the statement day (and Direct Debit amount if you have one) so due dates and repayment planning can be worked out.',
        dueOn: null,
        path: '/cards',
      });
  }
  // Bill setup gaps (PRJ-2069) and possible duplicates (PRJ-2070), aggregated
  // so the centre stays readable however many bills are incomplete.
  const setups = input.billSetups ?? [];
  const incomplete = setups.filter(
    (bill) => bill.method === 'unknown' || !bill.hasSource
  );
  if (incomplete.length > 0)
    items.push({
      key: 'bill-setup-incomplete',
      source: 'bill',
      type: 'billSetupIncomplete',
      urgency: 'review',
      title: `${incomplete.length} bill${incomplete.length === 1 ? '' : 's'} missing payment method or funding source`,
      detail: `${incomplete.map((bill) => bill.name).join(', ')}. Add how each is paid and what it is paid from so matching and cashflow stop guessing; nothing is inferred for you.`,
      dueOn: null,
      path: '/bills',
    });
  const byDuplicateKey = new Map<string, AttentionBillSetup[]>();
  for (const bill of setups) {
    const key = billDuplicateKey(bill.name);
    if (!key) continue;
    byDuplicateKey.set(key, [...(byDuplicateKey.get(key) ?? []), bill]);
  }
  for (const [key, group] of byDuplicateKey) {
    if (group.length < 2) continue;
    items.push({
      key: `bill-duplicate:${key}`,
      source: 'bill',
      type: 'billDuplicateReview',
      urgency: 'review',
      title: `Possible duplicate bills: ${group.map((bill) => bill.name).join(' / ')}`,
      detail:
        'These active bills look like the same subscription recorded twice. Check whether both should keep running; Finance never cancels anything automatically.',
      dueOn: null,
      path: '/bills',
    });
  }
  // Card repayment setup (PRJ-2068): no Direct Debit recorded, or a promo
  // rate with no end date, aggregated per gap kind.
  const activeCards = (input.cards ?? []).filter((card) => !card.archivedAt);
  const noDirectDebit = activeCards.filter(
    (card) => card.directDebit === 'none'
  );
  if (noDirectDebit.length > 0)
    items.push({
      key: 'card-direct-debit-missing',
      source: 'credit',
      type: 'cardDirectDebitMissing',
      urgency: 'review',
      title: `${noDirectDebit.length} card${noDirectDebit.length === 1 ? '' : 's'} with no Direct Debit recorded`,
      detail: `${noDirectDebit.map((card) => card.name).join(', ')}. Record the Direct Debit type, amount and account (or confirm there is none) so repayment planning is honest.`,
      dueOn: null,
      path: '/cards',
    });
  for (const card of activeCards) {
    const promos = (
      [
        ['purchase', card.purchasePromoAprBps, card.purchasePromoEndsOn],
        ['balance-transfer', card.transferPromoAprBps, card.transferPromoEndsOn],
      ] as const
    ).filter(([, bps, endsOn]) => bps != null && !endsOn);
    for (const [kind] of promos)
      items.push({
        key: `card-promo-end:${card.id}:${kind}`,
        source: 'credit',
        type: 'cardPromoEndMissing',
        urgency: 'review',
        title: `${card.name} ${kind} promo has no end date`,
        detail:
          'A promotional rate is recorded without the date it ends, so the jump to the standard rate is invisible. Add the promo end date from the card terms.',
        dueOn: null,
        path: '/cards',
      });
  }
  // Payroll completeness (PRJ-2067): received payments in records-mode tax
  // years that are missing gross or PAYE understate income, PSA, the tax
  // report and the set-aside. Net pay is never treated as gross.
  const modes = {
    ...(context.incomePreferences?.salaryRecordModeByYear ?? {}),
    ...(context.salaryRecordModeByYear ?? {}),
  };
  const incompletePayroll = (context.payrollPayments ?? []).filter(
    (payment) =>
      payment.paidOn <= context.asOf &&
      (payment.grossPence == null || payment.payePence == null) &&
      modes[ukTaxYear(payment.paidOn)] !== 'annual'
  );
  if (incompletePayroll.length > 0)
    items.push({
      key: 'payroll-incomplete',
      source: 'income',
      type: 'payrollIncomplete',
      urgency: 'review',
      title: `${incompletePayroll.length} payroll payment${incompletePayroll.length === 1 ? '' : 's'} missing gross pay or PAYE`,
      detail:
        'Income, PSA, the tax report and the set-aside use known subtotals only until the payslip gross and PAYE are added (or the tax year is switched to annual totals). Net pay is never treated as gross pay.',
      dueOn: null,
      path: '/income',
    });
  // Planning setup (PRJ-2075): only flag a wholly empty setup, or a monthly
  // forecast amount with nowhere for it to go. Having goals but no forecast
  // (or the reverse) is a legitimate choice and stays silent.
  const planning = input.planning;
  if (
    planning &&
    ((planning.goalCount === 0 && planning.forecastMonthlyPence === 0) ||
      (planning.forecastMonthlyPence > 0 && !planning.hasForecastDestination))
  )
    items.push({
      key: 'planning-setup-incomplete',
      source: 'planning',
      type: 'planningSetupIncomplete',
      urgency: 'review',
      title:
        planning.forecastMonthlyPence > 0
          ? 'Forecast saving has no destination account'
          : 'No savings goal or forecast set up',
      detail:
        planning.forecastMonthlyPence > 0
          ? 'A monthly forecast amount is set but no destination account is chosen, so freed cash is not redirected anywhere.'
          : 'Add a goal and a forecast destination so cash freed when bills end is redirected on purpose instead of drifting.',
      dueOn: null,
      path: '/goals',
    });
  const urgency = { overdue: 0, today: 1, upcoming: 2, review: 3 };
  const seen = new Set<string>();
  return items
    .filter((item) => !seen.has(item.key) && seen.add(item.key))
    .sort(
      (a, b) =>
        urgency[a.urgency] - urgency[b.urgency] ||
        (a.dueOn ?? '9999-12-31').localeCompare(b.dueOn ?? '9999-12-31') ||
        a.key.localeCompare(b.key)
    );
}
export function attentionResponse(
  asOf: string,
  items: AttentionItem[]
): AttentionResponse {
  const count = (urgency: AttentionItem['urgency']) =>
    items.filter((item) => item.urgency === urgency).length;
  return {
    asOf,
    items,
    counts: {
      total: items.length,
      overdue: count('overdue'),
      today: count('today'),
      upcoming: count('upcoming'),
      review: count('review'),
    },
  };
}
export function weeklyDigestFigures(context: ReminderContext) {
  const accounts = context.accounts.filter(
    (account) =>
      !account.archivedAt &&
      account.status !== 'closed' &&
      account.openedOn <= context.asOf
  );
  const from = addCalendarDays(context.asOf, -7);
  const balances = activityBalances({
    from,
    to: context.asOf,
    accountIds: accounts.map((row) => row.id),
    snapshots: context.snapshots,
    entries: context.entries,
  });
  let totalPence = 0;
  let changePence = 0;
  let unknownBalances = 0;
  let unknownChanges = 0;
  for (const account of accounts) {
    const rows = balances.byAccount[account.id]!;
    const first = rows[0]?.balancePence ?? null;
    const last = rows.at(-1)?.balancePence ?? null;
    if (last == null) unknownBalances += 1;
    else totalPence += last;
    if (first == null || last == null) unknownChanges += 1;
    else changePence += last - first;
  }
  const interestPence = context.entries
    .filter(
      (row) =>
        row.kind === 'interest' &&
        !row.isPlanned &&
        row.contributedOn > from &&
        row.contributedOn <= context.asOf &&
        accounts.some((account) => account.id === row.accountId)
    )
    .reduce((sum, row) => sum + row.amountPence, 0);
  const end = addCalendarDays(context.asOf, 30);
  const upcoming: { title: string; dueOn: string; path: Reminder['path'] }[] =
    [];
  for (const account of accounts) {
    const name = accountName(context, account);
    if (account.status !== 'active') continue;
    if (account.type === 'regular_saver' && account.depositDay != null) {
      const paidMonths = new Set(
        deposits(context, account.id).map((row) =>
          row.contributedOn.slice(0, 7)
        )
      );
      for (const dueOn of scheduledDepositDates(
        account.openedOn,
        account.depositDay,
        12
      )) {
        if (
          dueOn < context.asOf ||
          dueOn > end ||
          (account.maturesOn && dueOn > account.maturesOn) ||
          paidMonths.has(dueOn.slice(0, 7))
        )
          continue;
        upcoming.push({
          title: `${name} deposit${
            account.monthlyLimitPence == null
              ? ''
              : ` Â· up to ${formatPence(account.monthlyLimitPence)}`
          }`,
          dueOn,
          path: '/activity',
        });
      }
    }
    if (
      account.maturesOn &&
      account.maturesOn >= context.asOf &&
      account.maturesOn <= end
    )
      upcoming.push({
        title: `${name} maturity`,
        dueOn: account.maturesOn,
        path: '/',
      });
    // Include future rate changes when looking ahead, not just today's rate.
    const bonusDates = new Set(
      eachCalendarDate(context.asOf, end).flatMap((day) => {
        const rate = currentRate(rates(context, account.id), day);
        return rate?.isBonus &&
          rate.bonusEndsOn &&
          rate.bonusEndsOn >= context.asOf &&
          rate.bonusEndsOn <= end
          ? [rate.bonusEndsOn]
          : [];
      })
    );
    for (const dueOn of bonusDates)
      upcoming.push({
        title: `${name} bonus rate ends`,
        dueOn,
        path: '/dashboard',
      });
  }
  return {
    from,
    to: context.asOf,
    totalPence,
    changePence,
    unknownBalances,
    unknownChanges,
    interestPence,
    upcoming: upcoming.sort(
      (a, b) => a.dueOn.localeCompare(b.dueOn) || a.title.localeCompare(b.title)
    ),
    isa: reminderIsaAllowance(context),
    taxYear: ukTaxYear(context.asOf),
  };
}
