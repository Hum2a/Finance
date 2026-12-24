/**
 * Pure integer-pence cashflow, runway, safe-to-spend, payment-coverage and
 * credit payoff calculations. All outputs label estimates and assumptions.
 */

export type EmergencyRunwayResult = {
  liquidCashPence: number;
  monthlyEssentialPence: number | null;
  /** Whole months rounded down (null if essential spend is missing or <= 0). */
  runwayMonthsWhole: number | null;
  /** One-decimal months approximation for display (null if unavailable). */
  runwayMonthsTenths: number | null;
  estimated: true;
  assumptions: string[];
};

/** PRJ-2105: Emergency-fund runway in months from liquid cash and essential monthly spend. */
export function emergencyFundRunway(input: {
  liquidCashPence: number;
  monthlyEssentialBillsPence: number | null;
  monthlyEssentialSpendingPence: number | null;
}): EmergencyRunwayResult {
  const bills = input.monthlyEssentialBillsPence;
  const spending = input.monthlyEssentialSpendingPence;
  const hasAny = (bills !== null && bills > 0) || (spending !== null && spending > 0);
  const monthlyEssentialPence = hasAny ? (bills ?? 0) + (spending ?? 0) : null;
  if (monthlyEssentialPence === null || monthlyEssentialPence <= 0) {
    return {
      liquidCashPence: input.liquidCashPence,
      monthlyEssentialPence: null,
      runwayMonthsWhole: null,
      runwayMonthsTenths: null,
      estimated: true,
      assumptions: ['Essential monthly bills and spending are missing or zero, so runway cannot be calculated.'],
    };
  }
  const liquid = Math.max(0, input.liquidCashPence);
  const runwayMonthsWhole = Math.floor(liquid / monthlyEssentialPence);
  const tenths = Math.floor((liquid * 10) / monthlyEssentialPence);
  return {
    liquidCashPence: input.liquidCashPence,
    monthlyEssentialPence,
    runwayMonthsWhole,
    runwayMonthsTenths: tenths / 10,
    estimated: true,
    assumptions: [
      'Uses only provided liquid cash balances and monthly essential outflows.',
      'Assumes constant spending with no new income, interest or emergency costs.',
      'Negative liquid balances are floored at 0 months of runway.',
    ],
  };
}

export type SafeToSpendAccountInput = {
  accountId: string;
  name: string;
  balancePence: number | null;
  committedPence: number;
  bufferPence?: number;
};

export type SafeToSpendAccountResult = {
  accountId: string;
  name: string;
  balancePence: number | null;
  committedPence: number;
  bufferPence: number;
  /** Available after committed obligations and optional buffer; null if balance is unknown. */
  safeToSpendPence: number | null;
  shortfallPence: number;
};

/** PRJ-2106: Committed-vs-free cash per account for a chosen window. */
export function safeToSpend(accounts: SafeToSpendAccountInput[]): {
  accounts: SafeToSpendAccountResult[];
  totalSafeToSpendPence: number | null;
  totalCommittedPence: number;
  hasUnknownBalance: boolean;
  estimated: true;
  assumptions: string[];
} {
  let hasUnknownBalance = false;
  let totalCommittedPence = 0;
  let totalSafe = 0;
  const rows: SafeToSpendAccountResult[] = accounts.map((acc) => {
    const bufferPence = Math.max(0, acc.bufferPence ?? 0);
    const committedPence = Math.max(0, acc.committedPence);
    totalCommittedPence += committedPence;
    if (acc.balancePence === null) {
      hasUnknownBalance = true;
      return {
        accountId: acc.accountId,
        name: acc.name,
        balancePence: null,
        committedPence,
        bufferPence,
        safeToSpendPence: null,
        shortfallPence: 0,
      };
    }
    const free = acc.balancePence - committedPence - bufferPence;
    totalSafe += free;
    return {
      accountId: acc.accountId,
      name: acc.name,
      balancePence: acc.balancePence,
      committedPence,
      bufferPence,
      safeToSpendPence: free,
      shortfallPence: free < 0 ? -free : 0,
    };
  });
  return {
    accounts: rows,
    totalSafeToSpendPence: hasUnknownBalance ? null : totalSafe,
    totalCommittedPence,
    hasUnknownBalance,
    estimated: true,
    assumptions: [
      'Derived from latest recorded balance minus committed obligations and optional buffer.',
      'Does not predict unrecorded spending, pending bank authorisations or future income.',
    ],
  };
}

export type ScheduledBillItem = {
  id: string;
  name: string;
  dueOn: string;
  amountPence: number | null;
  fundingAccountId: string | null;
};

