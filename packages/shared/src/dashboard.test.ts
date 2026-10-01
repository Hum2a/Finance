import { describe, expect, it } from 'vitest';
import { allocateBalances, bonusEndingSoon, lowestAerCandidates, maturingAccounts } from './dashboard';
import type { RateObservation } from './overview';

describe('allocateBalances', () => {
  it('sums a key, drops null balances, and orders the largest first', () => {
    expect(
      allocateBalances([
        { key: 'a', label: 'Alpha', colour: '#111', balancePence: 100 },
        { key: 'b', label: 'Beta', colour: null, balancePence: null },
        { key: 'a', label: 'Alpha', colour: '#111', balancePence: 50 },
        { key: 'c', label: 'Gamma', colour: '#222', balancePence: 200 },
      ]),
    ).toEqual([
      { key: 'c', label: 'Gamma', colour: '#222', balancePence: 200 },
      { key: 'a', label: 'Alpha', colour: '#111', balancePence: 150 },
    ]);
  });
});

describe('maturingAccounts', () => {
  const rows = [
    account('soon', 'fixed_term', '2026-12-30'),
    account('edge', 'regular_saver', '2026-12-30'),
    account('today', 'fixed_term', '2026-10-01'),
    account('late', 'fixed_term', '2026-12-31'),
    account('past', 'regular_saver', '2026-09-30'),
    account('easy', 'easy_access', '2026-10-15'),
    account('open', 'fixed_term', null),
  ];

  it('keeps fixed terms and regular savers maturing today through day 90', () => {
    expect(maturingAccounts(rows, '2026-10-01').map((row) => row.id)).toEqual(['today', 'edge', 'soon']);
  });
});

describe('rate watch', () => {
  it('lists a live bonus that ends within 60 days, including today', () => {
    const rates: RateObservation[] = [
      { aerBps: 400, effectiveFrom: '2026-01-01', isBonus: false, bonusEndsOn: null },
      { aerBps: 700, effectiveFrom: '2026-06-01', isBonus: true, bonusEndsOn: '2026-10-01' },
    ];
    const later: RateObservation[] = [
      { aerBps: 800, effectiveFrom: '2026-01-01', isBonus: true, bonusEndsOn: '2026-12-15' },
    ];
    expect(
      bonusEndingSoon(
        [
          { id: 'ends', name: 'Bonus', providerName: 'Chase', rates },
          { id: 'far', name: 'Later', providerName: 'Chase', rates: later },
        ],
        '2026-10-01',
      ),
    ).toEqual([
      {
        id: 'ends',
        name: 'Bonus',
        providerName: 'Chase',
        aerBps: 700,
        bonusEndsOn: '2026-10-01',
        daysLeft: 0,
      },
    ]);
  });

  it('picks the three lowest rates that still hold a balance', () => {
    expect(
      lowestAerCandidates([
        { id: 'empty', name: 'Empty', providerName: 'A', aerBps: 10, balancePence: 0 },
        { id: 'unknown', name: 'Unknown', providerName: 'A', aerBps: null, balancePence: 500 },
        { id: 'mid', name: 'Mid', providerName: 'A', aerBps: 300, balancePence: 100 },
        { id: 'low', name: 'Low', providerName: 'A', aerBps: 100, balancePence: 100 },
        { id: 'high', name: 'High', providerName: 'A', aerBps: 500, balancePence: 100 },
        { id: 'lower', name: 'Lower', providerName: 'A', aerBps: 50, balancePence: 100 },
      ]).map((row) => row.id),
    ).toEqual(['lower', 'low', 'mid']);
  });
});

function account(id: string, type: 'fixed_term' | 'regular_saver' | 'easy_access', maturesOn: string | null) {
  return { id, name: id, providerName: 'Bank', type, maturesOn };
}
