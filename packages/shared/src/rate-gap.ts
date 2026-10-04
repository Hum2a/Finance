import { z } from 'zod';
import { calendarDaysBetween } from './calendar';
import { parsePercentToBps } from './money';
import { countsAsSavings } from './net-worth';
import { calendarDateSchema, type AccountStatus, type AccountType } from './savings';

/**
 * Reference rates are user-scoped rows in `reference_rates`. `boe_base` is the
 * Bank of England base rate (series IUDBEDR). `benchmark_*` rows are the best
 * available AER the user last saw for that kind of account; `effectiveFrom`
 * is the date they checked it. `cpi_annual` is the ONS CPI annual rate for the
 * month starting on `effectiveFrom`; it is the only kind that may be negative.
 */
export const BENCHMARK_KINDS = [
  'benchmark_easy_access',
  'benchmark_notice',
  'benchmark_cash_isa',
  'benchmark_fixed_1y',
] as const;

export const REFERENCE_RATE_KINDS = ['boe_base', 'cpi_annual', ...BENCHMARK_KINDS] as const;

export const BENCHMARK_LABELS: Record<BenchmarkKind, string> = {
  benchmark_easy_access: 'Easy access',
  benchmark_notice: 'Notice',
  benchmark_cash_isa: 'Cash ISA',
  benchmark_fixed_1y: 'Fixed 1-year',
};

/** A benchmark checked this many days ago or more is flagged as stale. */
export const BENCHMARK_STALE_DAYS = 30;

/** Bank of England database series for the official Bank Rate. */
export const BOE_BASE_RATE_SERIES = 'IUDBEDR';

export const referenceRateKindSchema = z.enum(REFERENCE_RATE_KINDS);

const referenceRateFields = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  kind: referenceRateKindSchema,
  rateBps: z.number().int().min(-10_000).max(100_000),
  effectiveFrom: calendarDateSchema,
});

function refineReferenceRate(value: { kind: ReferenceRateKind; rateBps: number; effectiveFrom: string }, ctx: z.RefinementCtx) {
  if (value.kind !== 'cpi_annual' && value.rateBps < 0)
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['rateBps'], message: 'Only CPI can be negative' });
  if (value.kind === 'cpi_annual' && !value.effectiveFrom.endsWith('-01'))
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['effectiveFrom'], message: 'CPI starts on the first of the month' });
}

export const referenceRateSchema = referenceRateFields.superRefine(refineReferenceRate);

export const referenceRateCreateSchema = referenceRateFields
  .omit({ id: true, userId: true })
  .superRefine(refineReferenceRate);

export const baseRateRefreshResponseSchema = z.object({
  status: z.enum(['updated', 'unchanged', 'failed']),
  rate: referenceRateSchema.nullable(),
});

export type ReferenceRateKind = (typeof REFERENCE_RATE_KINDS)[number];
export type BenchmarkKind = (typeof BENCHMARK_KINDS)[number];
export type ReferenceRate = z.infer<typeof referenceRateSchema>;
export type ReferenceRateCreate = z.infer<typeof referenceRateCreateSchema>;
export type BaseRateRefreshResponse = z.infer<typeof baseRateRefreshResponseSchema>;

/** Latest row of a kind whose start date has arrived. */
export function latestReferenceRate<T extends { kind: string; rateBps: number; effectiveFrom: string }>(
  rows: readonly T[],
  kind: ReferenceRateKind,
  today: string,
): T | null {
  let latest: T | null = null;
  for (const row of rows) {
    if (row.kind !== kind || row.effectiveFrom > today) continue;
    if (!latest || row.effectiveFrom > latest.effectiveFrom) latest = row;
  }
  return latest;
}

export type RateGapAccount = {
  id: string;
  name: string;
  providerName: string;
  type: AccountType;
  status: AccountStatus;
  isIsa: boolean;
  isaType: string | null;
  isFlexibleIsa: boolean;
  maturesOn: string | null;
  noticeDays: number | null;
  aerBps: number | null;
  balancePence: number | null;
};

