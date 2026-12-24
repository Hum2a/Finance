import { describe, expect, it } from 'vitest';
import {
  clientConcentration,
  creditPayoffComparison,
  creditUtilisationSummary,
  emergencyFundRunway,
  paymentCoverageForecast,
  safeToSpend,
  spendingProjection,
  wholeMoneyCashflowForecast,
} from './cashflow-insights';

describe('cashflow-insights', () => {
  it('computes emergency-fund runway honestly with null on missing essentials', () => {
    expect(
      emergencyFundRunway({
        liquidCashPence: 300_000,
        monthlyEssentialBillsPence: null,
        monthlyEssentialSpendingPence: null,
      })
    ).toMatchObject({ monthlyEssentialPence: null, runwayMonthsWhole: null, runwayMonthsTenths: null, estimated: true });

    const res = emergencyFundRunway({
      liquidCashPence: 450_000,
      monthlyEssentialBillsPence: 100_000,
      monthlyEssentialSpendingPence: 50_000,
    });
    expect(res.monthlyEssentialPence).toBe(150_000);
    expect(res.runwayMonthsWhole).toBe(3);
    expect(res.runwayMonthsTenths).toBe(3);
  });

  it('computes safe-to-spend and flags unknown balances', () => {
    const known = safeToSpend([
      { accountId: 'a1', name: 'Monzo', balancePence: 50_000, committedPence: 35_286, bufferPence: 5_000 },
    ]);
    expect(known.totalSafeToSpendPence).toBe(9_714);
    expect(known.accounts[0]?.shortfallPence).toBe(0);

    const short = safeToSpend([
      { accountId: 'a1', name: 'Monzo', balancePence: 17_600, committedPence: 35_286 },
    ]);
    expect(short.totalSafeToSpendPence).toBe(-17_686);
    expect(short.accounts[0]?.shortfallPence).toBe(17_686);

    const unknown = safeToSpend([
      { accountId: 'a1', name: 'Monzo', balancePence: null, committedPence: 10_000 },
    ]);
    expect(unknown.totalSafeToSpendPence).toBeNull();
    expect(unknown.hasUnknownBalance).toBe(true);
  });

  it('forecasts payment coverage chronologically before payday', () => {
    const forecast = paymentCoverageForecast({
      windowEndOn: '2026-12-31',
      accounts: [{ accountId: 'monzo', balancePence: 20_000 }],
      bills: [
        { id: 'b1', name: 'Mobile', dueOn: '2026-12-26', amountPence: 12_000, fundingAccountId: 'monzo' },
        { id: 'b2', name: 'Broadband', dueOn: '2026-12-29', amountPence: 15_000, fundingAccountId: 'monzo' },
        { id: 'b3', name: 'Future', dueOn: '2027-01-05', amountPence: 5_000, fundingAccountId: 'monzo' },
        { id: 'b4', name: 'Unmapped', dueOn: '2026-12-28', amountPence: 1_000, fundingAccountId: null },
      ],
    });
    expect(forecast.accounts[0]?.covered).toBe(false);
    expect(forecast.accounts[0]?.shortfallPence).toBe(7_000);
    expect(forecast.accounts[0]?.firstShortfallOn).toBe('2026-12-29');
    expect(forecast.unassignedBills.map((b) => b.id)).toEqual(['b4']);
  });

  it('shows avalanche saving interest over snowball with integer pence math', () => {
    const cmp = creditPayoffComparison({
      monthlyBudgetPence: 30_000,
      cards: [
        { id: 'low-bal', name: 'Low Balance', balancePence: 100_000, aprBps: 0, minimumPaymentPence: 5_000 },
        { id: 'high-apr', name: 'High APR', balancePence: 200_000, aprBps: 2990, minimumPaymentPence: 5_000 },
      ],
    });
    expect(cmp.avalanche.monthsToPayoff).not.toBeNull();
    expect(cmp.snowball.monthsToPayoff).not.toBeNull();
    expect(cmp.interestSavedByAvalanchePence).toBeGreaterThan(0);
    expect(cmp.avalanche.payoffOrder[0]).toBe('high-apr');
    expect(cmp.snowball.payoffOrder[0]).toBe('low-bal');
  });

  it('forecasts whole-money cashflow across 30/90/365 day horizons', () => {
    const res = wholeMoneyCashflowForecast({
      openingCashPence: 100_000,
      monthlyIncomePence: 300_000,
      monthlyBillsPence: 35_286,
      monthlySpendingPence: 80_000,
      monthlyCardPaymentPence: 20_000,
      monthlyTaxSetAsidePence: 44_714,
    });
    expect(res.monthlyNetPence).toBe(120_000);
    expect(res.horizons.find((h) => h.days === 30)).toEqual({ days: 30, netChangePence: 120_000, closingCashPence: 220_000 });
    expect(res.horizons.find((h) => h.days === 90)).toEqual({ days: 90, netChangePence: 360_000, closingCashPence: 460_000 });
  });

  it('calculates credit utilisation bands and pay-down to 30%', () => {
    const res = creditUtilisationSummary([
      { id: 'c1', name: 'Card A', balancePence: 50_000, limitPence: 100_000 },
      { id: 'c2', name: 'Card B', balancePence: 20_000, limitPence: 100_000 },
    ]);
    expect(res.overallUtilisationBps).toBe(3_500);
    expect(res.cards[0]?.band).toBe('moderate');
    expect(res.cards[0]?.payDownTo30Pence).toBe(20_000);
    expect(res.cards[1]?.band).toBe('low');
    expect(res.cards[1]?.payDownTo30Pence).toBe(0);
  });

  it('projects month-end spending and drift from prior month', () => {
    const res = spendingProjection({ spentToDatePence: 50_000, dayOfMonth: 15, daysInMonth: 30, priorMonthSamePointPence: 40_000 });
    expect(res.projectedMonthEndPence).toBe(100_000);
    expect(res.driftFromPriorPence).toBe(10_000);
    expect(res.driftBps).toBe(2_500);
  });

  it('measures freelance client concentration and HHI', () => {
    const conc = clientConcentration([
      { clientId: 'acme', amountPence: 800_000 },
      { clientId: 'beta', amountPence: 200_000 },
    ]);
    expect(conc.topClientId).toBe('acme');
    expect(conc.topClientShareBps).toBe(8_000);
    expect(conc.hhi).toBe(6_800);
    expect(conc.risk).toBe('concentrated');
  });
});
