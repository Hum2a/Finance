/**
 * Monthly/annual report pack builder with period comparisons in integer pence (PRJ-2133).
 */

export interface ReportPeriodTotals {
  readonly label: string;
  readonly fromDate: string; // YYYY-MM-DD
  readonly toDate: string; // YYYY-MM-DD
  readonly incomePence: number;
  readonly spendingPence: number;
  readonly interestEarnedPence: number;
  readonly endingNetWorthPence: number;
}

export interface PeriodComparisonDelta {
  readonly incomeDeltaPence: number;
  readonly spendingDeltaPence: number;
  readonly interestDeltaPence: number;
  readonly netWorthDeltaPence: number;
  readonly savingsRateBps: number;
  readonly previousSavingsRateBps: number;
}

function savingsRateBps(incomePence: number, spendingPence: number): number {
  if (incomePence <= 0) return 0;
  return Math.round(((incomePence - spendingPence) / incomePence) * 10_000);
}

export function compareReportPeriods(
  current: ReportPeriodTotals,
  previous: ReportPeriodTotals,
): {
  readonly current: ReportPeriodTotals;
  readonly previous: ReportPeriodTotals;
  readonly delta: PeriodComparisonDelta;
} {
  return {
    current,
    previous,
    delta: {
      incomeDeltaPence: current.incomePence - previous.incomePence,
      spendingDeltaPence: current.spendingPence - previous.spendingPence,
      interestDeltaPence: current.interestEarnedPence - previous.interestEarnedPence,
      netWorthDeltaPence: current.endingNetWorthPence - previous.endingNetWorthPence,
      savingsRateBps: savingsRateBps(current.incomePence, current.spendingPence),
      previousSavingsRateBps: savingsRateBps(previous.incomePence, previous.spendingPence),
    },
  };
}