export type BlendedAer = {
  overall: number | null;
  cash: number | null;
  byType: Partial<Record<AccountType, number>>;
};

/**
 * Balance-weighted AER: Σ(balance × aerBps) / Σ(balance), rounded to whole
 * basis points. Accounts with no rate or no positive balance are left out.
 */
export function weightedAerBps(rows: readonly { aerBps: number | null; balancePence: number | null }[]): number | null {
  let weighted = 0;
  let total = 0;
  for (const row of rows) {
    if (row.aerBps == null || row.balancePence == null || row.balancePence <= 0) continue;
    weighted += row.balancePence * row.aerBps;
    total += row.balancePence;
  }
  if (total === 0) return null;
  return Math.round(weighted / total);
}

/** Overall, cash-only (no stocks & shares ISA), and per account type. */
export function blendedAer(rows: readonly RateGapAccount[]): BlendedAer {
  // Pensions and liabilities are not savings; a loan's APR is not an AER.
  const live = rows.filter((row) => row.status !== 'closed' && countsAsSavings({ type: row.type, isaType: row.isaType as never }));
  const byType: Partial<Record<AccountType, number>> = {};
  for (const type of new Set(live.map((row) => row.type))) {
    const value = weightedAerBps(live.filter((row) => row.type === type));
    if (value != null) byType[type] = value;
  }
  return {
    overall: weightedAerBps(live),
    cash: weightedAerBps(live.filter((row) => !isInvested(row))),
    byType,
  };
}

/** AER minus base rate. Negative when the account pays less than Bank Rate. */
export function spreadOverBaseBps(aerBps: number | null, baseBps: number | null): number | null {
  if (aerBps == null || baseBps == null) return null;
  return aerBps - baseBps;
}

/**
 * The benchmark an account is compared against, or null when its money is
 * not free to move. Regular savers cap deposits, fixed terms (and fixed-rate
 * cash ISAs) are locked until maturity, and investments have no cash benchmark.
 * A matured fixed term is compared with the best 1-year fix.
 */
export function benchmarkKindFor(account: RateGapAccount, today: string): BenchmarkKind | null {
  if (account.status === 'closed') return null;
  switch (account.type) {
    case 'easy_access':
    case 'current_account':
      return 'benchmark_easy_access';
    case 'notice':
      return 'benchmark_notice';
    case 'cash_isa':
      return lockedUntil(account, today) ? null : 'benchmark_cash_isa';
    case 'fixed_term':
      return lockedUntil(account, today) ? null : 'benchmark_fixed_1y';
    default:
      return null;
  }
}

export type IdleCashMove = {
  id: string;
  name: string;
  providerName: string;
  type: AccountType;
  benchmarkKind: BenchmarkKind;
  balancePence: number;
  aerBps: number;
  benchmarkBps: number;
  noticeDays: number | null;
  annualCostPence: number;
};

export type IdleCashSummary = {
  annualCostPence: number;
  moves: IdleCashMove[];
};

/**
 * Cost of idle cash: for each movable account below its benchmark,
 * balance × (benchmark − AER) for one year, in pence, rounded per account.
 * Moves are sorted by annual pounds lost, largest first.
 */
export function idleCashCost(
  accounts: readonly RateGapAccount[],
  benchmarks: Partial<Record<BenchmarkKind, number>>,
  today: string,
): IdleCashSummary {
  const moves: IdleCashMove[] = [];
  for (const account of accounts) {
    const kind = benchmarkKindFor(account, today);
    if (kind == null) continue;
    const benchmarkBps = benchmarks[kind];
    if (benchmarkBps == null || account.aerBps == null) continue;
    if (account.balancePence == null || account.balancePence <= 0) continue;
    const gap = benchmarkBps - account.aerBps;
    if (gap <= 0) continue;
    const annualCostPence = Math.round((account.balancePence * gap) / 10_000);
    if (annualCostPence <= 0) continue;
    moves.push({
      id: account.id,
      name: account.name,
      providerName: account.providerName,
      type: account.type,
      benchmarkKind: kind,
      balancePence: account.balancePence,
      aerBps: account.aerBps,
      benchmarkBps,
      noticeDays: account.type === 'notice' ? account.noticeDays : null,
      annualCostPence,
    });
  }
  moves.sort(
    (left, right) => right.annualCostPence - left.annualCostPence || left.name.localeCompare(right.name),
  );
  return {
    annualCostPence: moves.reduce((sum, move) => sum + move.annualCostPence, 0),
    moves,
  };
}

