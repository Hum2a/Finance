import { z } from 'zod';
import { eachCalendarDate } from './calendar';
import { calendarDateSchema } from './savings';
import type { CreditBalanceSnapshot, CreditCard, CreditEntry, CreditStatement } from './credit';
import type { AccountType, IsaType } from './savings';

/**
 * Every account type falls into one category. Savings maths (net savings,
 * ISA, rate panels, FSCS, forecast, interest) uses `cash` and `investment`
 * only, exactly as before pensions and liabilities existed.
 *
 * Liabilities record the amount owed as a positive balance; the category is
 * what makes them subtract in net worth. Credit cards are not accounts: their
 * debt comes from the credit-card tables.
 */
export const ACCOUNT_CATEGORIES = ['cash', 'investment', 'pension', 'liability'] as const;
export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<AccountCategory, string> = {
  cash: 'Cash',
  investment: 'Investments',
  pension: 'Pensions',
  liability: 'Liabilities',
};

const CATEGORY_BY_TYPE: Record<AccountType, AccountCategory> = {
  regular_saver: 'cash',
  easy_access: 'cash',
  notice: 'cash',
  fixed_term: 'cash',
  cash_isa: 'cash',
  lifetime_isa: 'cash',
  current_account: 'cash',
  other: 'cash',
  stocks_shares_isa: 'investment',
  pension_workplace: 'pension',
  pension_sipp: 'pension',
  loan: 'liability',
  student_loan: 'liability',
  mortgage: 'liability',
  other_liability: 'liability',
};

export const LIABILITY_TYPES = ['loan', 'student_loan', 'mortgage', 'other_liability'] as const satisfies readonly AccountType[];

export function accountCategory(account: AccountType | { type: AccountType; isaType?: IsaType | null }): AccountCategory {
  const type = typeof account === 'string' ? account : account.type;
  const category = CATEGORY_BY_TYPE[type];
  if (category === 'cash' && typeof account !== 'string' && (account.isaType === 'stocks_shares' || account.isaType === 'innovative_finance'))
    return 'investment';
  return category;
}

/** Cash and investments: everything "Net savings" has always counted. */
export function countsAsSavings(account: AccountType | { type: AccountType; isaType?: IsaType | null }): boolean {
  const category = accountCategory(account);
  return category === 'cash' || category === 'investment';
}

export type NetWorth = {
  cashPence: number;
  investmentPence: number;
  pensionPence: number;
  /** Owed on loan, mortgage and other liability accounts. */
  liabilityPence: number;
  /** Net credit-card debt (debt less credit balances). */
  cardDebtPence: number;
  assetsPence: number;
  liabilitiesPence: number;
  netWorthPence: number;
};

/** Cash + investments + pensions − liabilities − card debt. Unknown balances are left out. */
export function netWorth(
  accounts: readonly { type: AccountType; isaType?: IsaType | null; balancePence: number | null }[],
  cardDebtPence = 0,
): NetWorth {
  const totals: Record<AccountCategory, number> = { cash: 0, investment: 0, pension: 0, liability: 0 };
  for (const account of accounts) if (account.balancePence != null) totals[accountCategory(account)] += account.balancePence;
  const assetsPence = totals.cash + totals.investment + totals.pension;
  const liabilitiesPence = totals.liability + cardDebtPence;
  return {
    cashPence: totals.cash,
    investmentPence: totals.investment,
    pensionPence: totals.pension,
    liabilityPence: totals.liability,
    cardDebtPence,
    assetsPence,
    liabilitiesPence,
    netWorthPence: assetsPence - liabilitiesPence,
  };
}

/**
 * A card's balance on every date in [from, to] in one pass. Same rules as
 * `creditBalance`: the latest checkpoint (opening balance, statement or
 * closing balance snapshot; snapshot beats statement beats opening on a tie)
 * on or before the date, plus posted movements after it. Null before the
 * first checkpoint.
 */
export function creditBalanceSeries(
  card: CreditCard,
  entries: readonly CreditEntry[],
  statements: readonly CreditStatement[],
  from: string,
  to: string,
  snapshots: readonly CreditBalanceSnapshot[] = [],
): (number | null)[] {
  const anchors = [
    { statementOn: card.openingRecordedOn, balancePence: card.openingBalancePence, includeDay: card.openingBalanceTiming === 'start_of_day', priority: 0 },
    ...statements.filter((row) => row.cardId === card.id).map((row) => ({ statementOn: row.statementOn, balancePence: row.balancePence, includeDay: false, priority: 1 })),
    ...snapshots.filter((row) => row.cardId === card.id).map((row) => ({ statementOn: row.recordedOn, balancePence: row.balancePence, includeDay: false, priority: 2 })),
  ].sort((left, right) => left.statementOn.localeCompare(right.statementOn) || left.priority - right.priority);
  const posted = entries
    .filter((entry) => entry.cardId === card.id && entry.status === 'posted' && entry.postedOn <= to)
    .sort((left, right) => left.postedOn.localeCompare(right.postedOn));
  const start = anchors[0] && anchors[0].statementOn < from ? anchors[0].statementOn : from;
  let anchorIndex = -1;
  let entryIndex = 0;
  let balance: number | null = null;
  const series: (number | null)[] = [];
  for (const date of eachCalendarDate(start, to)) {
    while (anchors[anchorIndex + 1] && anchors[anchorIndex + 1]!.statementOn <= date) {
      anchorIndex += 1;
      balance = anchors[anchorIndex]!.balancePence;
    }
    const anchor = anchors[anchorIndex];
    while (posted[entryIndex] && posted[entryIndex]!.postedOn <= date) {
      const entry = posted[entryIndex]!;
      if (anchor && balance != null && (entry.postedOn > anchor.statementOn || (anchor.includeDay && entry.postedOn === anchor.statementOn)))
        balance += entry.amountPence;
      entryIndex += 1;
    }
    if (date >= from) series.push(balance);
  }
  return series;
}

export const netWorthPointSchema = z.object({
  date: calendarDateSchema,
  assetsPence: z.number().int().nullable(),
  liabilitiesPence: z.number().int(),
  netWorthPence: z.number().int().nullable(),
});
export const netWorthHistorySchema = z.object({ from: calendarDateSchema, to: calendarDateSchema, points: z.array(netWorthPointSchema) });

export type NetWorthPoint = { date: string; assetsPence: number | null; liabilitiesPence: number; netWorthPence: number | null };

/** Adds per-date asset and liability series into net worth. Assets are null until any balance is known. */
export function combineNetWorth(
  dates: readonly string[],
  assets: readonly (number | null)[],
  liabilities: readonly (number | null)[][],
): NetWorthPoint[] {
  return dates.map((date, index) => {
    const owed = liabilities.reduce((sum, series) => sum + (series[index] ?? 0), 0);
    const assetsPence = assets[index] ?? null;
    return { date, assetsPence, liabilitiesPence: owed, netWorthPence: assetsPence == null ? null : assetsPence - owed };
  });
}
