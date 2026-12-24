import { z } from 'zod';
import { activityBalances } from './activity';
import { addCalendarDays, addCalendarMonths, eachCalendarDate } from './calendar';
import { currentAerBps, type RateObservation } from './overview';
import { accountTypeSchema, calendarDateSchema, type AccountType, type Contribution } from './savings';
import { ukTaxYear } from './tax-year';

/**
 * Interest earned versus interest the recorded rates imply.
 *
 * Expected interest accrues daily: the end-of-day balance (snapshots carried
 * forward through balance-affecting activity) earns AER ÷ days-in-that-year.
 * A constant balance therefore earns exactly its AER over a calendar year.
 * Accrual is kept as a float inside a period and rounded to the nearest pence
 * (half away from zero) once, at the end of each period (month or tax year).
 * Totals over several periods add the rounded period figures.
 *
 * Expected interest is tracked from the first day the account has both a
 * known balance and a rate. After that, a period's expected value is null when
 * any day in it has no balance or no rate. An account with no rate at all has
 * null expected values. Null never becomes zero. The actual-versus-expected
 * comparison uses interest paid from that first tracked day.
 */

/** Actual is flagged when it is more than 5% below expected. */
export const INTEREST_SHORTFALL_RATIO = 0.95;

export type InterestPaymentFrequency = 'monthly' | 'annually' | 'maturity';

export type InterestAccountInput = {
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  providerColour: string | null;
  type: AccountType;
  openedOn: string;
  maturesOn: string | null;
  /** How the account pays interest. Defaults from the account type when not stored. */
  interestPayment?: InterestPaymentFrequency | null;
};

export type InterestPeriod = {
  key: string;
  actualPence: number;
  expectedPence: number | null;
};

export type InterestAccountReport = {
  accountId: string;
  name: string;
  providerId: string;
  providerName: string;
  type: AccountType;
  months: InterestPeriod[];
  taxYears: InterestPeriod[];
  /** All interest logged for the account. */
  actualPence: number;
  /** First day with a known balance and rate, or null when there never was one. */
  trackedFrom: string | null;
  /** Interest logged on or after `trackedFrom`, compared with expected. */
  trackedActualPence: number;
  expectedPence: number | null;
  differencePence: number | null;
  shortfall: boolean;
  interestPayment: InterestPaymentFrequency;
  accruedNotPaidPence: number | null;
  accruedSince: string | null;
};

export type InterestProviderMonth = {
  month: string;
  providers: { providerId: string; providerName: string; colour: string | null; actualPence: number }[];
};

export type InterestReport = {
  from: string;
  to: string;
  accounts: InterestAccountReport[];
  providerMonths: InterestProviderMonth[];
  headline: {
    thisTaxYearPence: number;
    last12MonthsPence: number;
    allTimePence: number;
  };
  accruedNotPaidPence: number;
};

/** Fixed terms and regular savers usually pay at maturity; other accounts monthly. */
export function defaultInterestPayment(type: AccountType): InterestPaymentFrequency {
  return type === 'fixed_term' || type === 'regular_saver' ? 'maturity' : 'monthly';
}

export type ImportedInterestTransaction = {
  id: string;
  accountId: string;
  postedOn: string;
  amountPence: number;
  description: string;
  merchant: string | null;
  contributionId?: string | null;
};

/**
 * Interest paid into an account and imported as a spending transaction
 * (e.g. Emma "Interest for November 2026", Type=Interest) rather than logged
 * as a savings contribution. Positive, interest-labelled rows only; rows
 * linked to a contribution and exact manual duplicates are dropped so the
 * same payment is never counted twice.
 */
