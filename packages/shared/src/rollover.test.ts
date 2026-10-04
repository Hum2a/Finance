import { describe, expect, it } from 'vitest';
import { activityBalances } from './activity';
import { awaitingRollover, buildRollover, defaultMovedOn, projectedMaturityBalance, rolloverRequestSchema } from './rollover';

const matured = { id: 'bond', name: 'One Year Bond', maturesOn: '2026-09-30' };

describe('awaitingRollover', () => {
  it('flags active fixed terms and regular savers on or after maturity', () => {
    const base = { type: 'fixed_term' as const, status: 'active' as const, maturesOn: '2026-09-30' };
    expect(awaitingRollover(base, '2026-09-30')).toBe(true);
    expect(awaitingRollover(base, '2026-09-29')).toBe(false);
    expect(awaitingRollover({ ...base, status: 'matured' }, '2026-10-02')).toBe(false);
    expect(awaitingRollover({ ...base, type: 'easy_access' }, '2026-10-02')).toBe(false);
  });

  it('moves money the day after maturity unless that is in the future', () => {
    expect(defaultMovedOn('2026-09-30', '2026-10-02')).toBe('2026-10-01');
    expect(defaultMovedOn('2026-10-02', '2026-10-02')).toBe('2026-10-02');
  });
});

describe('projectedMaturityBalance', () => {
  it('grows a fixed term at its AER to the maturity date', () => {
    expect(
      projectedMaturityBalance({
        type: 'fixed_term',
        maturesOn: '2026-09-30',
        latestBalancePence: 1_000_000,
        latestRecordedOn: '2025-09-30',
        rates: [{ aerBps: 450, effectiveFrom: '2025-09-30', isBonus: false, bonusEndsOn: null }],
      }),
    ).toBe(1_045_000);
  });

  it('returns null with no balance', () => {
    expect(
      projectedMaturityBalance({ type: 'fixed_term', maturesOn: '2026-09-30', latestBalancePence: null, latestRecordedOn: null, rates: [] }),
    ).toBeNull();
  });
});

describe('buildRollover', () => {
  const base = {
    matured,
    destinationId: 'easy',
    destinationIsNew: false,
    principalPence: 1_000_000,
    finalBalancePence: 1_045_000,
    movedOn: '2026-10-01',
    logInterest: true,
    isIsaTransfer: false,
    transferId: '7d1f6f0e-1d1a-4c55-9a43-7a0c0f9f3a11',
  };

  it('records the final balance at maturity, the interest, and a transfer the next day', () => {
    const plan = buildRollover(base);
    expect(plan.snapshots).toEqual([{ accountId: 'bond', recordedOn: '2026-09-30', balancePence: 1_045_000 }]);
    expect(plan.interest).toMatchObject({ accountId: 'bond', amountPence: 45_000, contributedOn: '2026-09-30', taxYear: '2026/27' });
    expect(plan.transfer).toMatchObject({ fromAccountId: 'bond', toAccountId: 'easy', amountPence: 1_045_000, sentOn: '2026-10-01' });
    expect(plan.maturedPatch).toEqual({ status: 'matured', rolledIntoAccountId: 'easy' });
  });

  it('closes at £0 on a same-day move and leaves no double count in balances', () => {
    const plan = buildRollover({ ...base, movedOn: '2026-09-30', destinationIsNew: true });
    expect(plan.snapshots).toEqual([
      { accountId: 'bond', recordedOn: '2026-09-30', balancePence: 0 },
      { accountId: 'easy', recordedOn: '2026-09-29', balancePence: 0 },
    ]);
    const balances = activityBalances({
      from: '2026-09-28',
      to: '2026-10-02',
      snapshots: [{ accountId: 'bond', recordedOn: '2026-09-01', balancePence: 1_000_000 }, ...plan.snapshots],
      entries: [
        { ...plan.interest! },
        { accountId: 'bond', contributedOn: '2026-09-30', amountPence: -1_045_000, affectsBalance: true, isPlanned: false },
        { accountId: 'easy', contributedOn: '2026-09-30', amountPence: 1_045_000, affectsBalance: true, isPlanned: false },
      ],
      accountIds: ['bond', 'easy'],
    });
    expect(balances.total.map((point) => point.balancePence)).toEqual([1_000_000, 1_000_000, 1_045_000, 1_045_000, 1_045_000]);
    expect(balances.byAccount.bond?.at(-1)?.balancePence).toBe(0);
  });

  it('skips interest when not asked, when it would be negative, or when the principal is unknown', () => {
    expect(buildRollover({ ...base, logInterest: false }).interest).toBeNull();
    expect(buildRollover({ ...base, finalBalancePence: 900_000 }).interest).toBeNull();
    expect(buildRollover({ ...base, principalPence: null }).interest).toBeNull();
  });

  it('refuses a move before maturity', () => {
    expect(() => buildRollover({ ...base, movedOn: '2026-09-29' })).toThrow();
  });
});

describe('rolloverRequestSchema', () => {
  it('needs exactly one destination', () => {
    const request = { finalBalancePence: 1, movedOn: '2026-10-01' };
    expect(rolloverRequestSchema.safeParse({ ...request, destinationAccountId: 'easy' }).success).toBe(true);
    expect(rolloverRequestSchema.safeParse(request).success).toBe(false);
  });
});
