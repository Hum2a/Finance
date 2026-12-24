import { describe, expect, it } from 'vitest';
import {
  dailyAccrual,
  expectedDailyInterest,
  importedInterestEntries,
  interestEarned,
  isInterestShortfall,
  lastTwelveMonths,
  roundPence,
  sumByPeriod,
  type InterestAccountInput,
} from './interest-earned';
import { eachCalendarDate } from './calendar';

const rate = (aerBps: number, effectiveFrom: string) => ({ aerBps, effectiveFrom, isBonus: false, bonusEndsOn: null });

function account(patch: Partial<InterestAccountInput> & { id: string }): InterestAccountInput {
  return {
    name: patch.id,
    providerId: 'bank',
    providerName: 'Bank',
    providerColour: '#123456',
    type: 'easy_access',
    openedOn: '2025-01-01',
    maturesOn: null,
    ...patch,
  };
}

function interest(accountId: string, contributedOn: string, amountPence: number) {
  return { accountId, contributedOn, amountPence, affectsBalance: false, isPlanned: false, kind: 'interest' as const };
}

describe('daily accrual', () => {
  it('earns the AER over a year on a constant balance, within a penny', () => {
    const days = eachCalendarDate('2025-01-01', '2025-12-31');
    const total = days.reduce((sum, date) => sum + dailyAccrual(1_000_000, 500, date), 0);
    expect(Math.abs(roundPence(total) - 50_000)).toBeLessThanOrEqual(1);
    const leap = eachCalendarDate('2028-01-01', '2028-12-31');
    const leapTotal = leap.reduce((sum, date) => sum + dailyAccrual(1_234_567, 437, date), 0);
    expect(Math.abs(roundPence(leapTotal) - Math.round(1_234_567 * 0.0437))).toBeLessThanOrEqual(1);
  });

  it('follows a rate change mid-month', () => {
    const balances = eachCalendarDate('2025-06-01', '2025-06-30').map((date) => ({ date, balancePence: 3_650_000 }));
    const days = expectedDailyInterest({
      from: '2025-06-01',
      to: '2025-06-30',
      openedOn: '2025-01-01',
      balances,
      rates: [rate(365, '2025-01-01'), rate(730, '2025-06-16')],
    });
    // £36,500 at 3.65% is £3.65 a day for 15 days, then £7.30 a day for 15 days.
    expect(sumByPeriod(days, (date) => date.slice(0, 7)).get('2025-06')).toBe(15 * 365 + 15 * 730);
  });

  it('returns null for a month with a missing balance or no rate at all', () => {
    const balances = eachCalendarDate('2025-06-01', '2025-07-31').map((date) => ({
      date,
      balancePence: date.startsWith('2025-07') && date < '2025-07-10' ? null : 100_000,
    }));
    const days = expectedDailyInterest({
      from: '2025-06-01',
      to: '2025-07-31',
      openedOn: '2025-01-01',
      balances,
      rates: [rate(400, '2025-01-01')],
    });
    const months = sumByPeriod(days, (date) => date.slice(0, 7));
    expect(months.get('2025-06')).not.toBeNull();
    expect(months.get('2025-07')).toBeNull();

    const noRate = expectedDailyInterest({ from: '2025-06-01', to: '2025-06-30', openedOn: '2025-01-01', balances, rates: [] });
    expect(sumByPeriod(noRate, (date) => date.slice(0, 7)).get('2025-06')).toBeNull();
  });

  it('rounds each period once, half away from zero', () => {
    const days = [
      { date: '2025-01-01', accrual: 0.25 },
      { date: '2025-01-02', accrual: 0.25 },
      { date: '2025-02-01', accrual: 0.4 },
    ];
    const months = sumByPeriod(days, (date) => date.slice(0, 7));
    expect(months.get('2025-01')).toBe(1);
    expect(months.get('2025-02')).toBe(0);
    expect(roundPence(-2.5)).toBe(-3);
  });
});

