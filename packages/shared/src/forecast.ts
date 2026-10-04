import { z } from 'zod';
import { addCalendarDays, addCalendarMonths } from './calendar';
import { scheduledDepositDates, monthlyFactorFromAerBps, REGULAR_SAVER_TERM_MONTHS } from './interest';
import { limitsForTaxYear } from './isa-allowance';
import { formatBps } from './money';
import { currentAerBps, currentRate, type RateObservation } from './overview';
import { weightedAerBps } from './rate-gap';
import { countsAsSavings } from './net-worth';
import { calendarDateSchema, penceSchema, type AccountStatus, type AccountType } from './savings';
import { ukTaxYear } from './tax-year';
import { lifetimeIsaBonus, LIFETIME_ISA_RULES } from './lifetime-isa';

/**
 * Savings forecast. Each step is one calendar month from today (Europe/London).
 * Within a step, in order: interest on the opening balance at the rate in force
 * on the step's last day (monthly compounding, rounded to whole pence per
 * account), then deposits dated in the step, then Lifetime ISA bonus, then
 * maturities roll into their destination. Every figure is integer pence.
 * Accounts with no known balance are left out. The forecast holds today's rates
 * and is an illustration, never a promise.
 */

export const FORECAST_HORIZONS = [3, 6, 12, 24] as const;

/** Government bonus on Lifetime ISA subscriptions: 25%, on up to £4,000 a tax year. */
export const LISA_BONUS_BPS = LIFETIME_ISA_RULES.bonusRateBps;

export const forecastSettingsSchema = z.object({
  /** Extra amount saved every month, on the step's last day. */
  monthlyPence: penceSchema.nonnegative(),
  monthlyAccountId: z.string().min(1).nullable(),
  /** Where a maturing account's money goes: account id → destination account id. */
  destinations: z.record(z.string(), z.string()),
});

export type ForecastSettings = z.infer<typeof forecastSettingsSchema>;

export const DEFAULT_FORECAST_SETTINGS: ForecastSettings = { monthlyPence: 0, monthlyAccountId: null, destinations: {} };

export type ForecastAccount = {
  id: string;
  name: string;
  type: AccountType;
  status: AccountStatus;
  balancePence: number | null;
  openedOn: string;
  maturesOn: string | null;
  monthlyLimitPence: number | null;
  depositDay: number | null;
  rates: readonly RateObservation[];
};

export type ForecastEntry = {
  accountId: string;
  contributedOn: string;
  amountPence: number;
  isPlanned: boolean;
  kind: string;
  bonusForTaxYear?: string | null | undefined;
};

export type ForecastPoint = {
  date: string;
  totalPence: number;
  /** Cumulative since today. */
  depositsPence: number;
  interestPence: number;
  bonusPence: number;
  byAccount: Record<string, number>;
};

export type ForecastResult = {
  startPence: number;
  points: ForecastPoint[];
  assumptions: string[];
};

