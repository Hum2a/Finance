/**
 * Reference-rate and CPI freshness checks with stale-benchmark warnings (PRJ-2109).
 */
import { calendarDaysBetween } from './calendar';

export interface BenchmarkSeriesEntry {
  readonly code: 'boe_bank_rate' | 'uk_cpi' | 'uk_cpih' | 'sonia';
  readonly rateBps: number;
  readonly effectiveDate: string; // YYYY-MM-DD
  readonly fetchedDate: string; // YYYY-MM-DD
  readonly source: string;
}

export interface BenchmarkFreshnessWarning {
  readonly code: BenchmarkSeriesEntry['code'];
  readonly daysOld: number;
  readonly maxAgeDays: number;
  readonly severity: 'warn' | 'critical';
  readonly message: string;
}

const DEFAULT_MAX_AGE_DAYS: Record<BenchmarkSeriesEntry['code'], number> = {
  boe_bank_rate: 45,
  uk_cpi: 45,
  uk_cpih: 45,
  sonia: 7,
};

export function checkBenchmarkFreshness(
  entries: readonly BenchmarkSeriesEntry[],
  todayLondon: string,
  overrides: Partial<Record<BenchmarkSeriesEntry['code'], number>> = {},
): BenchmarkFreshnessWarning[] {
  const latestByCode = new Map<BenchmarkSeriesEntry['code'], BenchmarkSeriesEntry>();
  for (const e of entries) {
    const prev = latestByCode.get(e.code);
    if (!prev || e.fetchedDate > prev.fetchedDate) latestByCode.set(e.code, e);
  }

  const warnings: BenchmarkFreshnessWarning[] = [];
  for (const [code, entry] of latestByCode.entries()) {
    const maxAge = overrides[code] ?? DEFAULT_MAX_AGE_DAYS[code];
    const age = calendarDaysBetween(entry.fetchedDate, todayLondon);
    if (age > maxAge) {
      warnings.push({
        code,
        daysOld: age,
        maxAgeDays: maxAge,
        severity: age > maxAge * 2 ? 'critical' : 'warn',
        message: `${code} benchmark last refreshed ${age} days ago (limit ${maxAge} days)`,
      });
    }
  }
  return warnings;
}