describe('interestEarned', () => {
  const today = '2026-10-02';

  it('compares actual with expected, tracks from the first known balance, and flags a shortfall', () => {
    const report = interestEarned({
      today,
      accounts: [account({ id: 'easy', openedOn: '2020-01-01' })],
      snapshots: [{ accountId: 'easy', recordedOn: '2026-01-01', balancePence: 1_000_000 }],
      entries: [interest('easy', '2026-02-01', 3_000), interest('easy', '2026-03-01', 3_000)],
      rates: [{ accountId: 'easy', ...rate(500, '2019-01-01') }],
    });
    const row = report.accounts[0]!;
    expect(row.trackedFrom).toBe('2026-01-01');
    expect(row.actualPence).toBe(6_000);
    // £10,000 at 5% from 1 January to 2 October 2026 (275 days) ≈ £376.71
    expect(row.expectedPence).toBeGreaterThan(37_600);
    expect(row.expectedPence).toBeLessThan(37_700);
    expect(row.shortfall).toBe(true);
    expect(row.differencePence).toBe(6_000 - row.expectedPence!);
    expect(row.months.find((month) => month.key === '2026-02')).toMatchObject({ actualPence: 3_000 });
    expect(row.taxYears.map((year) => year.key)).toEqual(['2025/26', '2026/27']);
  });

  it('returns null expected values for an account with no rate', () => {
    const report = interestEarned({
      today,
      accounts: [account({ id: 'unknown' })],
      snapshots: [{ accountId: 'unknown', recordedOn: '2026-09-01', balancePence: 50_000 }],
      entries: [],
      rates: [],
    });
    // No rate and no interest paid: omitted rather than cluttering the page.
    expect(report.accounts).toEqual([]);
  });

  it('estimates accrued interest since the last payment for maturity payers', () => {
    const report = interestEarned({
      today,
      accounts: [account({ id: 'bond', type: 'fixed_term', openedOn: '2026-09-02', maturesOn: '2027-09-02' })],
      snapshots: [{ accountId: 'bond', recordedOn: '2026-09-02', balancePence: 3_650_000 }],
      entries: [],
      rates: [{ accountId: 'bond', ...rate(365, '2026-09-02') }],
    });
    // £36,500 at 3.65% is £3.65 a day for 31 days.
    expect(report.accounts[0]).toMatchObject({ interestPayment: 'maturity', accruedNotPaidPence: 31 * 365 });
    expect(report.accruedNotPaidPence).toBe(31 * 365);
  });

  it('builds headline totals and provider months from logged interest', () => {
    const report = interestEarned({
      today,
      accounts: [
        account({ id: 'a', providerId: 'p1', providerName: 'Chase' }),
        account({ id: 'b', providerId: 'p2', providerName: 'Atom' }),
      ],
      snapshots: [],
      entries: [
        interest('a', '2024-12-01', 1_000),
        interest('a', '2026-03-01', 2_000),
        interest('b', '2026-03-15', 500),
        interest('b', '2026-05-01', 700),
        { ...interest('b', '2026-11-01', 9_999), isPlanned: true },
      ],
      rates: [],
    });
    expect(report.headline).toEqual({ thisTaxYearPence: 700, last12MonthsPence: 3_200, allTimePence: 4_200 });
    expect(report.providerMonths.find((month) => month.month === '2026-03')?.providers).toEqual([
      { providerId: 'p2', providerName: 'Atom', colour: '#123456', actualPence: 500 },
      { providerId: 'p1', providerName: 'Chase', colour: '#123456', actualPence: 2_000 },
    ]);
  });
});

describe('imported interest and shortfall timing', () => {
  it('counts Emma interest transactions once, deduping manual and linked rows', () => {
    const rows = [
      { id: '1', accountId: 'pot', postedOn: '2026-11-01', amountPence: 192, description: 'Interest for October 2026', merchant: null },
      { id: '2', accountId: 'pot', postedOn: '2026-12-01', amountPence: 311, description: 'Interest for November 2026', merchant: null },
      { id: '3', accountId: 'pot', postedOn: '2026-12-01', amountPence: 311, description: 'Interest', merchant: null, contributionId: 'x' },
      { id: '4', accountId: 'pot', postedOn: '2026-12-02', amountPence: -500, description: 'Interest charge', merchant: null },
      { id: '5', accountId: 'pot', postedOn: '2026-12-03', amountPence: 500, description: 'Transfer', merchant: 'Monzo Pot' },
    ];
    expect(importedInterestEntries(rows, []).map((e) => e.amountPence)).toEqual([192, 311]);
    expect(importedInterestEntries(rows, [interest('pot', '2026-11-01', 192)]).map((e) => e.amountPence)).toEqual([311]);
  });

  it('does not flag maturity payers or the unpaid current month as shortfall', () => {
    const report = interestEarned({
      today: '2026-12-24',
      accounts: [
        account({ id: 'bond', type: 'regular_saver', openedOn: '2026-09-04', maturesOn: '2027-09-04' }),
        account({ id: 'pot', type: 'other', openedOn: '2026-01-01' }),
      ],
      snapshots: [
        { accountId: 'bond', recordedOn: '2026-10-01', balancePence: 75_000 },
        { accountId: 'pot', recordedOn: '2026-10-01', balancePence: 60_000 },
      ],
      entries: [interest('pot', '2026-11-01', 192), interest('pot', '2026-12-01', 311)],
      rates: [
        { accountId: 'bond', ...rate(800, '2026-09-04') },
        { accountId: 'pot', ...rate(500, '2026-01-01') },
      ],
    });
    expect(report.accounts.find((a) => a.accountId === 'bond')).toMatchObject({ shortfall: false, accruedSince: '2026-10-01' });
    expect(report.accounts.find((a) => a.accountId === 'pot')?.shortfall).toBe(false);
    expect(report.headline.allTimePence).toBe(503);
  });
});

describe('helpers', () => {
  it('flags actual more than 5% below expected', () => {
    expect(isInterestShortfall(949, 1_000)).toBe(true);
    expect(isInterestShortfall(950, 1_000)).toBe(false);
    expect(isInterestShortfall(0, null)).toBe(false);
  });

  it('lists the last 12 months', () => {
    expect(lastTwelveMonths('2026-10-02')).toEqual([
      '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04',
      '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10',
    ]);
  });
});