export function forecastSavings(input: {
  today: string;
  months: number;
  accounts: readonly ForecastAccount[];
  entries?: readonly ForecastEntry[];
  settings?: ForecastSettings;
  /** Lifetime ISA subscriptions already made this tax year, for the bonus cap. */
  lisaSubscribedPence?: number;
}): ForecastResult {
  const settings = input.settings ?? DEFAULT_FORECAST_SETTINGS;
  const entries = input.entries ?? [];
  const assumptions = new Set<string>(['Rates stay as recorded today. Bonus rates end on their end date.']);
  // The forecast covers savings only: pensions and liabilities are left out.
  const savings = input.accounts.filter((account) => countsAsSavings(account.type));
  const known = savings.filter((account) => account.status !== 'closed' && account.balancePence != null);
  if (known.length < savings.filter((account) => account.status !== 'closed').length)
    assumptions.add('Accounts without a recorded balance are left out.');
  const balances = new Map(known.map((account) => [account.id, account.balancePence!]));
  const open = new Set(known.map((account) => account.id));
  const byId = new Map(known.map((account) => [account.id, account]));
  const depositMonths = new Map<string, Set<string>>();
  for (const entry of entries) {
    if (entry.amountPence <= 0 || (entry.kind !== 'deposit' && entry.kind !== 'transfer_in')) continue;
    const months = depositMonths.get(entry.accountId) ?? new Set<string>();
    months.add(entry.contributedOn.slice(0, 7));
    depositMonths.set(entry.accountId, months);
  }
  const planned = entries.filter((entry) => entry.isPlanned && entry.contributedOn > input.today && entry.amountPence !== 0);
  if (planned.length > 0) assumptions.add('Planned payments arrive on their dates.');
  if (settings.monthlyPence > 0 && settings.monthlyAccountId && open.has(settings.monthlyAccountId))
    assumptions.add(`An extra saving arrives at the end of every month into ${byId.get(settings.monthlyAccountId)!.name}.`);

  for (const account of known) noteBonus(account, input.today, addCalendarMonths(input.today, input.months), assumptions);

  let lisaYear = ukTaxYear(input.today);
  let lisaUsed = input.lisaSubscribedPence ?? 0;
  const totals = { deposits: 0, interest: 0, bonus: 0 };
  const startPence = sum(balances);
  const points: ForecastPoint[] = [point(input.today, balances, totals)];
  let from = input.today;

  for (let step = 1; step <= input.months; step += 1) {
    const to = addCalendarMonths(input.today, step);
    // Interest on the opening balance.
    for (const id of open) {
      const account = byId.get(id)!;
      const balance = balances.get(id)!;
      const aer = currentAerBps(account.rates, to) ?? 0;
      const interest = balance > 0 ? Math.round(balance * monthlyFactorFromAerBps(aer)) : 0;
      balances.set(id, balance + interest);
      totals.interest += interest;
    }
    // Deposits dated inside the step.
    const deposits: { accountId: string; date: string; amountPence: number; kind?: string }[] = [];
    for (const entry of planned)
      if (entry.contributedOn > from && entry.contributedOn <= to)
        deposits.push({ accountId: entry.accountId, date: entry.contributedOn, amountPence: entry.amountPence, kind: entry.kind });
    for (const account of known) {
      if (account.type !== 'regular_saver' || account.depositDay == null || !account.monthlyLimitPence) continue;
      const maturity = account.maturesOn ?? addCalendarMonths(account.openedOn, REGULAR_SAVER_TERM_MONTHS);
      for (const date of scheduledDepositDates(account.openedOn, account.depositDay, REGULAR_SAVER_TERM_MONTHS)) {
        if (date <= from || date > to || date > maturity) continue;
        if (depositMonths.get(account.id)?.has(date.slice(0, 7))) continue;
        deposits.push({ accountId: account.id, date, amountPence: account.monthlyLimitPence });
        assumptions.add('Regular savers receive their monthly limit on the deposit day until they mature.');
      }
    }
    if (settings.monthlyPence > 0 && settings.monthlyAccountId)
      deposits.push({ accountId: settings.monthlyAccountId, date: to, amountPence: settings.monthlyPence });
    deposits.sort((left, right) => left.date.localeCompare(right.date));
    for (const deposit of deposits) {
      const target = resolveOpen(deposit.accountId, open, settings, byId);
      if (target == null) continue;
      balances.set(target, balances.get(target)! + deposit.amountPence);
      if (deposit.kind === 'government_bonus') {
        totals.bonus += deposit.amountPence;
        assumptions.add('Logged government bonus plans arrive on their dates and do not earn a further bonus or use subscription room.');
        continue;
      }
      totals.deposits += deposit.amountPence;
      const account = byId.get(target)!;
      if (account.type === 'lifetime_isa' && deposit.amountPence > 0) {
        const year = ukTaxYear(deposit.date);
        if (year !== lisaYear) {
          lisaYear = year;
          lisaUsed = 0;
        }
        const eligible = Math.max(0, Math.min(deposit.amountPence, limitsForTaxYear(year).lifetimePence - lisaUsed));
        lisaUsed += eligible;
        // Explicit bonus plans can be edited or aggregated, so do not also invent
        // a bonus for logged planned deposits in that account/contribution year.
        // Monthly extra-saving assumptions still earn their separate bonus.
        const hasBonusPlan = deposit.kind != null && planned.some((entry) => entry.kind === 'government_bonus' &&
          entry.accountId === deposit.accountId && (entry.bonusForTaxYear ?? ukTaxYear(entry.contributedOn)) === year);
        if (hasBonusPlan) assumptions.add('Where a Lifetime ISA has an explicit bonus plan, planned deposits in that contribution year use the logged bonus plans only; add any missing bonus plans for a complete projection.');
        const bonus = hasBonusPlan ? 0 : lifetimeIsaBonus(eligible);
        if (bonus > 0) {
          balances.set(target, balances.get(target)! + bonus);
          totals.bonus += bonus;
          assumptions.add('Lifetime ISA deposits earn the 25% government bonus, up to £4,000 of deposits a tax year.');
        }
      }
    }
    // Maturities roll into their destination.
    for (const id of [...open]) {
      const account = byId.get(id)!;
      if (account.type !== 'fixed_term' && account.type !== 'regular_saver') continue;
      if (account.maturesOn == null || account.maturesOn <= from || account.maturesOn > to) continue;
      const destination = destinationFor(account, open, settings, byId, to);
      if (destination == null) {
        assumptions.add(`${account.name} stays put after it matures; no destination is set.`);
        continue;
      }
      balances.set(destination, balances.get(destination)! + balances.get(id)!);
      balances.set(id, 0);
      open.delete(id);
      assumptions.add(`${account.name} rolls into ${byId.get(destination)!.name} when it matures on ${account.maturesOn}.`);
    }
    points.push(point(to, balances, totals));
    from = to;
  }

  return { startPence, points, assumptions: [...assumptions] };
}

