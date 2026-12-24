/**
 * Query-cache staleTime policy and bundle-size budget evaluator (PRJ-2137).
 */

export type CacheDomain =
  | 'overview'
  | 'accounts'
  | 'bills'
  | 'credit'
  | 'spending'
  | 'reference'
  | 'reports'
  | 'settings';

export const QUERY_CACHE_STALE_MS: Readonly<Record<CacheDomain, number>> = {
  overview: 30_000,
  accounts: 30_000,
  bills: 30_000,
  credit: 60_000,
  spending: 60_000,
  reports: 300_000,
  settings: 300_000,
  reference: 3_600_000,
};

export interface BundleBudgetItem {
  readonly name: string;
  readonly gzipBytes: number;
  readonly budgetGzipBytes: number;
}

export function evaluateBundleBudget(items: readonly BundleBudgetItem[]): {
  readonly passed: boolean;
  readonly violations: { readonly name: string; readonly overByBytes: number }[];
} {
  const violations: { name: string; overByBytes: number }[] = [];
  for (const item of items) {
    if (item.gzipBytes > item.budgetGzipBytes) {
      violations.push({ name: item.name, overByBytes: item.gzipBytes - item.budgetGzipBytes });
    }
  }
  return { passed: violations.length === 0, violations };
}
