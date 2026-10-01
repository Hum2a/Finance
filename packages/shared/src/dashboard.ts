import { addCalendarDays, calendarDaysBetween } from './calendar';
import { currentRate, type RateObservation } from './overview';
import type { AccountType } from './savings';

export const MATURITY_WINDOW_DAYS = 90;
export const BONUS_ENDING_DAYS = 60;

export type AllocationSlice = {
  key: string;
  label: string;
  colour: string | null;
  balancePence: number;
};

export type MaturingAccount = {
  id: string;
  name: string;
  providerName: string;
  type: AccountType;
  maturesOn: string;
  daysLeft: number;
};

export type BonusWatch = {
  id: string;
  name: string;
  providerName: string;
  aerBps: number;
  bonusEndsOn: string;
  daysLeft: number;
};

export type AerCandidate = {
  id: string;
  name: string;
  providerName: string;
  aerBps: number;
  balancePence: number;
};

/** Sum balances by key. Null balances are left out. Largest slice first. */
export function allocateBalances(
  rows: readonly {
    key: string;
    label: string;
    colour: string | null;
    balancePence: number | null;
  }[],
): AllocationSlice[] {
  const slices = new Map<string, AllocationSlice>();
  for (const row of rows) {
    if (row.balancePence == null) continue;
    const existing = slices.get(row.key);
    if (existing) {
      existing.balancePence += row.balancePence;
      continue;
    }
    slices.set(row.key, {
      key: row.key,
      label: row.label,
      colour: row.colour,
      balancePence: row.balancePence,
    });
  }
  return [...slices.values()].sort(
    (left, right) => right.balancePence - left.balancePence || left.label.localeCompare(right.label),
  );
}

/** Fixed terms and regular savers maturing from today through the next 90 days. */
export function maturingAccounts(
  rows: readonly {
    id: string;
    name: string;
    providerName: string;
    type: AccountType;
    maturesOn: string | null;
  }[],
  today: string,
  withinDays: number = MATURITY_WINDOW_DAYS,
): MaturingAccount[] {
  const upcoming: MaturingAccount[] = [];
  for (const row of rows) {
    if (row.type !== 'fixed_term' && row.type !== 'regular_saver') continue;
    if (row.maturesOn == null) continue;
    const daysLeft = calendarDaysBetween(today, row.maturesOn);
    if (daysLeft < 0 || daysLeft > withinDays) continue;
    upcoming.push({
      id: row.id,
      name: row.name,
      providerName: row.providerName,
      type: row.type,
      maturesOn: row.maturesOn,
      daysLeft,
    });
  }
  upcoming.sort((left, right) => left.daysLeft - right.daysLeft || left.name.localeCompare(right.name));
  return upcoming;
}

/** Live bonus rates that end within the next 60 days, including today. */
export function bonusEndingSoon(
  accounts: readonly {
    id: string;
    name: string;
    providerName: string;
    rates: readonly RateObservation[];
  }[],
  today: string,
  withinDays: number = BONUS_ENDING_DAYS,
): BonusWatch[] {
  const ending: BonusWatch[] = [];
  for (const account of accounts) {
    const live = currentRate(account.rates, today);
    if (!live?.isBonus || live.bonusEndsOn == null) continue;
    const daysLeft = calendarDaysBetween(today, live.bonusEndsOn);
    if (daysLeft < 0 || daysLeft > withinDays) continue;
    ending.push({
      id: account.id,
      name: account.name,
      providerName: account.providerName,
      aerBps: live.aerBps,
      bonusEndsOn: live.bonusEndsOn,
      daysLeft,
    });
  }
  ending.sort((left, right) => left.daysLeft - right.daysLeft || left.name.localeCompare(right.name));
  return ending;
}

/** Lowest AER accounts that still hold money, as candidates to move from. */
export function lowestAerCandidates(
  accounts: readonly {
    id: string;
    name: string;
    providerName: string;
    aerBps: number | null;
    balancePence: number | null;
  }[],
  limit = 3,
): AerCandidate[] {
  return accounts
    .flatMap((account) => {
      if (account.aerBps == null || account.balancePence == null || account.balancePence <= 0) return [];
      return [
        {
          id: account.id,
          name: account.name,
          providerName: account.providerName,
          aerBps: account.aerBps,
          balancePence: account.balancePence,
        },
      ];
    })
    .sort((left, right) => left.aerBps - right.aerBps || left.name.localeCompare(right.name))
    .slice(0, limit);
}

export function historyRange(today: string, days: number): { from: string; to: string } {
  const span = Math.max(1, days);
  return { from: addCalendarDays(today, -(span - 1)), to: today };
}