/** Default rollover destination: the open easy-access account with the best rate. */
export function bestEasyAccess(
  accounts: readonly ForecastAccount[],
  date: string,
  exclude?: string,
): ForecastAccount | null {
  let best: ForecastAccount | null = null;
  let bestRate = -1;
  for (const account of accounts) {
    if (account.type !== 'easy_access' || account.id === exclude) continue;
    const rate = currentAerBps(account.rates, date) ?? 0;
    if (rate > bestRate || (rate === bestRate && best && account.name < best.name)) {
      best = account;
      bestRate = rate;
    }
  }
  return best;
}

// Goals ---------------------------------------------------------------------

export type GoalStatus = 'achieved' | 'on_track' | 'behind';

export type GoalSummary = {
  currentPence: number;
  forecastAtTargetPence: number;
  shortfallPence: number;
  monthsLeft: number;
  requiredMonthlyPence: number;
  status: GoalStatus;
  progressBps: number;
};

/** Whole calendar months from `today` until `target`, never negative. */
export function wholeMonthsUntil(today: string, target: string): number {
  if (target <= today) return 0;
  let months = 0;
  while (addCalendarMonths(today, months + 1) <= target) months += 1;
  return months;
}

/**
 * Progress, forecast at the target date, and the monthly amount still needed.
 * Linked accounts use the forecast (interest, scheduled and planned deposits,
 * LISA bonus). A goal with no linked accounts uses its manual amount and earns
 * nothing. The required monthly amount assumes deposits at each month end
 * growing at the linked accounts' balance-weighted AER, rounded up to the penny.
 */
export function summariseGoal(input: {
  today: string;
  targetPence: number;
  targetDate: string;
  manualPence: number | null;
  linked: readonly ForecastAccount[];
  entries?: readonly ForecastEntry[];
  settings?: ForecastSettings;
  lisaSubscribedPence?: number;
}): GoalSummary {
  const monthsLeft = wholeMonthsUntil(input.today, input.targetDate);
  let currentPence: number;
  let forecastAtTargetPence: number;
  let aerBps = 0;
  if (input.linked.length === 0) {
    currentPence = input.manualPence ?? 0;
    forecastAtTargetPence = currentPence;
  } else {
    const ids = new Set(input.linked.map((account) => account.id));
    const settings = input.settings ?? DEFAULT_FORECAST_SETTINGS;
    const forecast = forecastSavings({
      today: input.today,
      months: monthsLeft,
      accounts: input.linked,
      entries: (input.entries ?? []).filter((entry) => ids.has(entry.accountId)),
      settings: {
        ...settings,
        monthlyAccountId: settings.monthlyAccountId && ids.has(settings.monthlyAccountId) ? settings.monthlyAccountId : null,
      },
      ...(input.lisaSubscribedPence == null ? {} : { lisaSubscribedPence: input.lisaSubscribedPence }),
    });
    currentPence = forecast.startPence;
    forecastAtTargetPence = forecast.points.at(-1)?.totalPence ?? currentPence;
    aerBps =
      weightedAerBps(
        input.linked.map((account) => ({
          aerBps: currentAerBps(account.rates, input.today),
          balancePence: account.balancePence,
        })),
      ) ?? 0;
  }
  const shortfallPence = Math.max(0, input.targetPence - forecastAtTargetPence);
  const status: GoalStatus =
    currentPence >= input.targetPence ? 'achieved' : forecastAtTargetPence >= input.targetPence ? 'on_track' : 'behind';
  return {
    currentPence,
    forecastAtTargetPence,
    shortfallPence,
    monthsLeft,
    requiredMonthlyPence: requiredMonthly(shortfallPence, monthsLeft, aerBps),
    status,
    progressBps:
      input.targetPence <= 0 ? 10_000 : Math.min(10_000, Math.max(0, Math.floor((currentPence * 10_000) / input.targetPence))),
  };
}

