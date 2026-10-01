import type { IsaType } from './savings';

/**
 * UK ISA subscription limits in pence.
 * Overall £20,000. Lifetime ISA £4,000, which also counts toward the overall limit.
 */
export const ISA_ALLOWANCE_PENCE = {
  overall: 2_000_000,
  lifetime: 400_000,
} as const;

export type IsaAllowanceLimits = {
  overallPence: number;
  lifetimePence: number;
};

export type IsaSubscription = {
  isaType: IsaType;
  amountPence: number;
};

export type AllowanceBucket = {
  usedPence: number;
  limitPence: number;
  remainingPence: number;
};

export type IsaAllowanceSummary = {
  byType: Record<IsaType, number>;
  overall: AllowanceBucket;
  lifetime: AllowanceBucket;
  /** Further Lifetime ISA subscriptions still allowed by both limits. */
  lifetimeSubscriptionRoomPence: number;
};

const ISA_TYPE_ORDER = ['cash', 'stocks_shares', 'lifetime', 'innovative_finance'] as const;

/**
 * Sum subscriptions by ISA type. Lifetime ISA payments count toward both limits.
 * `limits` is required so the £20,000 and £4,000 figures stay in config.
 */
export function summariseIsaAllowance(
  subscriptions: readonly IsaSubscription[],
  limits: IsaAllowanceLimits,
): IsaAllowanceSummary {
  const byType: Record<IsaType, number> = {
    cash: 0,
    stocks_shares: 0,
    lifetime: 0,
    innovative_finance: 0,
  };
  for (const row of subscriptions) {
    byType[row.isaType] += row.amountPence;
  }

  const overallUsed = ISA_TYPE_ORDER.reduce((sum, type) => sum + byType[type], 0);
  const lifetimeUsed = byType.lifetime;
  const overallRemaining = limits.overallPence - overallUsed;
  const lifetimeRemaining = limits.lifetimePence - lifetimeUsed;

  return {
    byType,
    overall: {
      usedPence: overallUsed,
      limitPence: limits.overallPence,
      remainingPence: overallRemaining,
    },
    lifetime: {
      usedPence: lifetimeUsed,
      limitPence: limits.lifetimePence,
      remainingPence: lifetimeRemaining,
    },
    lifetimeSubscriptionRoomPence: Math.min(overallRemaining, lifetimeRemaining),
  };
}