export type CoverageAccountResult = {
  accountId: string;
  openingBalancePence: number | null;
  billsDuePence: number;
  hasUnknownBillAmount: boolean;
  projectedBalancePence: number | null;
  covered: boolean | null;
  shortfallPence: number;
  firstShortfallOn: string | null;
  items: { id: string; name: string; dueOn: string; amountPence: number | null; runningBalancePence: number | null }[];
};

/** PRJ-2112: Will each cash account cover scheduled Direct Debits/bills before payday? */
export function paymentCoverageForecast(input: {
  windowEndOn: string;
  accounts: { accountId: string; balancePence: number | null }[];
  bills: ScheduledBillItem[];
}): {
  windowEndOn: string;
  accounts: CoverageAccountResult[];
  unassignedBills: ScheduledBillItem[];
  estimated: true;
  assumptions: string[];
} {
  const inWindow = input.bills
    .filter((b) => b.dueOn <= input.windowEndOn)
    .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : a.id.localeCompare(b.id)));
  const unassignedBills = inWindow.filter((b) => !b.fundingAccountId);
  const byAccount = new Map<string, ScheduledBillItem[]>();
  for (const bill of inWindow) {
    if (!bill.fundingAccountId) continue;
    const list = byAccount.get(bill.fundingAccountId) ?? [];
    list.push(bill);
    byAccount.set(bill.fundingAccountId, list);
  }
  const accounts: CoverageAccountResult[] = input.accounts.map((acc) => {
    const bills = byAccount.get(acc.accountId) ?? [];
    let running = acc.balancePence;
    let billsDuePence = 0;
    let hasUnknownBillAmount = false;
    let firstShortfallOn: string | null = null;
    let maxShortfall = 0;
    const items = bills.map((b) => {
      if (b.amountPence === null) {
        hasUnknownBillAmount = true;
      } else {
        billsDuePence += b.amountPence;
        if (running !== null) {
          running -= b.amountPence;
          if (running < 0) {
            if (firstShortfallOn === null) firstShortfallOn = b.dueOn;
            if (-running > maxShortfall) maxShortfall = -running;
          }
        }
      }
      return { id: b.id, name: b.name, dueOn: b.dueOn, amountPence: b.amountPence, runningBalancePence: running };
    });
    const covered = acc.balancePence === null || hasUnknownBillAmount ? null : maxShortfall === 0;
    return {
      accountId: acc.accountId,
      openingBalancePence: acc.balancePence,
      billsDuePence,
      hasUnknownBillAmount,
      projectedBalancePence: acc.balancePence === null ? null : running,
      covered,
      shortfallPence: maxShortfall,
      firstShortfallOn,
      items,
    };
  });
  return {
    windowEndOn: input.windowEndOn,
    accounts,
    unassignedBills,
    estimated: true,
    assumptions: [
      'Chronological deduction of scheduled bills due on or before the window end date.',
      'Bills with unknown amounts or no funding account are flagged and do not confirm full coverage.',
      'Assumes no other spending, refunds or incoming transfers before the window end date.',
    ],
  };
}

export type CreditDebtCardInput = {
  id: string;
  name: string;
  balancePence: number;
  aprBps: number;
  minimumPaymentPence: number;
};

export type PayoffStrategySummary = {
  strategy: 'avalanche' | 'snowball';
  monthsToPayoff: number | null;
  totalInterestPence: number;
  totalPaidPence: number;
  payoffOrder: string[];
};

const MAX_PAYOFF_MONTHS = 600;

function simulatePayoff(
  cards: CreditDebtCardInput[],
  monthlyBudgetPence: number,
  strategy: 'avalanche' | 'snowball'
): PayoffStrategySummary {
  const state = cards
    .filter((c) => c.balancePence > 0)
    .map((c) => ({ ...c, balance: c.balancePence }));
  if (state.length === 0) {
    return { strategy, monthsToPayoff: 0, totalInterestPence: 0, totalPaidPence: 0, payoffOrder: [] };
  }
  const order = () =>
    [...state]
      .filter((c) => c.balance > 0)
      .sort((a, b) =>
        strategy === 'avalanche'
          ? b.aprBps - a.aprBps || a.balance - b.balance
          : a.balance - b.balance || b.aprBps - a.aprBps
      );
  let totalInterestPence = 0;
  let totalPaidPence = 0;
  const payoffOrder: string[] = [];
  for (let month = 1; month <= MAX_PAYOFF_MONTHS; month += 1) {
    // Monthly interest rounded half-up using BigInt: balance * aprBps / (10000 * 12)
    for (const c of state) {
      if (c.balance <= 0 || c.aprBps <= 0) continue;
      const num = BigInt(c.balance) * BigInt(c.aprBps);
      const interest = Number((num + 60_000n) / 120_000n);
      c.balance += interest;
      totalInterestPence += interest;
    }
    let remainingBudget = monthlyBudgetPence;
    // Pay minimums first.
    for (const c of state) {
      if (c.balance <= 0) continue;
      const minPay = Math.min(c.balance, Math.max(0, c.minimumPaymentPence), remainingBudget);
      c.balance -= minPay;
      remainingBudget -= minPay;
      totalPaidPence += minPay;
      if (c.balance === 0 && !payoffOrder.includes(c.id)) payoffOrder.push(c.id);
    }
    // Allocate surplus by strategy order.
    for (const target of order()) {
      if (remainingBudget <= 0) break;
      const extra = Math.min(target.balance, remainingBudget);
      target.balance -= extra;
      remainingBudget -= extra;
      totalPaidPence += extra;
      if (target.balance === 0 && !payoffOrder.includes(target.id)) payoffOrder.push(target.id);
    }
    if (state.every((c) => c.balance <= 0)) {
      return { strategy, monthsToPayoff: month, totalInterestPence, totalPaidPence, payoffOrder };
    }
  }
  return { strategy, monthsToPayoff: null, totalInterestPence, totalPaidPence, payoffOrder };
}

