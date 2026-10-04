import type { IsaType } from './savings';
import { calendarDateSchema, taxYearSchema } from './savings';
import { taxYearEndDate, ukTaxYear } from './tax-year';

/**
 * Confirmed UK ISA subscription limits in integer pence, with history back to
 * the introduction of the Lifetime ISA in 2017/18.
 * Final 2027 regulations confirmed by HMRC, not the earlier consultation:
 * https://www.gov.uk/government/publications/tax-free-savings-newsletter-23/tax-free-savings-newsletter-23-september-2026
 * Existing overall and LISA limits:
 * https://www.gov.uk/individual-savings-accounts
 * https://www.gov.uk/lifetime-isa
 */
export const ISA_LIMITS_BY_TAX_YEAR: Record<string, IsaAllowanceLimits> = {
  '2017/18': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2018/19': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2019/20': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2020/21': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2021/22': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2022/23': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2023/24': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2024/25': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2025/26': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2026/27': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: null,
  },
  '2027/28': {
    overallPence: 2_000_000,
    lifetimePence: 400_000,
    cashPence: 1_200_000,
  },
};

export type IsaAllowanceLimits = {
  overallPence: number;
  lifetimePence: number;
  cashPence: number | null;
};

/** The exemption starts in the tax year in which the saver turns 65.
 * https://www.gov.uk/government/publications/fiscal-events-2026-factsheets/isa-reform-2027-anti-circumvention-rules-factsheet
 * Final regulation 6(1ZA): age at the END of the tax year, not the payment date.
 * https://www.legislation.gov.uk/uksi/2026/1018/made/data.html
 */
export function limitsForTaxYear(
  taxYear: string,
  dateOfBirth: string | null = null
) {
  taxYearSchema.parse(taxYear);
  if (dateOfBirth != null) calendarDateSchema.parse(dateOfBirth);
  const knownYears = Object.keys(ISA_LIMITS_BY_TAX_YEAR).sort();
  const last = knownYears.at(-1)!;
  const known = ISA_LIMITS_BY_TAX_YEAR[taxYear];
  if (!known && taxYear < last)
    throw new Error(`ISA limits are not configured for ${taxYear}.`);
  const limits = known ?? ISA_LIMITS_BY_TAX_YEAR[last]!;
  const end = taxYearEndDate(taxYear);
  const birthdayCutoff = `${Number(end.slice(0, 4)) - 65}${end.slice(4)}`;
  const exempt = dateOfBirth != null && dateOfBirth <= birthdayCutoff;
  return {
    ...limits,
    cashPence: exempt ? null : limits.cashPence,
    assumed: known == null,
    cashLimitAssumesUnder65: limits.cashPence != null && dateOfBirth == null,
  };
}

/** Available history plus the next confirmed year, including later recorded plans. */
export function isaTaxYears(
  openedOn: readonly string[],
  today: string,
  entryDates: readonly string[] = []
) {
  const current = Number(ukTaxYear(today).slice(0, 4));
  const starts = openedOn.map((date) => Number(ukTaxYear(date).slice(0, 4)));
  const first = Math.min(current, ...starts);
  const last = Math.max(
    current,
    ...Object.keys(ISA_LIMITS_BY_TAX_YEAR).map((year) =>
      Number(year.slice(0, 4))
    ),
    ...entryDates.map((date) => Number(ukTaxYear(date).slice(0, 4)))
  );
  return Array.from({ length: last - first + 1 }, (_, index) => {
    const year = last - index;
    return `${year}/${String((year + 1) % 100).padStart(2, '0')}`;
  });
}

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
  cash: AllowanceBucket | null;
  /** Further Lifetime ISA subscriptions still allowed by both limits. */
  lifetimeSubscriptionRoomPence: number;
};

const ISA_TYPE_ORDER = [
  'cash',
  'stocks_shares',
  'lifetime',
  'innovative_finance',
] as const;

/**
 * Sum subscriptions by ISA type. Lifetime ISA payments count toward both limits.
 * `limits` is required so the £20,000 and £4,000 figures stay in config.
 */
export function summariseIsaAllowance(
  subscriptions: readonly IsaSubscription[],
  limits: IsaAllowanceLimits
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

  const overallUsed = ISA_TYPE_ORDER.reduce(
    (sum, type) => sum + byType[type],
    0
  );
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
    cash:
      limits.cashPence == null
        ? null
        : {
            usedPence: byType.cash,
            limitPence: limits.cashPence,
            remainingPence: limits.cashPence - byType.cash,
          },
    lifetimeSubscriptionRoomPence: Math.min(
      overallRemaining,
      lifetimeRemaining
    ),
  };
}
