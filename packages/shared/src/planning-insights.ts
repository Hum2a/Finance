/**
 * Pure integer-pence planning, attribution, sinking-fund, tax set-aside and
 * scenario-comparison helpers. All projections label estimates & assumptions.
 */

/** PRJ-2104: Waterfall goal funding allocation so shared accounts are never double-counted. */
export function allocateGoalFunding(input: {
  availablePence: number;
  goals: { id: string; name: string; targetPence: number; priority: number }[];
}): {
  allocations: { id: string; name: string; targetPence: number; allocatedPence: number; remainingToTargetPence: number }[];
  unallocatedPence: number;
} {
  let pool = Math.max(0, input.availablePence);
  const sorted = [...input.goals].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const allocations = sorted.map((g) => {
    const target = Math.max(0, g.targetPence);
    const allocatedPence = Math.min(pool, target);
    pool -= allocatedPence;
    return {
      id: g.id,
      name: g.name,
      targetPence: target,
      allocatedPence,
      remainingToTargetPence: target - allocatedPence,
    };
  });
  return { allocations, unallocatedPence: pool };
}

/** PRJ-2114: Budget envelope rollover (positive surplus carries forward; overspend reduces next month). */
export function budgetRollover(input: {
  monthlyBudgetPence: number;
  priorCarryoverPence: number;
  actualSpentPence: number;
  allowNegativeCarryover?: boolean;
}): {
  effectiveBudgetPence: number;
  remainingPence: number;
  nextCarryoverPence: number;
} {
  const effectiveBudgetPence = input.monthlyBudgetPence + input.priorCarryoverPence;
  const remainingPence = effectiveBudgetPence - Math.max(0, input.actualSpentPence);
  const nextCarryoverPence = input.allowNegativeCarryover ? remainingPence : Math.max(0, remainingPence);
  return { effectiveBudgetPence, remainingPence, nextCarryoverPence };
}

/** PRJ-2114: Annual irregular-expense sinking fund monthly set-aside (rounded up to cover target). */
export function sinkingFundSchedule(input: {
  targetPence: number;
  alreadySavedPence: number;
  monthsRemaining: number;
}): {
  shortfallPence: number;
  monthlyContributionPence: number | null;
} {
  const shortfallPence = Math.max(0, input.targetPence - Math.max(0, input.alreadySavedPence));
  if (input.monthsRemaining <= 0) {
    return { shortfallPence, monthlyContributionPence: shortfallPence === 0 ? 0 : null };
  }
  const monthlyContributionPence = Math.ceil(shortfallPence / input.monthsRemaining);
  return { shortfallPence, monthlyContributionPence };
}

/** PRJ-2115: Net-worth change attribution separating flows from returns and costs. */
export function netWorthAttribution(input: {
  openingPence: number;
  closingPence: number;
  depositsPence: number;
  withdrawalsPence: number;
  interestPence: number;
  feesPence: number;
  taxPence: number;
}): {
  totalChangePence: number;
  explainedChangePence: number;
  marketOrUnexplainedPence: number;
  components: {
    netDepositsPence: number;
    interestPence: number;
    feesPence: number;
    taxPence: number;
    marketOrUnexplainedPence: number;
  };
} {
  const totalChangePence = input.closingPence - input.openingPence;
  const netDepositsPence = input.depositsPence - input.withdrawalsPence;
  const explainedChangePence = netDepositsPence + input.interestPence - input.feesPence - input.taxPence;
  const marketOrUnexplainedPence = totalChangePence - explainedChangePence;
  return {
    totalChangePence,
    explainedChangePence,
    marketOrUnexplainedPence,
    components: {
      netDepositsPence,
      interestPence: input.interestPence,
      feesPence: -Math.abs(input.feesPence),
      taxPence: -Math.abs(input.taxPence),
      marketOrUnexplainedPence,
    },
  };
}

/** PRJ-2118: Calculate tax-pot set-aside for a paid invoice in integer pence (BigInt half-up). */
export function invoiceTaxSetAside(input: {
  invoiceAmountPence: number;
  taxRateBps: number;
}): {
  invoiceAmountPence: number;
  taxRateBps: number;
  setAsidePence: number;
  netAfterSetAsidePence: number;
} {
  const amount = Math.max(0, input.invoiceAmountPence);
  const bps = Math.min(Math.max(0, input.taxRateBps), 10_000);
  const setAsidePence = Number((BigInt(amount) * BigInt(bps) + 5_000n) / 10_000n);
  return {
    invoiceAmountPence: amount,
    taxRateBps: bps,
    setAsidePence,
    netAfterSetAsidePence: amount - setAsidePence,
  };
}

/** PRJ-2102: Compare one-off/rate/income scenarios over a month horizon in integer pence. */
export function compareScenario(input: {
  baselineMonthlyNetPence: number;
  baselineCashPence: number;
  months: number;
  monthlyIncomeDeltaPence?: number;
  monthlyExpenseDeltaPence?: number;
  oneOffPurchasePence?: number;
  cardAprBps?: number;
  savingsAerBps?: number;
  extraPaymentPence?: number;
}): {
  baselineClosingCashPence: number;
  scenarioClosingCashPence: number;
  deltaCashPence: number;
  overpayVsSaveAdvantageBps: number | null;
  recommendation: 'overpay_card' | 'save' | 'neutral' | null;
  estimated: true;
  assumptions: string[];
} {
  const months = Math.max(0, input.months);
  const baselineClosingCashPence = input.baselineCashPence + input.baselineMonthlyNetPence * months;
  const scenarioMonthlyNet =
    input.baselineMonthlyNetPence + (input.monthlyIncomeDeltaPence ?? 0) - (input.monthlyExpenseDeltaPence ?? 0);
  const scenarioClosingCashPence =
    input.baselineCashPence + scenarioMonthlyNet * months - (input.oneOffPurchasePence ?? 0) - (input.extraPaymentPence ?? 0);
  const overpayVsSaveAdvantageBps =
    input.cardAprBps !== undefined && input.savingsAerBps !== undefined
      ? input.cardAprBps - input.savingsAerBps
      : null;
  const recommendation =
    overpayVsSaveAdvantageBps === null
      ? null
      : overpayVsSaveAdvantageBps > 0
        ? 'overpay_card'
        : overpayVsSaveAdvantageBps < 0
          ? 'save'
          : 'neutral';
  return {
    baselineClosingCashPence,
    scenarioClosingCashPence,
    deltaCashPence: scenarioClosingCashPence - baselineClosingCashPence,
    overpayVsSaveAdvantageBps,
    recommendation,
    estimated: true,
    assumptions: [
      'Uses constant monthly cashflow deltas in integer pence without compounding.',
      'Overpay-vs-save compares headline APR vs AER without personal tax relief.',
    ],
  };
}
