import { describe, expect, it } from 'vitest';
import { fscsExposure, fscsLimitOn, isFscsDeposit, licenceKey, providersOverLimit } from './fscs';

const providers = [
  { id: 'hsbc', name: 'HSBC', licenceGroup: 'HSBC UK Bank' },
  { id: 'first-direct', name: 'first direct', licenceGroup: ' hsbc uk  bank ' },
  { id: 'chase', name: 'Chase', licenceGroup: null },
  { id: 'vanguard', name: 'Vanguard', licenceGroup: null },
];

function account(providerId: string, balancePence: number | null, patch: Record<string, unknown> = {}) {
  return {
    providerId,
    type: 'easy_access' as const,
    isaType: null,
    status: 'active' as const,
    balancePence,
    ...patch,
  };
}

describe('fscsLimitOn', () => {
  it('uses £85,000 before 1 December 2025 and £120,000 from then', () => {
    expect(fscsLimitOn('2025-11-30')).toBe(8_500_000);
    expect(fscsLimitOn('2025-12-01')).toBe(12_000_000);
    expect(fscsLimitOn('2026-10-02')).toBe(12_000_000);
  });
});

describe('fscsExposure', () => {
  it('sums two brands that share one banking licence', () => {
    const result = fscsExposure(
      [account('hsbc', 7_000_000), account('first-direct', 6_000_000), account('chase', 1_000_000)],
      providers,
      12_000_000,
    );
    const group = result.groups[0]!;
    expect(group.label).toBe('HSBC UK Bank');
    expect(group.providers.map((row) => row.name)).toEqual(['first direct', 'HSBC']);
    expect(group).toMatchObject({ depositPence: 13_000_000, overPence: 1_000_000, usedBps: 10_833, state: 'red' });
    expect(result.groups[1]).toMatchObject({ label: 'Chase', depositPence: 1_000_000, state: 'ok' });
    expect([...providersOverLimit(result)].sort()).toEqual(['first-direct', 'hsbc']);
  });

  it('leaves out stocks & shares ISAs and reports them separately', () => {
    const result = fscsExposure(
      [
        account('vanguard', 50_000_000, { type: 'stocks_shares_isa', isaType: 'stocks_shares' }),
        account('chase', 100_000),
      ],
      providers,
      12_000_000,
    );
    expect(result.groups.map((group) => group.label)).toEqual(['Chase']);
    expect(result.excludedInvestmentPence).toBe(50_000_000);
  });

  it('is amber, not red, exactly at the limit', () => {
    const result = fscsExposure([account('chase', 12_000_000)], providers, 12_000_000);
    expect(result.groups[0]).toMatchObject({ overPence: 0, usedBps: 10_000, state: 'amber' });
    expect(fscsExposure([account('chase', 9_600_000)], providers, 12_000_000).groups[0]!.state).toBe('ok');
    expect(fscsExposure([account('chase', 9_600_001)], providers, 12_000_000).groups[0]!.state).toBe('amber');
  });

  it('ignores closed accounts and unknown or empty balances', () => {
    const result = fscsExposure(
      [account('chase', 5_000, { status: 'closed' }), account('chase', null), account('chase', 0)],
      providers,
      12_000_000,
    );
    expect(result.groups).toEqual([]);
  });
});

describe('helpers', () => {
  it('normalises licence keys and treats a blank group as its own licence', () => {
    expect(licenceKey({ id: 'a', licenceGroup: ' HSBC  UK Bank' })).toBe('group:hsbc uk bank');
    expect(licenceKey({ id: 'a', licenceGroup: '  ' })).toBe('provider:a');
  });

  it('only counts deposits', () => {
    expect(isFscsDeposit({ type: 'cash_isa', isaType: 'cash' })).toBe(true);
    expect(isFscsDeposit({ type: 'other', isaType: 'innovative_finance' })).toBe(false);
  });
});