export function importedInterestEntries(
  transactions: readonly ImportedInterestTransaction[],
  manual: readonly { accountId: string; contributedOn: string; amountPence: number; kind: string }[],
) {
  const seen = new Set(
    manual.filter((e) => e.kind === 'interest').map((e) => `${e.accountId}|${e.contributedOn}|${e.amountPence}`),
  );
  return transactions
    .filter(
      (row) =>
        row.amountPence > 0 &&
        !row.contributionId &&
        /\binterest\b/i.test(`${row.description} ${row.merchant ?? ''}`) &&
        !seen.has(`${row.accountId}|${row.postedOn}|${row.amountPence}`),
    )
    .map((row) => ({
      accountId: row.accountId,
      contributedOn: row.postedOn,
      amountPence: row.amountPence,
      affectsBalance: false,
      isPlanned: false,
      kind: 'interest' as const,
    }));
}

export function isInterestShortfall(actualPence: number, expectedPence: number | null): boolean {
  if (expectedPence == null || expectedPence <= 0) return false;
  return actualPence < expectedPence * INTEREST_SHORTFALL_RATIO;
}

/** Interest for one day on an end-of-day balance at `aerBps`. Not rounded. */
export function dailyAccrual(balancePence: number, aerBps: number, date: string): number {
  return (balancePence * aerBps) / 10_000 / daysInYear(date);
}