/** PRJ-2110: Compare avalanche (highest APR first) vs snowball (smallest balance first). */
export function creditPayoffComparison(input: {
  cards: CreditDebtCardInput[];
  monthlyBudgetPence: number;
}): {
  avalanche: PayoffStrategySummary;
  snowball: PayoffStrategySummary;
  interestSavedByAvalanchePence: number;
  estimated: true;
  assumptions: string[];
} {
  const budget = Math.max(0, input.monthlyBudgetPence);
  const avalanche = simulatePayoff(input.cards, budget, 'avalanche');
  const snowball = simulatePayoff(input.cards, budget, 'snowball');
  return {
    avalanche,
    snowball,
    interestSavedByAvalanchePence: snowball.totalInterestPence - avalanche.totalInterestPence,
    estimated: true,
    assumptions: [
      'Uses fixed monthly APR approximation (APR basis points / 12) rounded half-up in integer pence.',
      'Excludes new spending, fees, promotional rate expiries and issuer payment allocation rules.',
      'Stops after 600 months if the monthly budget does not clear the balances.',
    ],
  };
}

/** PRJ-2101: Whole-money cashflow forecast over 30/90/365-day horizons. */
export function wholeMoneyCashflowForecast(input: {
  openingCashPence: number;
  monthlyIncomePence: number;
  monthlyBillsPence: number;
  monthlySpendingPence: number;
  monthlyCardPaymentPence: number;
  monthlyTaxSetAsidePence: number;
  horizonsDays?: number[];
}): {
  monthlyNetPence: number;
  horizons: { days: number; netChangePence: number; closingCashPence: number }[];
  estimated: true;
  assumptions: string[];
} {
  const monthlyOut =
    input.monthlyBillsPence +
    input.monthlySpendingPence +
    input.monthlyCardPaymentPence +
    input.monthlyTaxSetAsidePence;
  const monthlyNetPence = input.monthlyIncomePence - monthlyOut;
  const horizonsDays = input.horizonsDays ?? [30, 90, 365];
  const horizons = horizonsDays.map((days) => {
    // Round half-up using BigInt: monthlyNetPence * days / 30
    const raw = BigInt(monthlyNetPence) * BigInt(days);
    const rounded = raw >= 0n ? Number((raw + 15n) / 30n) : Number((raw - 15n) / 30n);
    return {
      days,
      netChangePence: rounded,
      closingCashPence: input.openingCashPence + rounded,
    };
  });
  return {
    monthlyNetPence,
    horizons,
    estimated: true,
    assumptions: [
      'Linear run-rate forecast scaled proportionally by days/30 in integer pence.',
      'Assumes steady income, bills, spending, card payments and tax set-asides.',
      'Excludes one-off income, irregular annual bills and savings interest.',
    ],
  };
}

