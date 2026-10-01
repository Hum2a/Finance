import { describe, expect, it } from 'vitest';
import { accountOverviewFigures, currentAerBps, isBalanceStale, regularSaverDepositStatus } from './overview';

describe('regularSaverDepositStatus', () => {
  it('is deposited when this month already has a contribution', () => {
    expect(
      regularSaverDepositStatus({
        today: '2026-04-02',
        depositDay: 1,
        contributionDates: ['2026-04-01'],
      }),
    ).toBe('deposited');
  });

  it('is not yet on the deposit day and missed the day after', () => {
    expect(
      regularSaverDepositStatus({ today: '2026-04-01', depositDay: 1, contributionDates: [] }),
    ).toBe('not_yet');
    expect(
      regularSaverDepositStatus({ today: '2026-04-02', depositDay: 1, contributionDates: [] }),
    ).toBe('missed');
  });

  it('treats a deposit day past the end of the month as the last day', () => {
    expect(
      regularSaverDepositStatus({ today: '2026-04-29', depositDay: 31, contributionDates: [] }),
    ).toBe('not_yet');
    expect(
      regularSaverDepositStatus({ today: '2026-04-30', depositDay: 31, contributionDates: [] }),
    ).toBe('not_yet');
  });
});

describe('currentAerBps', () => {
  const rates = [
    { aerBps: 400, effectiveFrom: '2026-01-01', isBonus: false, bonusEndsOn: null },
    { aerBps: 650, effectiveFrom: '2026-01-01', isBonus: true, bonusEndsOn: '2026-06-01' },
    { aerBps: 420, effectiveFrom: '2026-06-02', isBonus: false, bonusEndsOn: null },
  ];

  it('prefers a live bonus over the standard rate that started the same day', () => {
    expect(currentAerBps(rates, '2026-05-01')).toBe(650);
    expect(currentAerBps(rates, '2026-06-01')).toBe(650);
  });

  it('drops an ended bonus and uses the later standard rate', () => {
    expect(currentAerBps(rates, '2026-06-02')).toBe(420);
    expect(currentAerBps(rates, '2026-07-01')).toBe(420);
  });

  it('ignores a rate that has not started', () => {
    expect(currentAerBps(rates, '2025-12-31')).toBeNull();
  });
});

describe('isBalanceStale', () => {
  it('is stale when there is no snapshot or the last one is 30 days old', () => {
    expect(isBalanceStale(null, '2026-10-01')).toBe(true);
    expect(isBalanceStale('2026-09-01', '2026-10-01')).toBe(true);
    expect(isBalanceStale('2026-09-02', '2026-10-01')).toBe(false);
  });
});

describe('accountOverviewFigures', () => {
  it('reports the previous balance, the delta, and days to maturity', () => {
    const figures = accountOverviewFigures({
      today: '2026-04-01',
      type: 'fixed_term',
      maturesOn: '2026-04-06',
      depositDay: null,
      snapshots: [
        { recordedOn: '2026-03-01', balancePence: 1000 },
        { recordedOn: '2026-04-01', balancePence: 1250 },
      ],
      rates: [{ aerBps: 430, effectiveFrom: '2026-01-01', isBonus: false, bonusEndsOn: null }],
      contributionDates: [],
    });

    expect(figures.latestBalancePence).toBe(1250);
    expect(figures.previousBalancePence).toBe(1000);
    expect(figures.deltaPence).toBe(250);
    expect(figures.aerBps).toBe(430);
    expect(figures.daysToMaturity).toBe(5);
    expect(figures.regularSaverDeposit).toBeNull();
  });
});
