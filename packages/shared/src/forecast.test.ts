import { describe, expect, it } from 'vitest';
import { monthlyFactorFromAerBps } from './interest';
import {
  forecastSavings,
  requiredMonthly,
  summariseGoal,
  wholeMonthsUntil,
  type ForecastAccount,
} from './forecast';

const today = '2026-10-02';
const rate = (aerBps: number, effectiveFrom = '2020-01-01', bonusEndsOn: string | null = null) => ({
  aerBps,
  effectiveFrom,
  isBonus: bonusEndsOn != null,
  bonusEndsOn,
});

function account(patch: Partial<ForecastAccount> & { id: string }): ForecastAccount {
  return {
    name: patch.id,
    type: 'easy_access',
    status: 'active',
    balancePence: 1_000_000,
    openedOn: '2025-01-01',
    maturesOn: null,
    monthlyLimitPence: null,
    depositDay: null,
    rates: [rate(500)],
    ...patch,
  };
}

describe('forecastSavings', () => {
  it('counts a planned government bonus once as bonus, without treating it as a new subscription', () => {
    const result = forecastSavings({ today, months: 1, lisaSubscribedPence: 25_000,
      accounts: [account({ id: 'lisa', type: 'lifetime_isa', balancePence: 25_000, rates: [rate(0)] })],
      entries: [{ accountId: 'lisa', kind: 'government_bonus', amountPence: 6250, contributedOn: '2026-10-30', isPlanned: true, bonusForTaxYear: '2026/27' }] });
    expect(result.points.at(-1)).toMatchObject({ totalPence: 31_250, bonusPence: 6250, depositsPence: 0 });
  });
  it('uses explicit bonus plans instead of inventing a duplicate bonus on a planned LISA contribution', () => {
    const result = forecastSavings({ today, months: 2,
      accounts: [account({ id: 'lisa', type: 'lifetime_isa', balancePence: 0, rates: [rate(0)] })],
      entries: [{ accountId: 'lisa', kind: 'deposit', amountPence: 25_000, contributedOn: '2026-10-10', isPlanned: true },
        { accountId: 'lisa', kind: 'government_bonus', amountPence: 6250, contributedOn: '2026-11-07', isPlanned: true, bonusForTaxYear: '2026/27' }] });
    expect(result.points.at(-1)).toMatchObject({ totalPence: 31_250, bonusPence: 6250, depositsPence: 25_000 });
    expect(result.assumptions.some((text) => text.includes('logged bonus plans only'))).toBe(true);
  });
  it('with no deposits matches monthly compounding, rounded to pence each month', () => {
    const result = forecastSavings({ today, months: 12, accounts: [account({ id: 'easy' })] });
    let expected = 1_000_000;
    for (let month = 0; month < 12; month += 1) expected += Math.round(expected * monthlyFactorFromAerBps(500));
    expect(result.points.at(-1)?.totalPence).toBe(expected);
    // A year of monthly compounding at 5.00% AER is 5.00% within a few pence.
    expect(Math.abs(expected - 1_050_000)).toBeLessThan(10);
    expect(result.points.at(-1)?.depositsPence).toBe(0);
    expect(result.points.at(-1)?.interestPence).toBe(expected - 1_000_000);
    expect(result.points).toHaveLength(13);
  });

  it('pays a regular saver its monthly limit and rolls it into the best easy-access account at maturity', () => {
    const result = forecastSavings({
      today,
      months: 3,
      accounts: [
        account({
          id: 'saver',
          type: 'regular_saver',
          balancePence: 0,
          openedOn: '2025-12-10',
          maturesOn: '2026-12-10',
          depositDay: 10,
          monthlyLimitPence: 20_000,
          rates: [rate(0)],
        }),
        account({ id: 'low', rates: [rate(100)], balancePence: 0 }),
        account({ id: 'best', rates: [rate(450)], balancePence: 0 }),
      ],
    });
    // Deposits on 10 October and 10 November, then maturity on 10 December.
    const afterMaturity = result.points[3]!;
    expect(afterMaturity.depositsPence).toBe(40_000);
    expect(afterMaturity.byAccount.saver).toBe(0);
    expect(afterMaturity.byAccount.best).toBe(40_000);
    expect(result.assumptions.some((line) => line.includes('saver rolls into best'))).toBe(true);
  });

  it('skips a regular saver month already deposited, and uses a chosen destination', () => {
    const result = forecastSavings({
      today,
      months: 3,
      accounts: [
        account({
          id: 'saver',
          type: 'regular_saver',
          balancePence: 0,
          openedOn: '2025-12-10',
          maturesOn: '2026-12-10',
          depositDay: 10,
          monthlyLimitPence: 20_000,
          rates: [rate(0)],
        }),
        account({ id: 'best', rates: [rate(0)], balancePence: 0 }),
        account({ id: 'chosen', rates: [rate(0)], balancePence: 0 }),
      ],
      entries: [{ accountId: 'saver', contributedOn: '2026-10-01', amountPence: 20_000, isPlanned: false, kind: 'deposit' }],
      settings: { monthlyPence: 0, monthlyAccountId: null, destinations: { saver: 'chosen' } },
    });
    expect(result.points[3]!.byAccount.chosen).toBe(20_000);
  });

  it('drops a bonus rate when it ends and flags when no follow-on rate is known', () => {
    const result = forecastSavings({
      today,
      months: 2,
      accounts: [account({ id: 'bonus', rates: [rate(1_200, '2026-01-01', '2026-11-01')] })],
    });
    // Each step uses the rate on its last day. By 2 November the bonus has ended
    // and no follow-on rate is known, so nothing is earned.
    const october = Math.round(1_000_000 * monthlyFactorFromAerBps(1_200));
    expect(result.points[1]!.interestPence).toBe(0);
    expect(result.points[2]!.interestPence).toBe(0);
    expect(october).toBeGreaterThan(0);
    expect(result.assumptions.some((line) => line.includes('No follow-on rate'))).toBe(true);

    const withFollowOn = forecastSavings({
      today,
      months: 1,
      accounts: [account({ id: 'bonus', rates: [rate(300, '2025-01-01'), rate(1_200, '2026-01-01', '2026-11-30')] })],
    });
    expect(withFollowOn.points[1]!.interestPence).toBe(october);
  });

  it('adds the Lifetime ISA bonus on deposits up to £4,000 a tax year', () => {
    const result = forecastSavings({
      today,
      months: 2,
      accounts: [account({ id: 'lisa', type: 'lifetime_isa', balancePence: 0, rates: [rate(0)] })],
      settings: { monthlyPence: 50_000, monthlyAccountId: 'lisa', destinations: {} },
      lisaSubscribedPence: 360_000,
    });
    // £400 of room left: £100 bonus on the first £500, nothing on the second.
    expect(result.points[2]!.bonusPence).toBe(10_000);
    expect(result.points[2]!.totalPence).toBe(110_000);
  });

  it('leaves out accounts without a balance', () => {
    const result = forecastSavings({ today, months: 1, accounts: [account({ id: 'unknown', balancePence: null })] });
    expect(result.startPence).toBe(0);
    expect(result.assumptions).toContain('Accounts without a recorded balance are left out.');
  });
});