/**
 * Level month-end deposit that grows to `shortfallPence` in `months` months at
 * `aerBps`. With no months left the whole shortfall is due now.
 */
export function requiredMonthly(shortfallPence: number, months: number, aerBps: number): number {
  if (shortfallPence <= 0) return 0;
  if (months <= 0) return shortfallPence;
  const rate = monthlyFactorFromAerBps(aerBps);
  if (rate === 0) return Math.ceil(shortfallPence / months);
  return Math.ceil((shortfallPence * rate) / ((1 + rate) ** months - 1));
}

export const goalSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  targetPence: penceSchema.positive(),
  targetDate: calendarDateSchema,
  manualPence: penceSchema.nonnegative().nullable(),
  accountIds: z.array(z.string().min(1)),
  notes: z.string().nullable(),
  createdAt: z.string().datetime(),
  archivedAt: z.string().datetime().nullable(),
});

export const goalInputSchema = goalSchema
  .omit({ id: true, userId: true, createdAt: true, archivedAt: true })
  .extend({
    manualPence: penceSchema.nonnegative().nullable().default(null),
    accountIds: z.array(z.string().min(1)).max(50).default([]),
    notes: z.string().max(500).nullable().default(null),
  });

export const goalUpdateSchema = goalInputSchema.partial().extend({
  archivedAt: z.string().datetime().nullable().optional(),
});

export type Goal = z.infer<typeof goalSchema>;
export type GoalInput = z.infer<typeof goalInputSchema>;
export type GoalUpdate = z.infer<typeof goalUpdateSchema>;

function noteBonus(account: ForecastAccount, today: string, end: string, assumptions: Set<string>) {
  const live = currentRate(account.rates, today);
  if (!live?.isBonus || live.bonusEndsOn == null || live.bonusEndsOn >= end) return;
  const after = currentRate(account.rates, addCalendarDays(live.bonusEndsOn, 1));
  assumptions.add(
    after
      ? `${account.name}'s bonus ends on ${live.bonusEndsOn}, then it earns ${formatBps(after.aerBps)}.`
      : `${account.name}'s bonus ends on ${live.bonusEndsOn}. No follow-on rate is recorded, so 0% is assumed after that.`,
  );
}

function resolveOpen(
  accountId: string,
  open: ReadonlySet<string>,
  settings: ForecastSettings,
  byId: ReadonlyMap<string, ForecastAccount>,
): string | null {
  let current: string | undefined = accountId;
  for (let hops = 0; current && hops < 10; hops += 1) {
    if (open.has(current)) return current;
    if (!byId.has(current)) return null;
    current = settings.destinations[current];
  }
  return null;
}

function destinationFor(
  account: ForecastAccount,
  open: ReadonlySet<string>,
  settings: ForecastSettings,
  byId: ReadonlyMap<string, ForecastAccount>,
  date: string,
): string | null {
  const chosen = settings.destinations[account.id];
  if (chosen && chosen !== account.id && open.has(chosen)) return chosen;
  const candidates = [...open].map((id) => byId.get(id)!);
  return bestEasyAccess(candidates, date, account.id)?.id ?? null;
}

function sum(balances: ReadonlyMap<string, number>): number {
  let total = 0;
  for (const value of balances.values()) total += value;
  return total;
}

function point(
  date: string,
  balances: ReadonlyMap<string, number>,
  totals: { deposits: number; interest: number; bonus: number },
): ForecastPoint {
  return {
    date,
    totalPence: sum(balances),
    depositsPence: totals.deposits,
    interestPence: totals.interest,
    bonusPence: totals.bonus,
    byAccount: Object.fromEntries(balances),
  };
}
