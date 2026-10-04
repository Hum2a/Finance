import { describe, expect, it } from 'vitest';
import {
  benchmarkKindFor,
  blendedAer,
  checkedAgoLabel,
  currentBenchmarks,
  formatSpreadBps,
  idleCashCost,
  isBenchmarkStale,
  latestReferenceRate,
  parseBoeBaseRateCsv,
  spreadOverBaseBps,
  weightedAerBps,
  type RateGapAccount,
} from './rate-gap';

const today = '2026-10-02';

function account(patch: Partial<RateGapAccount> & { id: string }): RateGapAccount {
  return {
    name: patch.id,
    providerName: 'Bank',
    type: 'easy_access',
    status: 'active',
    isIsa: false,
    isaType: null,
    isFlexibleIsa: false,
    maturesOn: null,
    noticeDays: null,
    aerBps: 300,
    balancePence: 100_000,
    ...patch,
  };
}

describe('weightedAerBps', () => {
  it('weights each rate by its balance', () => {
    // (£1,000 × 1.00% + £3,000 × 5.00%) / £4,000 = 4.00%
    expect(
      weightedAerBps([
        { aerBps: 100, balancePence: 100_000 },
        { aerBps: 500, balancePence: 300_000 },
      ]),
    ).toBe(400);
  });

  it('leaves out null rates and empty or negative balances', () => {
    expect(
      weightedAerBps([
        { aerBps: null, balancePence: 900_000 },
        { aerBps: 450, balancePence: 0 },
        { aerBps: 999, balancePence: -5_000 },
        { aerBps: 250, balancePence: null },
        { aerBps: 425, balancePence: 50_000 },
      ]),
    ).toBe(425);
  });

  it('returns null when nothing has a rate and a balance', () => {
    expect(weightedAerBps([{ aerBps: null, balancePence: 100 }])).toBeNull();
    expect(weightedAerBps([])).toBeNull();
  });

  it('rounds to the nearest basis point', () => {
    // (1 × 100 + 2 × 101) / 3 = 100.67 → 101
    expect(
      weightedAerBps([
        { aerBps: 100, balancePence: 1 },
        { aerBps: 101, balancePence: 2 },
      ]),
    ).toBe(101);
    // (3 × 100 + 1 × 102) / 4 = 100.5 → 101
    expect(
      weightedAerBps([
        { aerBps: 100, balancePence: 3 },
        { aerBps: 102, balancePence: 1 },
      ]),
    ).toBe(101);
  });
});

describe('blendedAer', () => {
  it('splits overall, cash-only, and per type', () => {
    const result = blendedAer([
      account({ id: 'easy', aerBps: 300, balancePence: 100_000 }),
      account({ id: 'isa', type: 'cash_isa', isIsa: true, isaType: 'cash', aerBps: 500, balancePence: 100_000 }),
      account({
        id: 'shares',
        type: 'stocks_shares_isa',
        isIsa: true,
        isaType: 'stocks_shares',
        aerBps: 900,
        balancePence: 200_000,
      }),
      account({ id: 'closed', status: 'closed', aerBps: 10_000, balancePence: 1_000_000 }),
    ]);
    expect(result.overall).toBe(650);
    expect(result.cash).toBe(400);
    expect(result.byType).toEqual({ easy_access: 300, cash_isa: 500, stocks_shares_isa: 900 });
  });
});

describe('spreadOverBaseBps', () => {
  it('subtracts the base rate and keeps the sign', () => {
    expect(spreadOverBaseBps(450, 400)).toBe(50);
    expect(spreadOverBaseBps(100, 400)).toBe(-300);
    expect(spreadOverBaseBps(null, 400)).toBeNull();
    expect(spreadOverBaseBps(450, null)).toBeNull();
  });

  it('formats signed points', () => {
    expect(formatSpreadBps(50)).toBe('+0.50 pts');
    expect(formatSpreadBps(-325)).toBe('−3.25 pts');
    expect(formatSpreadBps(0)).toBe('0.00 pts');
  });
});

describe('benchmarkKindFor', () => {
  it('maps movable accounts to a benchmark', () => {
    expect(benchmarkKindFor(account({ id: 'a' }), today)).toBe('benchmark_easy_access');
    expect(benchmarkKindFor(account({ id: 'a', type: 'current_account' }), today)).toBe('benchmark_easy_access');
    expect(benchmarkKindFor(account({ id: 'a', type: 'notice', noticeDays: 95 }), today)).toBe('benchmark_notice');
    expect(benchmarkKindFor(account({ id: 'a', type: 'cash_isa' }), today)).toBe('benchmark_cash_isa');
  });

  it('excludes fixed terms until maturity, then compares with a 1-year fix', () => {
    expect(benchmarkKindFor(account({ id: 'a', type: 'fixed_term', maturesOn: '2027-01-01' }), today)).toBeNull();
    expect(benchmarkKindFor(account({ id: 'a', type: 'fixed_term', maturesOn: today }), today)).toBe(
      'benchmark_fixed_1y',
    );
    expect(
      benchmarkKindFor(account({ id: 'a', type: 'fixed_term', status: 'matured', maturesOn: '2027-01-01' }), today),
    ).toBe('benchmark_fixed_1y');
  });

  it('excludes fixed-rate cash ISAs, regular savers, investments, and closed accounts', () => {
    expect(benchmarkKindFor(account({ id: 'a', type: 'cash_isa', maturesOn: '2027-06-01' }), today)).toBeNull();
    expect(benchmarkKindFor(account({ id: 'a', type: 'regular_saver' }), today)).toBeNull();
    expect(benchmarkKindFor(account({ id: 'a', type: 'stocks_shares_isa' }), today)).toBeNull();
    expect(benchmarkKindFor(account({ id: 'a', type: 'lifetime_isa' }), today)).toBeNull();
    expect(benchmarkKindFor(account({ id: 'a', status: 'closed' }), today)).toBeNull();
  });
});

