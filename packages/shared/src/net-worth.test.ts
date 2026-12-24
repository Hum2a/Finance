import { describe, expect, it } from 'vitest';
import { creditBalance, creditBalanceSnapshotSchema, creditCardSchema, creditEntrySchema, creditStatementSchema } from './credit';
import { eachCalendarDate } from './calendar';
import { forecastSavings } from './forecast';
import { fscsExposure } from './fscs';
import { accountCategory, combineNetWorth, countsAsSavings, creditBalanceSeries, netWorth } from './net-worth';
import { isBalanceStale } from './overview';
import { blendedAer } from './rate-gap';

describe('accountCategory', () => {
  it('sorts every account type into one category', () => {
    expect(accountCategory('easy_access')).toBe('cash');
    expect(accountCategory('stocks_shares_isa')).toBe('investment');
    expect(accountCategory({ type: 'other', isaType: 'innovative_finance' })).toBe('investment');
    expect(accountCategory('pension_sipp')).toBe('pension');
    expect(accountCategory('mortgage')).toBe('liability');
    expect(countsAsSavings('pension_workplace')).toBe(false);
    expect(countsAsSavings('cash_isa')).toBe(true);
  });
});

describe('netWorth', () => {
  it('adds pensions and subtracts liabilities stored as positive amounts owed', () => {
    expect(
      netWorth(
        [
          { type: 'easy_access', balancePence: 1_000_000 },
          { type: 'stocks_shares_isa', isaType: 'stocks_shares', balancePence: 500_000 },
          { type: 'pension_workplace', balancePence: 2_000_000 },
          { type: 'student_loan', balancePence: 3_000_000 },
          { type: 'loan', balancePence: null },
        ],
        150_000,
      ),
    ).toEqual({
      cashPence: 1_000_000,
      investmentPence: 500_000,
      pensionPence: 2_000_000,
      liabilityPence: 3_000_000,
      cardDebtPence: 150_000,
      assetsPence: 3_500_000,
      liabilitiesPence: 3_150_000,
      netWorthPence: 350_000,
    });
  });

  it('combines daily series, with assets unknown until a balance exists', () => {
    expect(combineNetWorth(['2026-01-01', '2026-01-02'], [null, 1_000], [[200, 300], [null, 50]])).toEqual([
      { date: '2026-01-01', assetsPence: null, liabilitiesPence: 200, netWorthPence: null },
      { date: '2026-01-02', assetsPence: 1_000, liabilitiesPence: 350, netWorthPence: 650 },
    ]);
  });
});

describe('savings figures are unchanged by pensions and liabilities', () => {
  const savings = [
    { id: 'easy', name: 'Easy', providerName: 'Bank', providerId: 'bank', type: 'easy_access' as const, status: 'active' as const, isIsa: false, isaType: null, isFlexibleIsa: false, maturesOn: null, noticeDays: null, aerBps: 400, balancePence: 1_000_000 },
  ];
  const extra = [
    { ...savings[0]!, id: 'pension', type: 'pension_sipp' as const, aerBps: 700, balancePence: 5_000_000 },
    { ...savings[0]!, id: 'mortgage', type: 'mortgage' as const, aerBps: 450, balancePence: 20_000_000 },
  ];

  it('in the blended AER', () => {
    expect(blendedAer([...savings, ...extra])).toEqual(blendedAer(savings));
  });

  it('in the forecast', () => {
    const toForecast = (rows: typeof savings) =>
      rows.map((row) => ({
        id: row.id,
        name: row.name,
        type: row.type,
        status: row.status,
        balancePence: row.balancePence,
        openedOn: '2025-01-01',
        maturesOn: null,
        monthlyLimitPence: null,
        depositDay: null,
        rates: [{ aerBps: row.aerBps!, effectiveFrom: '2025-01-01', isBonus: false, bonusEndsOn: null }],
      }));
    const base = forecastSavings({ today: '2026-10-02', months: 6, accounts: toForecast(savings) });
    const withExtra = forecastSavings({ today: '2026-10-02', months: 6, accounts: toForecast([...savings, ...extra]) });
    expect(withExtra.points.map((point) => point.totalPence)).toEqual(base.points.map((point) => point.totalPence));
  });

  it('in FSCS exposure', () => {
    const providers = [{ id: 'bank', name: 'Bank', licenceGroup: null }];
    const exposure = (rows: typeof savings) => fscsExposure(rows, providers, 12_000_000);
    expect(exposure([...savings, ...extra])).toEqual(exposure(savings));
  });
});

describe('isBalanceStale', () => {
  it('uses a per-account threshold, defaulting to 30 days', () => {
    expect(isBalanceStale('2026-09-02', '2026-10-02')).toBe(true);
    expect(isBalanceStale('2026-09-02', '2026-10-02', 90)).toBe(false);
    expect(isBalanceStale('2026-07-04', '2026-10-02', 90)).toBe(true);
    expect(isBalanceStale(null, '2026-10-02', 90)).toBe(true);
  });
});

describe('creditBalanceSeries', () => {
  it('matches creditBalance on every day', () => {
    const card = creditCardSchema.parse({
      id: 'card',
      userId: 'u',
      name: 'Card',
      issuer: 'Amex',
      creditLimitPence: 500_000,
      openedOn: '2026-01-01',
      openingRecordedOn: '2026-01-05',
      openingBalancePence: 10_000,
      openingBalanceTiming: 'start_of_day',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const entry = (id: string, postedOn: string, amountPence: number, status = 'posted') =>
      creditEntrySchema.parse({ id, userId: 'u', cardId: 'card', kind: amountPence > 0 ? 'purchase' : 'payment', amountPence, postedOn, status, createdAt: '2026-01-01T00:00:00.000Z' });
    const entries = [
      entry('a', '2026-01-03', 999),
      entry('b', '2026-01-05', 2_000),
      entry('c', '2026-01-10', 5_000),
      entry('d', '2026-01-15', -3_000),
      entry('e', '2026-01-20', 4_000, 'pending'),
      entry('f', '2026-01-25', 1_500),
    ];
    const statements = [
      creditStatementSchema.parse({ id: 's', userId: 'u', cardId: 'card', statementOn: '2026-01-15', dueOn: '2026-02-10', balancePence: 20_000, minimumPence: 500, createdAt: '2026-01-15T00:00:00.000Z' }),
    ];
    const snapshots = [
      // Same day as the statement: the closing snapshot wins the tie.
      creditBalanceSnapshotSchema.parse({ id: 'snap', userId: 'u', cardId: 'card', recordedOn: '2026-01-15', balancePence: 21_000, createdAt: '2026-01-15T00:00:00.000Z' }),
      creditBalanceSnapshotSchema.parse({ id: 'snap2', userId: 'u', cardId: 'card', recordedOn: '2026-01-28', balancePence: 9_000, source: 'emma', createdAt: '2026-01-28T00:00:00.000Z' }),
    ];
    const dates = eachCalendarDate('2026-01-01', '2026-01-31');
    expect(creditBalanceSeries(card, entries, statements, '2026-01-01', '2026-01-31')).toEqual(
      dates.map((date) => creditBalance(card, entries, statements, date)),
    );
    expect(
      creditBalanceSeries(card, entries, statements, '2026-01-01', '2026-01-31', snapshots),
    ).toEqual(dates.map((date) => creditBalance(card, entries, statements, date, snapshots)));
  });
});