/** Latest benchmark per kind, keyed for `idleCashCost`. */
export function currentBenchmarks(
  rows: readonly { kind: string; rateBps: number; effectiveFrom: string }[],
  today: string,
): Partial<Record<BenchmarkKind, number>> {
  const result: Partial<Record<BenchmarkKind, number>> = {};
  for (const kind of BENCHMARK_KINDS) {
    const row = latestReferenceRate(rows, kind, today);
    if (row) result[kind] = row.rateBps;
  }
  return result;
}

/** "checked today", "checked 1 day ago", "checked 47 days ago". */
export function checkedAgoLabel(checkedOn: string, today: string): string {
  const days = Math.max(0, calendarDaysBetween(checkedOn, today));
  if (days === 0) return 'checked today';
  if (days === 1) return 'checked 1 day ago';
  return `checked ${days} days ago`;
}

export function isBenchmarkStale(checkedOn: string, today: string): boolean {
  return calendarDaysBetween(checkedOn, today) >= BENCHMARK_STALE_DAYS;
}

/** Signed percentage points, e.g. "+1.25 pts" or "−0.50 pts". */
export function formatSpreadBps(bps: number): string {
  const abs = Math.abs(bps);
  const text = `${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  if (bps > 0) return `+${text} pts`;
  if (bps < 0) return `−${text} pts`;
  return `${text} pts`;
}

/**
 * Parse the Bank of England database CSV for one series
 * (`DATE,IUDBEDR` header, rows like `06 Feb 2025,4.5`).
 * Returns the latest rate and the first date of its unbroken run, which is
 * when it took effect (or the start of the download if it never changed).
 */
export function parseBoeBaseRateCsv(csv: string): { rateBps: number; effectiveFrom: string } | null {
  const points: { date: string; rateBps: number }[] = [];
  for (const line of csv.split(/\r?\n/)) {
    const [dateText, valueText] = line.split(',').map((cell) => cell.trim());
    if (!dateText || !valueText) continue;
    const date = parseBoeDate(dateText);
    const rateBps = parsePercentToBps(valueText);
    if (date == null || rateBps == null) continue;
    points.push({ date, rateBps });
  }
  if (points.length === 0) return null;
  points.sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0));
  const latest = points[points.length - 1]!;
  let effectiveFrom = latest.date;
  for (let index = points.length - 1; index >= 0; index -= 1) {
    const point = points[index]!;
    if (point.rateBps !== latest.rateBps) break;
    effectiveFrom = point.date;
  }
  return { rateBps: latest.rateBps, effectiveFrom };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseBoeDate(text: string): string | null {
  const match = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/.exec(text);
  if (!match) return null;
  const month = MONTHS.indexOf(match[2]!.slice(0, 1).toUpperCase() + match[2]!.slice(1).toLowerCase());
  if (month < 0) return null;
  const iso = `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[1]!.padStart(2, '0')}`;
  return calendarDateSchema.safeParse(iso).success ? iso : null;
}

function isInvested(row: RateGapAccount): boolean {
  return row.type === 'stocks_shares_isa' || row.isaType === 'stocks_shares';
}

function lockedUntil(account: RateGapAccount, today: string): boolean {
  if (account.status === 'matured') return false;
  return account.maturesOn != null && account.maturesOn > today;
}