/** PRJ-2111: Credit card utilisation summary in basis points (integer math). */
export function creditUtilisationSummary(
  cards: { id: string; name: string; balancePence: number; limitPence: number | null; statementDay?: number | null }[]
): {
  cards: {
    id: string;
    name: string;
    balancePence: number;
    limitPence: number | null;
    utilisationBps: number | null;
    band: 'unknown' | 'low' | 'moderate' | 'high' | 'overlimit';
    payDownTo30Pence: number | null;
  }[];
  totalBalancePence: number;
  totalLimitPence: number | null;
  overallUtilisationBps: number | null;
} {
  let totalBalancePence = 0;
  let totalLimit = 0;
  let hasLimit = false;
  let missingLimit = false;
  const rows = cards.map((card) => {
    const debt = Math.max(0, card.balancePence);
    totalBalancePence += debt;
    if (card.limitPence === null || card.limitPence <= 0) {
      missingLimit = true;
      return { id: card.id, name: card.name, balancePence: card.balancePence, limitPence: card.limitPence, utilisationBps: null, band: 'unknown' as const, payDownTo30Pence: null };
    }
    hasLimit = true;
    totalLimit += card.limitPence;
    const utilisationBps = Number((BigInt(debt) * 10_000n + BigInt(card.limitPence) / 2n) / BigInt(card.limitPence));
    const target30 = Math.floor((card.limitPence * 3) / 10);
    const band =
      utilisationBps > 10_000 ? 'overlimit' as const
        : utilisationBps > 5_000 ? 'high' as const
          : utilisationBps > 3_000 ? 'moderate' as const
            : 'low' as const;
    return {
      id: card.id,
      name: card.name,
      balancePence: card.balancePence,
      limitPence: card.limitPence,
      utilisationBps,
      band,
      payDownTo30Pence: Math.max(0, debt - target30),
    };
  });
  const totalLimitPence = hasLimit && !missingLimit ? totalLimit : null;
  const overallUtilisationBps =
    totalLimitPence !== null && totalLimitPence > 0
      ? Number((BigInt(totalBalancePence) * 10_000n + BigInt(totalLimitPence) / 2n) / BigInt(totalLimitPence))
      : null;
  return { cards: rows, totalBalancePence, totalLimitPence, overallUtilisationBps };
}

/** PRJ-2113: Month-end spending projection and prior-period drift in integer pence. */
export function spendingProjection(input: {
  spentToDatePence: number;
  dayOfMonth: number;
  daysInMonth: number;
  priorMonthSamePointPence?: number | null;
}): {
  spentToDatePence: number;
  projectedMonthEndPence: number | null;
  dailyAveragePence: number | null;
  driftFromPriorPence: number | null;
  driftBps: number | null;
  estimated: true;
  assumptions: string[];
} {
  if (input.dayOfMonth <= 0 || input.daysInMonth <= 0 || input.dayOfMonth > input.daysInMonth) {
    return {
      spentToDatePence: input.spentToDatePence,
      projectedMonthEndPence: null,
      dailyAveragePence: null,
      driftFromPriorPence: null,
      driftBps: null,
      estimated: true,
      assumptions: ['Invalid day-of-month inputs; projection unavailable.'],
    };
  }
  const spent = Math.max(0, input.spentToDatePence);
  const dailyAveragePence = Math.floor(spent / input.dayOfMonth);
  const projectedMonthEndPence = Number(
    (BigInt(spent) * BigInt(input.daysInMonth) + BigInt(Math.floor(input.dayOfMonth / 2))) / BigInt(input.dayOfMonth)
  );
  const prior = input.priorMonthSamePointPence ?? null;
  const driftFromPriorPence = prior !== null ? spent - prior : null;
  const driftBps =
    prior !== null && prior > 0
      ? Number((BigInt(spent - prior) * 10_000n) / BigInt(prior))
      : null;
  return {
    spentToDatePence: spent,
    projectedMonthEndPence,
    dailyAveragePence,
    driftFromPriorPence,
    driftBps,
    estimated: true,
    assumptions: [
      'Linear pace projection from month-to-date spending.',
      'Does not separate lump-sum bills from discretionary spending.',
    ],
  };
}

/** PRJ-2121: Client concentration risk from paid invoice totals (HHI + top share in bps). */
export function clientConcentration(
  invoices: { clientId: string; amountPence: number }[]
): {
  totalPence: number;
  clientCount: number;
  topClientId: string | null;
  topClientShareBps: number | null;
  hhi: number | null;
  risk: 'none' | 'diversified' | 'moderate' | 'concentrated';
} {
  const byClient = new Map<string, number>();
  let totalPence = 0;
  for (const inv of invoices) {
    if (inv.amountPence <= 0) continue;
    totalPence += inv.amountPence;
    byClient.set(inv.clientId, (byClient.get(inv.clientId) ?? 0) + inv.amountPence);
  }
  if (totalPence === 0 || byClient.size === 0) {
    return { totalPence: 0, clientCount: 0, topClientId: null, topClientShareBps: null, hhi: null, risk: 'none' };
  }
  let topClientId: string | null = null;
  let topAmount = 0;
  let hhi = 0;
  for (const [clientId, amount] of byClient.entries()) {
    if (amount > topAmount) {
      topAmount = amount;
      topClientId = clientId;
    }
    const sharePct = (amount * 100) / totalPence;
    hhi += Math.round(sharePct * sharePct);
  }
  const topClientShareBps = Number((BigInt(topAmount) * 10_000n + BigInt(totalPence) / 2n) / BigInt(totalPence));
  const risk =
    topClientShareBps >= 5_000 ? 'concentrated' : topClientShareBps >= 3_000 ? 'moderate' : 'diversified';
  return { totalPence, clientCount: byClient.size, topClientId, topClientShareBps, hhi, risk };
}
