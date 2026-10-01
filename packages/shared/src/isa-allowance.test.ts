import { describe, expect, it } from 'vitest';
import { ISA_ALLOWANCE_PENCE, summariseIsaAllowance } from './isa-allowance';

const configured = {
  overallPence: ISA_ALLOWANCE_PENCE.overall,
  lifetimePence: ISA_ALLOWANCE_PENCE.lifetime,
};

describe('ISA allowance config', () => {
  it('stores the £20,000 overall limit and the £4,000 Lifetime ISA limit in pence', () => {
    expect(ISA_ALLOWANCE_PENCE.overall).toBe(2_000_000);
    expect(ISA_ALLOWANCE_PENCE.lifetime).toBe(400_000);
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
      configured,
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
      configured,
    );

    expect(summary.overall.remainingPence).toBe(100_000);
    expect(summary.lifetime.remainingPence).toBe(300_000);
    expect(summary.lifetimeSubscriptionRoomPence).toBe(100_000);
  });

  it('uses the limits it is given', () => {
    const summary = summariseIsaAllowance([{ isaType: 'lifetime', amountPence: 40 }], {
      overallPence: 100,
      lifetimePence: 25,
    });

    expect(summary.overall).toEqual({ usedPence: 40, limitPence: 100, remainingPence: 60 });
    expect(summary.lifetime).toEqual({ usedPence: 40, limitPence: 25, remainingPence: -15 });
    expect(summary.lifetimeSubscriptionRoomPence).toBe(-15);
  });

  it('treats a flexible withdrawal as a reduction of the amount used', () => {
    const summary = summariseIsaAllowance(
      [
        { isaType: 'cash', amountPence: 500_000 },
        { isaType: 'cash', amountPence: -100_000 },
      ],
      configured,
    );

    expect(summary.byType.cash).toBe(400_000);
    expect(summary.overall.usedPence).toBe(400_000);
    expect(summary.overall.remainingPence).toBe(1_600_000);
  });
});