/** Round half away from zero to whole pence. */
export function roundPence(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

/**
 * Per-day expected accrual for one account, from the first day with both a
 * balance and a rate. Later days with no balance or no rate are null. When no
 * day qualifies, every day from opening is null.
 */
export function expectedDailyInterest(input: {
  from: string;
  to: string;
  openedOn: string;
  balances: readonly { date: string; balancePence: number | null }[];
  rates: readonly RateObservation[];
}): { date: string; accrual: number | null }[] {
  const start = input.from > input.openedOn ? input.from : input.openedOn;
  const byDate = new Map(input.balances.map((row) => [row.date, row.balancePence]));
  const days = eachCalendarDate(start, input.to).map((date) => {
    const balance = byDate.get(date);
    const aer = currentAerBps(input.rates, date);
    if (balance == null || aer == null) return { date, accrual: null };
    return { date, accrual: balance <= 0 ? 0 : dailyAccrual(balance, aer, date) };
  });
  const first = days.findIndex((day) => day.accrual != null);
  return first <= 0 ? days : days.slice(first);
}

/** Sum daily accruals into periods, rounding once at the end of each period. */
export function sumByPeriod(
  days: readonly { date: string; accrual: number | null }[],
  keyOf: (date: string) => string,
): Map<string, number | null> {
  const totals = new Map<string, number | null>();
  for (const day of days) {
    const key = keyOf(day.date);
    const current = totals.has(key) ? totals.get(key)! : 0;
    totals.set(key, current == null || day.accrual == null ? null : current + day.accrual);
  }
  for (const [key, value] of totals) totals.set(key, value == null ? null : roundPence(value));
  return totals;
}

export function interestEarned(input: {
  today: string;
  accounts: readonly InterestAccountInput[];
  snapshots: readonly { accountId: string; recordedOn: string; balancePence: number }[];
  entries: readonly Pick<
    Contribution,
    'accountId' | 'contributedOn' | 'amountPence' | 'affectsBalance' | 'isPlanned' | 'kind'
  >[];
  rates: readonly (RateObservation & { accountId: string })[];
}): InterestReport {
  const { today } = input;
  const from = input.accounts.reduce((min, account) => (account.openedOn < min ? account.openedOn : min), today);
  const balances = activityBalances({
    from,
    to: today,
    snapshots: input.snapshots,
    entries: input.entries,
    accountIds: input.accounts.map((account) => account.id),
  });
  const interestEntries = input.entries.filter(
    (entry) => entry.kind === 'interest' && !entry.isPlanned && entry.contributedOn <= today,
  );
  const yearAgo = addCalendarDays(addCalendarMonths(today, -12), 1);
  const taxYear = ukTaxYear(today);

  const accounts = input.accounts.map((account): InterestAccountReport => {
    const paid = interestEntries.filter((entry) => entry.accountId === account.id);
    const rates = input.rates.filter((rate) => rate.accountId === account.id);
    const days = expectedDailyInterest({
      from,
      to: today,
      openedOn: account.openedOn,
      balances: balances.byAccount[account.id] ?? [],
      rates,
    });
    const trackedFrom = days.find((day) => day.accrual != null)?.date ?? null;
    const months = periods(days, paid, monthOf);
    const taxYears = periods(days, paid, ukTaxYear);
    const actualPence = paid.reduce((sum, entry) => sum + entry.amountPence, 0);
    const trackedActualPence = paid
      .filter((entry) => trackedFrom != null && entry.contributedOn >= trackedFrom)
      .reduce((sum, entry) => sum + entry.amountPence, 0);
    const tracked = months.filter((month) => trackedFrom != null && month.key >= trackedFrom.slice(0, 7));
    const expectedPence = trackedFrom == null ? null : sumNullable(tracked.map((month) => month.expectedPence));
    const interestPayment = account.interestPayment ?? defaultInterestPayment(account.type);
    // Monthly interest for the current month has not been paid yet, and
    // annual/maturity interest is not due until its payment date, so neither
    // is a shortfall. Compare monthly payers on completed months only.
    const completed = tracked.filter((month) => month.key < monthOf(today));
    const completedExpected = trackedFrom == null ? null : sumNullable(completed.map((month) => month.expectedPence));
    const completedActual = paid
      .filter((entry) => trackedFrom != null && entry.contributedOn >= trackedFrom && monthOf(entry.contributedOn) <= monthOf(today))
      .reduce((sum, entry) => sum + entry.amountPence, 0);
    const accrued = accruedNotPaid(days, paid, account, interestPayment, trackedFrom);
    return {
      accountId: account.id,
      name: account.name,
      providerId: account.providerId,
      providerName: account.providerName,
      type: account.type,
      months,
      taxYears,
      actualPence,
      trackedFrom,
      trackedActualPence,
      expectedPence,
      differencePence: expectedPence == null ? null : trackedActualPence - expectedPence,
      shortfall: interestPayment === 'monthly' && isInterestShortfall(completedActual, completedExpected),
      interestPayment,
      accruedNotPaidPence: accrued.pence,
      accruedSince: accrued.since,
    };
  });

  const visibleAccounts = accounts.filter(
    (row) => row.actualPence !== 0 || input.rates.some((rate) => rate.accountId === row.accountId),
  );
  const providerMonths = new Map<string, Map<string, InterestProviderMonth['providers'][number]>>();
  for (const entry of interestEntries) {
    const account = input.accounts.find((row) => row.id === entry.accountId);
    if (!account) continue;
    const month = monthOf(entry.contributedOn);
    const bucket = providerMonths.get(month) ?? new Map();
    const current = bucket.get(account.providerId) ?? {
      providerId: account.providerId,
      providerName: account.providerName,
      colour: account.providerColour,
      actualPence: 0,
    };
    current.actualPence += entry.amountPence;
    bucket.set(account.providerId, current);
    providerMonths.set(month, bucket);
  }
  const owned = new Set(input.accounts.map((account) => account.id));
  const ownedInterest = interestEntries.filter((entry) => owned.has(entry.accountId));
  const sum = (rows: typeof interestEntries) => rows.reduce((total, entry) => total + entry.amountPence, 0);

  return {
    from,
    to: today,
    accounts: visibleAccounts,
    providerMonths: [...providerMonths.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([month, providers]) => ({
        month,
        providers: [...providers.values()].sort((left, right) => left.providerName.localeCompare(right.providerName)),
      })),
    headline: {
      thisTaxYearPence: sum(ownedInterest.filter((entry) => ukTaxYear(entry.contributedOn) === taxYear)),
      last12MonthsPence: sum(ownedInterest.filter((entry) => entry.contributedOn >= yearAgo)),
      allTimePence: sum(ownedInterest),
    },
    accruedNotPaidPence: visibleAccounts.reduce((total, row) => total + (row.accruedNotPaidPence ?? 0), 0),
  };
}

/** The last 12 calendar months ending with `today`'s month, oldest first. */
export function lastTwelveMonths(today: string): string[] {
  return Array.from({ length: 12 }, (_, index) => monthOf(addCalendarMonths(`${today.slice(0, 7)}-01`, index - 11)));
}

export const interestPeriodSchema = z.object({
  key: z.string(),
  actualPence: z.number().int(),
  expectedPence: z.number().int().nullable(),
});

export const interestReportSchema = z.object({
  from: calendarDateSchema,
  to: calendarDateSchema,
  accounts: z.array(
    z.object({
      accountId: z.string(),
      name: z.string(),
      providerId: z.string(),
      providerName: z.string(),
      type: accountTypeSchema,
      months: z.array(interestPeriodSchema),
      taxYears: z.array(interestPeriodSchema),
      actualPence: z.number().int(),
      trackedFrom: calendarDateSchema.nullable(),
      trackedActualPence: z.number().int(),
      expectedPence: z.number().int().nullable(),
      differencePence: z.number().int().nullable(),
      shortfall: z.boolean(),
      interestPayment: z.enum(['monthly', 'annually', 'maturity']),
      accruedNotPaidPence: z.number().int().nullable(),
      accruedSince: calendarDateSchema.nullable(),
    }),
  ),
  providerMonths: z.array(
    z.object({
      month: z.string(),
      providers: z.array(
        z.object({
          providerId: z.string(),
          providerName: z.string(),
          colour: z.string().nullable(),
          actualPence: z.number().int(),
        }),
      ),
    }),
  ),
  headline: z.object({
    thisTaxYearPence: z.number().int(),
    last12MonthsPence: z.number().int(),
    allTimePence: z.number().int(),
  }),
  accruedNotPaidPence: z.number().int(),
});

function periods(
  days: readonly { date: string; accrual: number | null }[],
  paid: readonly { contributedOn: string; amountPence: number }[],
  keyOf: (date: string) => string,
): InterestPeriod[] {
  const expected = sumByPeriod(days, keyOf);
  const actual = new Map<string, number>();
  for (const entry of paid) {
    const key = keyOf(entry.contributedOn);
    actual.set(key, (actual.get(key) ?? 0) + entry.amountPence);
  }
  const keys = [...new Set([...expected.keys(), ...actual.keys()])].sort();
  return keys.map((key) => ({
    key,
    actualPence: actual.get(key) ?? 0,
    expectedPence: expected.has(key) ? expected.get(key)! : null,
  }));
}

/**
 * Estimated interest built up since the last payment, for accounts that pay
 * annually or at maturity. Monthly payers return 0. Null when data is missing.
 */
function accruedNotPaid(
  days: readonly { date: string; accrual: number | null }[],
  paid: readonly { contributedOn: string }[],
  account: InterestAccountInput,
  frequency: InterestPaymentFrequency,
  trackedFrom: string | null = null,
): { pence: number | null; since: string | null } {
  if (frequency === 'monthly') return { pence: 0, since: null };
  const last = paid.reduce<string | null>(
    (latest, entry) => (latest == null || entry.contributedOn > latest ? entry.contributedOn : latest),
    null,
  );
  const opened = last ? addCalendarDays(last, 1) : account.openedOn;
  // Accrual can only be estimated from the first tracked day, so label it so.
  const since = trackedFrom != null && trackedFrom > opened ? trackedFrom : opened;
  const end = account.maturesOn;
  let total = 0;
  for (const day of days) {
    if (day.date < since || (end != null && day.date > end)) continue;
    if (day.accrual == null) return { pence: null, since };
    total += day.accrual;
  }
  return { pence: roundPence(total), since };
}

function sumNullable(values: readonly (number | null)[]): number | null {
  let total = 0;
  for (const value of values) {
    if (value == null) return null;
    total += value;
  }
  return total;
}

function monthOf(date: string): string {
  return date.slice(0, 7);
}

function daysInYear(date: string): number {
  const year = Number(date.slice(0, 4));
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}
