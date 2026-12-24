import { describe, expect, it } from 'vitest';
import {
  creditPayoffComparison,
  emergencyFundRunway,
  paymentCoverageForecast,
  safeToSpend,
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
});
