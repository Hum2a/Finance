import { addCalendarMonths } from './calendar';
import { latestReferenceRate } from './rate-gap';

/** ONS series for the CPI annual rate (all items), dataset MM23. */
export const ONS_CPI_SERIES = { series: 'D7G7', dataset: 'MM23' } as const;

/**
 * Real rate by the Fisher equation: ((1 + AER) / (1 + CPI)) − 1, in basis
 * points, rounded. Null when either rate is unknown.
 */
export function realRateBps(aerBps: number | null, cpiBps: number | null): number | null {
  if (aerBps == null || cpiBps == null) return null;
  const real = (1 + aerBps / 10_000) / (1 + cpiBps / 10_000) - 1;
  return Math.round(real * 10_000);
}

/** "CPI 3.1% (August 2026)". CPI is published to one decimal place. */
export function cpiLabel(row: { rateBps: number; effectiveFrom: string }): string {
  const month = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${row.effectiveFrom.slice(0, 7)}-01T12:00:00Z`),
  );
  return `CPI ${formatSignedPercent(row.rateBps)} (${month})`;
}

/** A signed rate to two decimals, e.g. "+1.94%" or "−2.04%". */
export function formatSignedRate(bps: number): string {
  const abs = Math.abs(bps);
  const text = `${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}%`;
  return bps > 0 ? `+${text}` : bps < 0 ? `−${text}` : text;
}

/** Signed percentage with trailing zeros trimmed, e.g. 3.1%, -0.1%, 2%. */
export function formatSignedPercent(bps: number): string {
  const sign = bps < 0 ? '-' : '';
  const abs = Math.abs(bps);
  const fraction = String(abs % 100).padStart(2, '0').replace(/0+$/, '');
  return `${sign}${Math.trunc(abs / 100)}${fraction ? `.${fraction}` : ''}%`;
}

/** The latest CPI figure whose month has started on or before `today`. */
export function latestCpi<T extends { kind: string; rateBps: number; effectiveFrom: string }>(rows: readonly T[], today: string) {
  return latestReferenceRate(rows, 'cpi_annual', today);
}

/**
 * Parse the ONS time-series JSON (`months: [{ date: '2026 AUG', value: '3.1' }]`)
 * into one row per month, `effectiveFrom` being the first day of that month.
 */
export function parseOnsCpiJson(body: unknown): { rateBps: number; effectiveFrom: string }[] {
  if (!body || typeof body !== 'object' || !('months' in body) || !Array.isArray(body.months)) return [];
  const rows: { rateBps: number; effectiveFrom: string }[] = [];
  for (const item of body.months as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const { date, value } = item as { date?: unknown; value?: unknown };
    if (typeof date !== 'string' || typeof value !== 'string') continue;
    const match = /^(\d{4}) ([A-Z]{3})$/.exec(date.trim().toUpperCase());
    const month = match ? MONTHS.indexOf(match[2]!) : -1;
    const rateBps = parseSignedPercent(value);
    if (!match || month < 0 || rateBps == null) continue;
    rows.push({ effectiveFrom: `${match[1]}-${String(month + 1).padStart(2, '0')}-01`, rateBps });
  }
  return rows.sort((left, right) => left.effectiveFrom.localeCompare(right.effectiveFrom));
}

/** "3.1" → 310, "-0.1" → -10. Up to two decimal places; no floats. */
export function parseSignedPercent(input: string): number | null {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?%?$/.exec(input.trim());
  if (!match) return null;
  const bps = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0') || '0');
  return match[1] === '-' ? -bps : bps;
}

/**
 * Inflation factor across [from, to): each month grows prices by
 * (1 + annual CPI)^(1/12), using that month's figure or the latest earlier one.
 * Null when a month has no figure at or before it.
 */
export function inflationFactor(
  rows: readonly { kind: string; rateBps: number; effectiveFrom: string }[],
  from: string,
  to: string,
): number | null {
  let factor = 1;
  for (let cursor = `${from.slice(0, 7)}-01`; cursor < to; cursor = addCalendarMonths(cursor, 1)) {
    const cpi = latestCpi(rows, cursor);
    if (!cpi) return null;
    factor *= (1 + cpi.rateBps / 10_000) ** (1 / 12);
  }
  return factor;
}

/**
 * Real growth of savings over a range, in start-of-range pounds: the end
 * balance deflated by inflation over the range, minus the start balance and
 * net deposits (deflated to the middle of the range, as if spread evenly).
 * Deposits therefore never count as returns. Rounded to whole pence.
 */
export function realGrowthPence(input: {
  startPence: number;
  endPence: number;
  netDepositsPence: number;
  inflationFactor: number | null;
}): { nominalPence: number; realPence: number | null } {
  const nominalPence = input.endPence - input.startPence - input.netDepositsPence;
  if (input.inflationFactor == null || input.inflationFactor <= 0) return { nominalPence, realPence: null };
  const realPence = Math.round(
    input.endPence / input.inflationFactor - input.startPence - input.netDepositsPence / Math.sqrt(input.inflationFactor),
  );
  return { nominalPence, realPence };
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