describe('idleCashCost', () => {
  const benchmarks = {
    benchmark_easy_access: 450,
    benchmark_notice: 480,
    benchmark_cash_isa: 470,
    benchmark_fixed_1y: 440,
  };

  it('costs each movable account below its benchmark for a year', () => {
    const result = idleCashCost(
      [
        // £5,000 at 1.00% vs 4.50%: £175.00 a year
        account({ id: 'current', type: 'current_account', aerBps: 100, balancePence: 500_000 }),
        // £10,000 at 4.00% vs 4.70%: £70.00 a year
        account({ id: 'isa', type: 'cash_isa', aerBps: 400, balancePence: 1_000_000 }),
        // Already above benchmark
        account({ id: 'good', aerBps: 500, balancePence: 1_000_000 }),
        // £2,000 at 3.00% vs 4.80%, notice period labelled
        account({ id: 'notice', type: 'notice', noticeDays: 95, aerBps: 300, balancePence: 200_000 }),
      ],
      benchmarks,
      today,
    );
    expect(result.moves.map((move) => [move.id, move.annualCostPence])).toEqual([
      ['current', 17_500],
      ['isa', 7_000],
      ['notice', 3_600],
    ]);
    expect(result.moves[2]?.noticeDays).toBe(95);
    expect(result.annualCostPence).toBe(28_100);
  });

  it('excludes fixed terms before maturity and regular savers', () => {
    const result = idleCashCost(
      [
        account({ id: 'fixed', type: 'fixed_term', maturesOn: '2027-03-01', aerBps: 100, balancePence: 5_000_000 }),
        account({ id: 'saver', type: 'regular_saver', aerBps: 100, balancePence: 5_000_000 }),
      ],
      benchmarks,
      today,
    );
    expect(result).toEqual({ annualCostPence: 0, moves: [] });
  });

  it('skips null rates, missing benchmarks, and empty balances', () => {
    const result = idleCashCost(
      [
        account({ id: 'unknown', aerBps: null }),
        account({ id: 'empty', balancePence: 0 }),
        account({ id: 'notice', type: 'notice', aerBps: 100 }),
      ],
      { benchmark_easy_access: 450 },
      today,
    );
    expect(result.moves).toEqual([]);
  });

  it('rounds each account to whole pence before summing', () => {
    // 333 × 1 / 10,000 = 0.0333 → 0 (dropped); 15,050 × 1 / 10,000 = 1.505 → 2
    const result = idleCashCost(
      [
        account({ id: 'tiny', aerBps: 449, balancePence: 333 }),
        account({ id: 'half', aerBps: 449, balancePence: 15_050 }),
        account({ id: 'other-half', aerBps: 449, balancePence: 15_050 }),
      ],
      { benchmark_easy_access: 450 },
      today,
    );
    expect(result.moves.map((move) => move.annualCostPence)).toEqual([2, 2]);
    expect(result.annualCostPence).toBe(4);
  });
});

describe('reference rates', () => {
  const rows = [
    { kind: 'boe_base', rateBps: 400, effectiveFrom: '2026-05-08' },
    { kind: 'boe_base', rateBps: 375, effectiveFrom: '2026-08-07' },
    { kind: 'boe_base', rateBps: 350, effectiveFrom: '2026-11-06' },
    { kind: 'benchmark_easy_access', rateBps: 450, effectiveFrom: '2026-08-16' },
    { kind: 'benchmark_easy_access', rateBps: 460, effectiveFrom: '2026-09-01' },
  ];

  it('picks the latest row that has started', () => {
    expect(latestReferenceRate(rows, 'boe_base', today)?.rateBps).toBe(375);
    expect(latestReferenceRate(rows, 'benchmark_notice', today)).toBeNull();
    expect(currentBenchmarks(rows, today)).toEqual({ benchmark_easy_access: 460 });
  });

  it('labels how long ago a benchmark was checked', () => {
    expect(checkedAgoLabel('2026-08-16', today)).toBe('checked 47 days ago');
    expect(checkedAgoLabel(today, today)).toBe('checked today');
    expect(checkedAgoLabel('2026-10-01', today)).toBe('checked 1 day ago');
    expect(isBenchmarkStale('2026-09-02', today)).toBe(true);
    expect(isBenchmarkStale('2026-09-03', today)).toBe(false);
  });
});

describe('parseBoeBaseRateCsv', () => {
  it('reads the latest rate and the day it took effect', () => {
    const csv = [
      'DATE,IUDBEDR',
      '04 Feb 2025,4.75',
      '05 Feb 2025,4.75',
      '06 Feb 2025,4.5',
      '07 Feb 2025,4.5',
      '10 Feb 2025,4.5',
      '',
    ].join('\r\n');
    expect(parseBoeBaseRateCsv(csv)).toEqual({ rateBps: 450, effectiveFrom: '2025-02-06' });
  });

  it('returns null for an HTML error page or empty body', () => {
    expect(parseBoeBaseRateCsv('<html><body>Access denied</body></html>')).toBeNull();
    expect(parseBoeBaseRateCsv('')).toBeNull();
  });
});
