import { describe, expect, it } from 'vitest';
import {
  buildCitedMonthlyReview,
  buildDailyMoneyBrief,
  idleCashMoves,
  importCoverageSummary,
  maturityActionPlan,
  taxWhatIfDelta,
} from './money-os';

describe('money-os', () => {
  it('computes import coverage and duplicate rates in bps', () => {
    const res = importCoverageSummary(
      [
        { id: 'a1', name: 'Monzo', lastImportedOn: '2026-12-20', duplicateCount: 5, rowCount: 100 },
        { id: 'a2', name: 'Chase', lastImportedOn: null, duplicateCount: 0, rowCount: 0 },
      ],
      '2026-12-24'
    );
    expect(res.accounts[0]).toMatchObject({ daysSinceImport: 4, stale: false, duplicateRateBps: 500 });
    expect(res.accounts[1]).toMatchObject({ daysSinceImport: null, stale: true, duplicateRateBps: null });
    expect(res.missingCount).toBe(1);
  });

  it('quantifies idle-cash moves and maturity action options', () => {
    const idle = idleCashMoves({
      benchmarkAerBps: 450,
      accounts: [
        { id: 'easy', name: 'Easy', balancePence: 1_000_000, aerBps: 150, locked: false },
        { id: 'fixed', name: 'Fixed', balancePence: 1_000_000, aerBps: 150, locked: true },
      ],
    });
    expect(idle.moves).toHaveLength(1);
    expect(idle.totalAnnualGainPence).toBe(30_000);

    const plan = maturityActionPlan({
      balancePence: 1_000_000,
      maturesOn: '2027-09-01',
      stayAerBps: 200,
      options: [{ id: 'opt1', name: 'Best Easy', aerBps: 450 }],
    });
    expect(plan.rankedOptions[0]?.gainVsStayPence).toBe(25_000);
  });

  it('calculates tax what-if delta, daily brief and cited monthly review', () => {
    expect(taxWhatIfDelta({ incomeDeltaPence: 100_000, marginalRateBps: 4_000 })).toMatchObject({
      taxableDeltaPence: 100_000,
      taxDeltaPence: 40_000,
      netTakeHomeDeltaPence: 60_000,
    });

    const brief = buildDailyMoneyBrief({
      dateOn: '2026-12-24',
      netWorthPence: -48_372,
      liquidCashPence: 17_600,
      creditDebtPence: 526_907,
      billsDueNext7DaysPence: 35_286,
      staleAccountCount: 2,
    });
    expect(brief.attention).toHaveLength(3);

    const review = buildCitedMonthlyReview({
      month: '2026-12',
      netWorthPence: -48_372,
      incomePence: 300_000,
      spendingPence: 80_000,
      billsPence: 35_286,
      creditDebtPence: 526_907,
    });
    expect(review.markdown).toContain('-£483.72');
    expect(review.citedFigures.surplusPence).toBe(184_714);
  });
});
