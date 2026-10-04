import { calendarDaysBetween } from './calendar';
import { countsAsSavings } from './net-worth';
import { isBalanceStale } from './overview';
import type { AccountOverviewRow } from './overview-schema';

/** Default for "also include balances older than N days". */
export const QUICK_UPDATE_DEFAULT_DAYS = 7;

/** Changes bigger than this share of the last balance ask "Is this right?". */
export const QUICK_UPDATE_CHECK_BPS = 2_000;

/**
 * Accounts to step through: active and not archived, where the balance is
 * stale for that account or older than `olderThanDays`, or every active
 * account with `includeAll`. Never-updated accounts come first, then the
 * oldest balance, then the sheet's own order.
 */
export function quickUpdateQueue<T extends Pick<AccountOverviewRow, 'account' | 'latestRecordedOn'>>(
  rows: readonly T[],
  today: string,
  options: { olderThanDays?: number; includeAll?: boolean } = {},
): T[] {
  const olderThan = options.olderThanDays ?? QUICK_UPDATE_DEFAULT_DAYS;
  const age = (row: T) => (row.latestRecordedOn == null ? Number.POSITIVE_INFINITY : calendarDaysBetween(row.latestRecordedOn, today));
  return rows
    .filter((row) => row.account.status === 'active' && !row.account.archivedAt)
    .filter(
      (row) =>
        options.includeAll ||
        isBalanceStale(row.latestRecordedOn, today, row.account.staleAfterDays) ||
        age(row) >= olderThan,
    )
    .sort((left, right) => age(right) - age(left) || left.account.sortOrder - right.account.sortOrder || left.account.name.localeCompare(right.account.name));
}

/**
 * Ask before saving when the balance moves by more than 20% of the last one,
 * or when a regular saver goes down (they normally only go up).
 */
export function needsConfirmation(previousPence: number | null, nextPence: number, type: string): boolean {
  if (previousPence == null) return false;
  const change = nextPence - previousPence;
  if (type === 'regular_saver' && change < 0) return true;
  if (previousPence === 0) return nextPence !== 0;
  return Math.abs(change) * 10_000 > Math.abs(previousPence) * QUICK_UPDATE_CHECK_BPS;
}

/** Net savings before and after the session; only savings accounts count. */
export function quickUpdateTotals(
  rows: readonly Pick<AccountOverviewRow, 'account' | 'latestBalancePence'>[],
  updates: Readonly<Record<string, number>>,
): { beforePence: number; afterPence: number; changePence: number; updatedCount: number } {
  let before = 0;
  let after = 0;
  for (const row of rows) {
    if (!countsAsSavings(row.account) || row.account.status !== 'active') continue;
    const previous = row.latestBalancePence ?? 0;
    before += previous;
    after += updates[row.account.id] ?? previous;
  }
  return { beforePence: before, afterPence: after, changePence: after - before, updatedCount: Object.keys(updates).length };
}
