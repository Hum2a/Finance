/**
 * Pure, integer-pence, Europe/London date-safe audit and hardening helpers for:
 * - PRJ-2071: Emma sync hardening (external IDs, stale sources, duplicates, uncategorised)
 * - PRJ-2072: Regular-saver deposit tracking (missed deposits, planned, maturity actions)
 * - PRJ-2073: Category rule suggestions & transfer-excluded totals
 * - PRJ-2074: ISA/interest/PSA/FSCS coverage audit
 */
import { calendarDaysBetween } from './calendar';

/** PRJ-2071: Summarise Emma sync data quality and stale sources. */
export function emmaSyncHealthReport(input: {
  todayOn: string;
  staleAfterDays?: number;
  rows: readonly {
    id: string;
    source: string;
    externalRef: string | null;
    categoryId: string | null;
    postedOn: string;
    amountPence: number;
    description: string;
  }[];
  sourceLastImportedOn: Record<string, string | null>;
}) {
  const staleAfterDays = input.staleAfterDays ?? 14;
  let missingExternalRefCount = 0;
  let uncategorisedCount = 0;
  const dupeKeys = new Map<string, number>();

  for (const row of input.rows) {
    if (!row.externalRef?.trim()) missingExternalRefCount += 1;
    if (!row.categoryId) uncategorisedCount += 1;
    const key = `${row.source}|${row.postedOn}|${row.amountPence}|${row.description.trim().toLowerCase()}`;
    dupeKeys.set(key, (dupeKeys.get(key) ?? 0) + 1);
  }

  let duplicateGroupCount = 0;
  let duplicateRowCount = 0;
  for (const count of dupeKeys.values()) {
    if (count > 1) {
      duplicateGroupCount += 1;
      duplicateRowCount += count - 1;
    }
  }

  const staleSources = Object.entries(input.sourceLastImportedOn)
    .map(([source, lastImportedOn]) => {
      const daysSince = lastImportedOn ? calendarDaysBetween(lastImportedOn, input.todayOn) : null;
      return { source, lastImportedOn, daysSince, stale: daysSince === null || daysSince > staleAfterDays };
    })
    .filter((s) => s.stale)
    .sort((a, b) => (b.daysSince ?? Number.POSITIVE_INFINITY) - (a.daysSince ?? Number.POSITIVE_INFINITY));

  return {
    totalRows: input.rows.length,
    missingExternalRefCount,
    uncategorisedCount,
    duplicateGroupCount,
    duplicateRowCount,
    staleSources,
  };
}

/** PRJ-2072: Track regular-saver missed deposits, planned contributions, and maturity actions. */
export function regularSaverPlanReport(input: {
  todayOn: string;
  savers: readonly {
    id: string;
    name: string;
    maturesOn: string | null;
    monthlyCapPence: number;
    postedByMonth: Record<string, number>;
    plannedByMonth: Record<string, number>;
    expectedMonths: readonly string[];
    isTaxPot?: boolean;
  }[];
}) {
  return input.savers.map((saver) => {
    const missedMonths: string[] = [];
    const plannedMonths: string[] = [];
    let postedTotalPence = 0;
    let plannedTotalPence = 0;

    for (const month of saver.expectedMonths) {
      const posted = saver.postedByMonth[month] ?? 0;
      const planned = saver.plannedByMonth[month] ?? 0;
      postedTotalPence += posted;
      plannedTotalPence += planned;
      if (posted === 0 && planned === 0) missedMonths.push(month);
      else if (posted === 0 && planned > 0) plannedMonths.push(month);
    }

    const daysToMaturity = saver.maturesOn ? calendarDaysBetween(input.todayOn, saver.maturesOn) : null;
    const maturityActionNeeded = daysToMaturity !== null && daysToMaturity <= 60;

    return {
      id: saver.id,
      name: saver.name,
      isTaxPot: Boolean(saver.isTaxPot),
      postedTotalPence,
      plannedTotalPence,
      missedMonths,
      plannedMonths,
      maturesOn: saver.maturesOn,
      daysToMaturity,
      maturityActionNeeded,
    };
  });
}

/** PRJ-2073: Suggest category rules from top uncategorised merchants and compute transfer-excluded totals. */
export function suggestTopMerchantRules(input: {
  transactions: readonly {
    merchant: string;
    categoryId: string | null;
    categoryKind?: 'spending' | 'income' | 'transfer' | null;
    amountPence: number;
  }[];
  maxSuggestions?: number;
}) {
  const maxSuggestions = input.maxSuggestions ?? 10;
  const uncategorisedCounts = new Map<string, { count: number; absTotalPence: number }>();
  let spendingOutPence = 0;
  let incomeInPence = 0;
  let transferAbsPence = 0;

  for (const tx of input.transactions) {
    if (tx.categoryKind === 'transfer') {
      transferAbsPence += Math.abs(tx.amountPence);
    } else if (tx.amountPence < 0) {
      spendingOutPence += Math.abs(tx.amountPence);
    } else {
      incomeInPence += tx.amountPence;
    }

    if (!tx.categoryId && tx.merchant.trim()) {
      const normalized = tx.merchant.trim().toLowerCase();
      const prev = uncategorisedCounts.get(normalized) ?? { count: 0, absTotalPence: 0 };
      uncategorisedCounts.set(normalized, {
        count: prev.count + 1,
        absTotalPence: prev.absTotalPence + Math.abs(tx.amountPence),
      });
    }
  }

  const suggestions = [...uncategorisedCounts.entries()]
    .map(([merchant, stats]) => ({ merchant, ...stats }))
    .sort((a, b) => b.count - a.count || b.absTotalPence - a.absTotalPence)
    .slice(0, maxSuggestions);

  return {
    suggestions,
    totalsExcludingTransfers: {
      spendingOutPence,
      incomeInPence,
      netCashflowPence: incomeInPence - spendingOutPence,
      excludedTransferAbsPence: transferAbsPence,
    },
  };
}

/** PRJ-2074: Audit ISA funding gaps, actual vs accrued interest, PSA coverage, and ungrouped FSCS licences. */
export function savingsCoverageAudit(input: {
  isaUsedPence: number;
  isaLimitPence: number;
  fundedIsaAccountCount: number;
  postedInterestPence: number;
  accruedEstimatePence: number;
  psaAllowancePence: number;
  providers: readonly { id: string; name: string; licenceGroup: string | null }[];
}) {
  const isaMismatchWarning = input.fundedIsaAccountCount > 0 && input.isaUsedPence === 0;
  const interestVariancePence = input.accruedEstimatePence - input.postedInterestPence;
  const psaCoverageBps = input.psaAllowancePence > 0
    ? Number((BigInt(Math.max(0, input.postedInterestPence)) * 10_000n + BigInt(input.psaAllowancePence) / 2n) / BigInt(input.psaAllowancePence))
    : null;
  const ungroupedProviders = input.providers.filter((p) => !p.licenceGroup?.trim()).map((p) => p.name);

  return {
    isaUsedPence: input.isaUsedPence,
    isaRemainingPence: Math.max(0, input.isaLimitPence - input.isaUsedPence),
    isaMismatchWarning,
    postedInterestPence: input.postedInterestPence,
    accruedEstimatePence: input.accruedEstimatePence,
    accruedEstimated: true as const,
    interestVariancePence,
    psaCoverageBps,
    ungroupedProviderCount: ungroupedProviders.length,
    ungroupedProviders,
  };
}
