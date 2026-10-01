import { eachCalendarDate } from './calendar';

export type BalanceObservation = {
  accountId: string;
  recordedOn: string;
  balancePence: number;
};

export type CarriedBalance = {
  date: string;
  balancePence: number | null;
};

export type CarryForwardResult = {
  /** One series when `accountId` was requested, otherwise null. */
  account: CarriedBalance[] | null;
  /** Sum of each total account's last known balance on that date. */
  total: CarriedBalance[];
};

/**
 * For each date in the range, use the latest snapshot on or before that date.
 * A snapshot from before `from` is the opening balance. Dates with no prior
 * snapshot stay null and are left out of the total rather than counted as zero.
 */
export function carryForwardBalances(input: {
  from: string;
  to: string;
  snapshots: readonly BalanceObservation[];
  totalAccountIds: readonly string[];
  accountId?: string;
}): CarryForwardResult {
  const grouped = groupByAccount(input.snapshots);
  const dates = eachCalendarDate(input.from, input.to);
  const totalCursors = input.totalAccountIds.map((accountId) => ({
    sorted: grouped.get(accountId) ?? [],
    index: -1,
  }));
  const focus = input.accountId
    ? { sorted: grouped.get(input.accountId) ?? [], index: -1 }
    : null;

  const account: CarriedBalance[] | null = focus ? [] : null;
  const total: CarriedBalance[] = [];

  for (const date of dates) {
    let sum = 0;
    let any = false;
    for (const cursor of totalCursors) {
      const balance = advance(cursor, date);
      if (balance != null) {
        sum += balance;
        any = true;
      }
    }
    total.push({ date, balancePence: any ? sum : null });
    if (focus && account) {
      account.push({ date, balancePence: advance(focus, date) });
    }
  }

  return { account, total };
}

function groupByAccount(snapshots: readonly BalanceObservation[]): Map<string, BalanceObservation[]> {
  const grouped = new Map<string, BalanceObservation[]>();
  for (const row of snapshots) {
    const list = grouped.get(row.accountId);
    if (list) list.push(row);
    else grouped.set(row.accountId, [row]);
  }
  for (const list of grouped.values()) {
    list.sort((left, right) => (left.recordedOn < right.recordedOn ? -1 : left.recordedOn > right.recordedOn ? 1 : 0));
  }
  return grouped;
}

function advance(cursor: { sorted: BalanceObservation[]; index: number }, day: string): number | null {
  while (cursor.index + 1 < cursor.sorted.length) {
    const next = cursor.sorted[cursor.index + 1];
    if (!next || next.recordedOn > day) break;
    cursor.index += 1;
  }
  const current = cursor.index >= 0 ? cursor.sorted[cursor.index] : undefined;
  if (!current || current.recordedOn > day) return null;
  return current.balancePence;
}
