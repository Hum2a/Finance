import type { Backup } from '@finance/shared';

export type CollectionDiff = {
  before: number;
  after: number;
  added: number;
  removed: number;
  changed: number;
  delta: number;
};

export type BackupDiff = {
  collections: Record<string, CollectionDiff>;
  totalBefore: number;
  totalAfter: number;
  totalAdded: number;
  totalRemoved: number;
  totalChanged: number;
  destructive: boolean;
};

type IdRecord = { id: string } & Record<string, unknown>;

const COLLECTIONS = [
  'providers',
  'accounts',
  'balanceSnapshots',
  'rateHistory',
  'contributions',
  'creditCards',
  'creditEntries',
  'creditStatements',
  'creditBalanceSnapshots',
  'referenceRates',
  'goals',
  'categories',
  'categoryRules',
  'budgets',
  'imports',
  'importPresets',
  'transactions',
  'bills',
  'billRevisions',
  'billOccurrences',
  'billAllocations',
  'clients',
  'invoices',
  'businessExpenses',
  'taxPayments',
  'payrollSources',
  'payrollPayments',
] as const;

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

function diffList(beforeRaw: unknown, afterRaw: unknown): CollectionDiff {
  const before = Array.isArray(beforeRaw) ? (beforeRaw as IdRecord[]) : [];
  const after = Array.isArray(afterRaw) ? (afterRaw as IdRecord[]) : [];
  const beforeMap = new Map(before.map((item) => [String(item.id), canonical(item)]));
  const afterMap = new Map(after.map((item) => [String(item.id), canonical(item)]));

  let added = 0;
  let removed = 0;
  let changed = 0;
  for (const [id, json] of afterMap) {
    const prev = beforeMap.get(id);
    if (prev === undefined) added += 1;
    else if (prev !== json) changed += 1;
  }
  for (const id of beforeMap.keys()) {
    if (!afterMap.has(id)) removed += 1;
  }
  return {
    before: before.length,
    after: after.length,
    added,
    removed,
    changed,
    delta: after.length - before.length,
  };
}

/**
 * Pure diff between the user's current backup snapshot and an incoming backup payload (PRJ-2063).
 * Never mutates state or databases.
 */
export function diffBackups(current: Backup, incoming: Backup): BackupDiff {
  const collections: Record<string, CollectionDiff> = {};
  let totalBefore = 0;
  let totalAfter = 0;
  let totalAdded = 0;
  let totalRemoved = 0;
  let totalChanged = 0;

  for (const name of COLLECTIONS) {
    const diff = diffList(
      (current as Record<string, unknown>)[name],
      (incoming as Record<string, unknown>)[name],
    );
    collections[name] = diff;
    totalBefore += diff.before;
    totalAfter += diff.after;
    totalAdded += diff.added;
    totalRemoved += diff.removed;
    totalChanged += diff.changed;
  }

  return {
    collections,
    totalBefore,
    totalAfter,
    totalAdded,
    totalRemoved,
    totalChanged,
    destructive: totalRemoved > 0 || totalChanged > 0,
  };
}