describe('goals', () => {
  it('counts whole months to the target', () => {
    expect(wholeMonthsUntil('2026-10-02', '2027-10-02')).toBe(12);
    expect(wholeMonthsUntil('2026-10-02', '2027-10-01')).toBe(11);
    expect(wholeMonthsUntil('2026-10-02', '2026-10-02')).toBe(0);
    expect(wholeMonthsUntil('2026-10-02', '2026-01-01')).toBe(0);
  });

  it('needs the whole shortfall when the target date is today, and splits it evenly at 0%', () => {
    expect(requiredMonthly(100_000, 0, 500)).toBe(100_000);
    expect(requiredMonthly(100_000, 3, 0)).toBe(33_334);
    expect(requiredMonthly(0, 3, 0)).toBe(0);
  });

  it('needs less each month when the deposits earn interest', () => {
    const monthly = requiredMonthly(1_200_000, 12, 500);
    expect(monthly).toBeLessThan(100_000);
    expect(monthly).toBeGreaterThan(97_000);
  });

  it('summarises a linked goal from the forecast and marks it behind or on track', () => {
    const behind = summariseGoal({
      today,
      targetPence: 2_000_000,
      targetDate: '2027-10-02',
      manualPence: null,
      linked: [account({ id: 'a', balancePence: 500_000, rates: [rate(0)] }), account({ id: 'b', balancePence: 500_000, rates: [rate(0)] })],
    });
    expect(behind).toMatchObject({
      currentPence: 1_000_000,
      forecastAtTargetPence: 1_000_000,
      shortfallPence: 1_000_000,
      monthsLeft: 12,
      requiredMonthlyPence: 83_334,
      status: 'behind',
      progressBps: 5_000,
    });
    const onTrack = summariseGoal({
      today,
      targetPence: 1_040_000,
      targetDate: '2027-10-02',
      manualPence: null,
      linked: [account({ id: 'a' })],
    });
    expect(onTrack.status).toBe('on_track');
    expect(onTrack.requiredMonthlyPence).toBe(0);
  });

  it('uses the manual amount when no accounts are linked', () => {
    expect(
      summariseGoal({ today, targetPence: 100_000, targetDate: '2027-01-02', manualPence: 100_000, linked: [] }).status,
    ).toBe('achieved');
  });
});
