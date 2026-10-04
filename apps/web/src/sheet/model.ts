import {
  ACCOUNT_CATEGORIES,
  CATEGORY_LABELS,
  accountCategory,
  isBalanceStale,
  type AccountCategory,
  type AccountOverviewRow,
  type AccountType,
} from '@finance/shared';

export type AccountFilter = 'all' | 'isa' | 'regular' | 'stale';

export function filterAccounts<T extends AccountOverviewRow>(
  rows: readonly T[],
  search: string,
  filter: AccountFilter,
  asOf: string
): T[] {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    const text = `${row.account.name} ${row.provider.name} ${
      TYPE_LABELS[row.account.type]
    } ${row.account.notes ?? ''}`.toLowerCase();
    if (!terms.every((term) => text.includes(term))) return false;
    if (filter === 'isa') return row.account.isIsa;
    if (filter === 'regular') return row.account.type === 'regular_saver';
    if (filter === 'stale') return isBalanceStale(row.latestRecordedOn, asOf, row.account.staleAfterDays);
    return true;
  });
}

export const SHEET_COLUMNS = [
  'provider',
  'account',
  'type',
  'aer',
  'last',
  'balance',
  'change',
  'updated',
  'matures',
  'month',
  'spread',
  'real',
] as const;

export type SheetColumn = (typeof SHEET_COLUMNS)[number];

/** Columns shown in the grid. Spread over base rate and real rate are optional and come last. */
export function sheetColumns(optional: { spread: boolean; real: boolean }): readonly SheetColumn[] {
  return SHEET_COLUMNS.filter(
    (column) => (column !== 'spread' || optional.spread) && (column !== 'real' || optional.real),
  );
}

export const TYPE_LABELS: Record<AccountType, string> = {
  regular_saver: 'Regular saver',
  easy_access: 'Easy access',
  notice: 'Notice',
  fixed_term: 'Fixed term',
  cash_isa: 'Cash ISA',
  stocks_shares_isa: 'Stocks & shares ISA',
  lifetime_isa: 'Lifetime ISA',
  current_account: 'Current account',
  other: 'Other',
  pension_workplace: 'Workplace pension',
  pension_sipp: 'SIPP',
  loan: 'Loan',
  student_loan: 'Student loan',
  mortgage: 'Mortgage',
  other_liability: 'Other liability',
};

export type GroupMode = 'provider' | 'type' | 'category';

export type SheetGroup<T> = {
  key: string;
  label: string;
  colour: string | null;
  rows: T[];
};

export function groupSheetRows<T extends AccountOverviewRow>(
  rows: readonly T[],
  mode: GroupMode
): SheetGroup<T>[] {
  const buckets = new Map<string, SheetGroup<T>>();
  for (const row of rows) {
    const key =
      mode === 'provider' ? row.provider.id : mode === 'category' ? accountCategory(row.account) : row.account.type;
    const existing = buckets.get(key);
    if (existing) {
      existing.rows.push(row);
      continue;
    }
    buckets.set(key, {
      key,
      label:
        mode === 'provider'
          ? row.provider.name
          : mode === 'category'
            ? CATEGORY_LABELS[accountCategory(row.account)]
            : TYPE_LABELS[row.account.type],
      colour: mode === 'provider' ? row.provider.colour : null,
      rows: [row],
    });
  }
  const groups = [...buckets.values()];
  for (const group of groups) {
    group.rows.sort(
      (left, right) =>
        left.account.sortOrder - right.account.sortOrder ||
        left.account.name.localeCompare(right.account.name)
    );
  }
  // Categories keep their natural order: cash, investments, pensions, liabilities.
  groups.sort((left, right) =>
    mode === 'category'
      ? ACCOUNT_CATEGORIES.indexOf(left.key as AccountCategory) - ACCOUNT_CATEGORIES.indexOf(right.key as AccountCategory)
      : left.label.localeCompare(right.label)
  );
  return groups;
}

export function visibleAccountIds<T extends AccountOverviewRow>(
  groups: readonly SheetGroup<T>[],
  collapsed: Readonly<Record<string, boolean>>
): string[] {
  return groups.flatMap((group) =>
    collapsed[group.key] ? [] : group.rows.map((row) => row.account.id)
  );
}

export function rowBalance(
  latest: number | null,
  draft: number | undefined
): number | null {
  return draft !== undefined ? draft : latest;
}

export function rowChange(
  latest: number | null,
  storedDelta: number | null,
  draft: number | undefined
): number | null {
  if (draft !== undefined) return draft - (latest ?? 0);
  return storedDelta;
}

export function summariseBalances(
  rows: readonly {
    balancePence: number | null;
    isIsa: boolean;
    isRegularSaver: boolean;
    changePence: number | null;
  }[]
): {
  totalPence: number | null;
  isaPence: number | null;
  regularPence: number | null;
  changePence: number | null;
} {
  let total = 0;
  let isa = 0;
  let regular = 0;
  let change = 0;
  let hasTotal = false;
  let hasIsa = false;
  let hasRegular = false;
  let hasChange = false;
  for (const row of rows) {
    if (row.balancePence != null) {
      total += row.balancePence;
      hasTotal = true;
      if (row.isIsa) {
        isa += row.balancePence;
        hasIsa = true;
      }
      if (row.isRegularSaver) {
        regular += row.balancePence;
        hasRegular = true;
      }
    }
    if (row.changePence != null) {
      change += row.changePence;
      hasChange = true;
    }
  }
  return {
    totalPence: hasTotal ? total : null,
    isaPence: hasIsa ? isa : null,
    regularPence: hasRegular ? regular : null,
    changePence: hasChange ? change : null,
  };
}

export function moveCell(input: {
  row: number;
  col: number;
  rowCount: number;
  colCount: number;
  key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Tab';
  shift: boolean;
}): { row: number; col: number } {
  const { row, col, rowCount, colCount, key, shift } = input;
  if (rowCount <= 0 || colCount <= 0) return { row: 0, col: 0 };
  if (key === 'ArrowUp') return { row: Math.max(0, row - 1), col };
  if (key === 'ArrowDown') return { row: Math.min(rowCount - 1, row + 1), col };
  if (key === 'ArrowLeft') return { row, col: Math.max(0, col - 1) };
  if (key === 'ArrowRight')
    return { row, col: Math.min(colCount - 1, col + 1) };
  let index = row * colCount + col + (shift ? -1 : 1);
  const max = rowCount * colCount;
  if (index < 0) index = max - 1;
  if (index >= max) index = 0;
  return { row: Math.floor(index / colCount), col: index % colCount };
}

export function formatMaturity(
  date: string | null,
  days: number | null
): string {
  if (!date || days == null) return '—';
  if (days > 0) return `${date} · ${days}d`;
  if (days < 0) return `${date} · ${Math.abs(days)}d ago`;
  return date;
}

export function depositLabel(
  status: AccountOverviewRow['regularSaverDeposit']
): string {
  if (status === 'deposited') return 'Deposited';
  if (status === 'missed') return 'Missed';
  if (status === 'not_yet') return 'Not yet';
  return '—';
}
