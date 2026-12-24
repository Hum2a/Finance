import { describe, expect, it } from 'vitest';
import {
  allocateGoalFunding,
  budgetRollover,
  compareScenario,
  invoiceTaxSetAside,
  netWorthAttribution,
  sinkingFundSchedule,
} from './planning-insights';

describe('planning-insights', () => {
  it('allocates goal funding by priority waterfall without double-counting', () => {
    const res = allocateGoalFunding({
      availablePence: 150_000,
      goals: [
        { id: 'g2', name: 'Holiday', targetPence: 100_000, priority: 2 },
        { id: 'g1', name: 'Emergency', targetPence: 100_000, priority: 1 },
      ],
    });
    expect(res.allocations[0]).toMatchObject({ id: 'g1', allocatedPence: 100_000, remainingToTargetPence: 0 });
    expect(res.allocations[1]).toMatchObject({ id: 'g2', allocatedPence: 50_000, remainingToTargetPence: 50_000 });
    expect(res.unallocatedPence).toBe(0);
  });

  it('computes budget rollover and sinking fund monthly amount', () => {
    expect(budgetRollover({ monthlyBudgetPence: 30_000, priorCarryoverPence: 5_000, actualSpentPence: 20_000 })).toEqual({
      effectiveBudgetPence: 35_000,
      remainingPence: 15_000,
      nextCarryoverPence: 15_000,
    });
    expect(budgetRollover({ monthlyBudgetPence: 30_000, priorCarryoverPence: 0, actualSpentPence: 40_000 }).nextCarryoverPence).toBe(0);
    expect(budgetRollover({ monthlyBudgetPence: 30_000, priorCarryoverPence: 0, actualSpentPence: 40_000, allowNegativeCarryover: true }).nextCarryoverPence).toBe(-10_000);

    expect(sinkingFundSchedule({ targetPence: 120_000, alreadySavedPence: 20_000, monthsRemaining: 10 })).toEqual({
      shortfallPence: 100_000,
      monthlyContributionPence: 10_000,
    });
    expect(sinkingFundSchedule({ targetPence: 10_000, alreadySavedPence: 0, monthsRemaining: 0 }).monthlyContributionPence).toBeNull();
  });

  it('attributes net-worth change cleanly between flows and residual valuation', () => {
    const res = netWorthAttribution({
      openingPence: 100_000,
      closingPence: 135_000,
      depositsPence: 25_000,
      withdrawalsPence: 5_000,
      interestPence: 2_000,
      feesPence: 500,
      taxPence: 500,
    });
    expect(res.totalChangePence).toBe(35_000);
    expect(res.explainedChangePence).toBe(21_000);
    expect(res.marketOrUnexplainedPence).toBe(14_000);
  });

  it('computes invoice tax set-aside with BigInt half-up rounding', () => {
    expect(invoiceTaxSetAside({ invoiceAmountPence: 100_000, taxRateBps: 2_500 })).toEqual({
      invoiceAmountPence: 100_000,
      taxRateBps: 2_500,
      setAsidePence: 25_000,
      netAfterSetAsidePence: 75_000,
    });
  });

  it('compares scenarios and overpay-card vs save spread', () => {
    const res = compareScenario({
      baselineCashPence: 200_000,
      baselineMonthlyNetPence: 50_000,
      months: 6,
      oneOffPurchasePence: 100_000,
      cardAprBps: 2_990,
      savingsAerBps: 450,
    });
    expect(res.baselineClosingCashPence).toBe(500_000);
    expect(res.scenarioClosingCashPence).toBe(400_000);
    expect(res.deltaCashPence).toBe(-100_000);
    expect(res.overpayVsSaveAdvantageBps).toBe(2_540);
    expect(res.recommendation).toBe('overpay_card');
  });
});
