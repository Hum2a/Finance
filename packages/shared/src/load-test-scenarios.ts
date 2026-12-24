/**
 * Load-test scenario definitions and SLA evaluators for large ledgers,
 * backup restores, and the 10k-row bills review limit (PRJ-2144).
 */

export interface LoadTestScenario {
  readonly id: 'ledger_10k' | 'bills_review_10k' | 'backup_restore_large';
  readonly description: string;
  readonly rowCount: number;
  readonly p95BudgetMs: number;
  readonly maxErrorRateBps: number; // 100 = 1%
}

export const FINANCE_LOAD_TEST_SCENARIOS: readonly LoadTestScenario[] = [
  {
    id: 'ledger_10k',
    description: 'Paginated ledger & spending summary over 10,000 transactions',
    rowCount: 10_000,
    p95BudgetMs: 800,
    maxErrorRateBps: 0,
  },
  {
    id: 'bills_review_10k',
    description: 'Bills auto-match review endpoint capped at 10,000 rows',
    rowCount: 10_000,
    p95BudgetMs: 1_200,
    maxErrorRateBps: 0,
  },
  {
    id: 'backup_restore_large',
    description: 'Backup preview diff & transactional restore with 10,000+ rows',
    rowCount: 10_000,
    p95BudgetMs: 5_000,
    maxErrorRateBps: 0,
  },
];

export function evaluateLoadTestResult(
  scenario: LoadTestScenario,
  observed: { readonly p95Ms: number; readonly errorRateBps: number },
): { readonly passed: boolean; readonly issues: string[] } {
  const issues: string[] = [];
  if (observed.p95Ms > scenario.p95BudgetMs) {
    issues.push(`p95 ${observed.p95Ms}ms exceeds budget ${scenario.p95BudgetMs}ms`);
  }
  if (observed.errorRateBps > scenario.maxErrorRateBps) {
    issues.push(`errorRate ${observed.errorRateBps}bps exceeds budget ${scenario.maxErrorRateBps}bps`);
  }
  return { passed: issues.length === 0, issues };
}
