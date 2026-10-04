import { describe, expect, it } from 'vitest';
import {
  ISA_LIMITS_BY_TAX_YEAR,
  isaTaxYears,
  limitsForTaxYear,
  summariseIsaAllowance,
} from './isa-allowance';

const configured = limitsForTaxYear('2026/27');

describe('ISA allowance config', () => {
  it('stores the £20,000 overall limit and the £4,000 Lifetime ISA limit in pence', () => {
    expect(configured.overallPence).toBe(2_000_000);
    expect(configured.lifetimePence).toBe(400_000);
    expect(configured.cashPence).toBeNull();
    expect(configured.assumed).toBe(false);
    expect(Object.keys(ISA_LIMITS_BY_TAX_YEAR)).toContain('2021/22');
  });
  it('applies the 2027 cash limit for a 30-year-old and unknown age, but not a 66-year-old', () => {
    expect(limitsForTaxYear('2027/28', '1997-01-01').cashPence).toBe(1_200_000);
    expect(limitsForTaxYear('2027/28')).toMatchObject({
      cashPence: 1_200_000,
      cashLimitAssumesUnder65: true,
    });
    expect(limitsForTaxYear('2027/28', '1961-01-01')).toMatchObject({
      cashPence: null,
      cashLimitAssumesUnder65: false,
    });
  });
  it('exempts the whole year when the 65th birthday is on 5 April, but not 6 April', () => {
    expect(limitsForTaxYear('2027/28', '1963-04-05').cashPence).toBeNull();
    expect(limitsForTaxYear('2027/28', '1963-04-06').cashPence).toBe(1_200_000);
  });
  it('uses the latest known future limits with an explicit assumption and preserves age exemption', () => {
    expect(limitsForTaxYear('2030/31', '2000-01-01')).toMatchObject({
      assumed: true,
      cashPence: 1_200_000,
    });
    expect(limitsForTaxYear('2030/31', '1961-01-01')).toMatchObject({
      assumed: true,
      cashPence: null,
    });
    expect(limitsForTaxYear('2027/28').assumed).toBe(false);
    expect(() => limitsForTaxYear('2027/29')).toThrow();
  });
  it('lists account history, the confirmed next year and later recorded plans', () => {
    expect(isaTaxYears(['2022-03-08'], '2026-10-02')).toEqual([
      '2027/28',
      '2026/27',
      '2025/26',
      '2024/25',
      '2023/24',
      '2022/23',
      '2021/22',
    ]);
    expect(isaTaxYears([], '2026-10-02', ['2030-05-01'])[0]).toBe('2030/31');
  });
});

describe('summariseIsaAllowance', () => {
  it('counts every ISA type toward the overall allowance and Lifetime ISA toward both', () => {
    const summary = summariseIsaAllowance(
      [
        { isaType: 'cash', amountPence: 1_000_000 },
        { isaType: 'stocks_shares', amountPence: 200_000 },
        { isaType: 'lifetime', amountPence: 100_000 },
        { isaType: 'innovative_finance', amountPence: 50_000 },
      ],
      configured
    );

    expect(summary.byType).toEqual({
      cash: 1_000_000,
      stocks_shares: 200_000,
      lifetime: 100_000,
      innovative_finance: 50_000,
    });
    expect(summary.overall).toEqual({
      usedPence: 1_350_000,
      limitPence: 2_000_000,
      remainingPence: 650_000,
    });
    expect(summary.lifetime).toEqual({
      usedPence: 100_000,
      limitPence: 400_000,
      remainingPence: 300_000,
    });
    expect(summary.lifetimeSubscriptionRoomPence).toBe(300_000);
  });

  it('caps further Lifetime ISA subscriptions by the remaining overall allowance', () => {
    const summary = summariseIsaAllowance(
      [
        { isaType: 'cash', amountPence: 1_800_000 },
        { isaType: 'lifetime', amountPence: 100_000 },
      ],
      configured
    );

    expect(summary.overall.remainingPence).toBe(100_000);
    expect(summary.lifetime.remainingPence).toBe(300_000);
    expect(summary.lifetimeSubscriptionRoomPence).toBe(100_000);
  });

  it('uses the limits it is given', () => {
    const summary = summariseIsaAllowance(
      [{ isaType: 'lifetime', amountPence: 40 }],
      {
        overallPence: 100,
        lifetimePence: 25,
        cashPence: null,
      }
    );

    expect(summary.overall).toEqual({
      usedPence: 40,
      limitPence: 100,
      remainingPence: 60,
    });
    expect(summary.lifetime).toEqual({
      usedPence: 40,
      limitPence: 25,
      remainingPence: -15,
    });
    expect(summary.lifetimeSubscriptionRoomPence).toBe(-15);
  });

  it('treats a flexible withdrawal as a reduction of the amount used', () => {
    const summary = summariseIsaAllowance(
      [
        { isaType: 'cash', amountPence: 500_000 },
        { isaType: 'cash', amountPence: -100_000 },
      ],
      configured
    );

    expect(summary.byType.cash).toBe(400_000);
    expect(summary.overall.usedPence).toBe(400_000);
    expect(summary.overall.remainingPence).toBe(1_600_000);
  });
  it('counts cash and LISA into their own buckets and the overall allowance', () => {
    const summary = summariseIsaAllowance(
      [
        { isaType: 'cash', amountPence: 1_200_000 },
        { isaType: 'lifetime', amountPence: 400_000 },
        { isaType: 'stocks_shares', amountPence: 400_000 },
      ],
      limitsForTaxYear('2027/28')
    );
    expect(summary.cash).toEqual({
      usedPence: 1_200_000,
      limitPence: 1_200_000,
      remainingPence: 0,
    });
    expect(summary.overall.remainingPence).toBe(0);
    expect(summary.lifetime.remainingPence).toBe(0);
    expect(summariseIsaAllowance([], configured).cash).toBeNull();
  });
});
