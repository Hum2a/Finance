import { calendarDaysBetween, daysInCalendarMonth } from './calendar';
import type { AccountType } from './savings';

export type DepositStatus = 'deposited' | 'not_yet' | 'missed';

export type RateObservation = {
  aerBps: number;
  effectiveFrom: string;
  isBonus: boolean;
  bonusEndsOn: string | null;
};

export type AccountOverviewFigures = {
  latestBalancePence: number | null;
  latestRecordedOn: string | null;
  previousBalancePence: number | null;
  previousRecordedOn: string | null;
  deltaPence: number | null;
  aerBps: number | null;
  daysToMaturity: number | null;
  regularSaverDeposit: DepositStatus | null;
};

/**
 * The deposit day itself is still `not_yet`. `missed` starts the following day.
 * A deposit day past the end of a short month lands on the last day of that month.
 */
/** No snapshot, or the last one is `staleAfterDays` (default 30) or more calendar days before `today`. */
export function isBalanceStale(recordedOn: string | null, today: string, staleAfterDays = 30): boolean {
  if (recordedOn == null) return true;
  return calendarDaysBetween(recordedOn, today) >= staleAfterDays;
}

export function regularSaverDepositStatus(input: {
  today: string;
  depositDay: number | null;
  contributionDates: readonly string[];
}): DepositStatus {
  const month = input.today.slice(0, 7);
  if (input.contributionDates.some((date) => date.slice(0, 7) === month)) return 'deposited';
  if (input.depositDay == null) return 'not_yet';
  const todayDay = Number(input.today.slice(8, 10));
  const effectiveDay = Math.min(input.depositDay, daysInCalendarMonth(input.today));
  if (todayDay <= effectiveDay) return 'not_yet';
  return 'missed';
}

/** Latest rate whose start date has arrived. An ended bonus is ignored. A bonus still applies on `bonusEndsOn`. */
export function currentRate(rates: readonly RateObservation[], today: string): RateObservation | null {
  const eligible = rates.filter((rate) => {
    if (rate.effectiveFrom > today) return false;
    if (rate.isBonus && rate.bonusEndsOn != null && rate.bonusEndsOn < today) return false;
    return true;
  });
  eligible.sort((left, right) => {
    if (left.effectiveFrom !== right.effectiveFrom) {
      return left.effectiveFrom < right.effectiveFrom ? 1 : -1;
    }
    return Number(right.isBonus) - Number(left.isBonus);
  });
  return eligible[0] ?? null;
}

export function currentAerBps(rates: readonly RateObservation[], today: string): number | null {
  return currentRate(rates, today)?.aerBps ?? null;
}

export function accountOverviewFigures(input: {
  today: string;
  type: AccountType;
  maturesOn: string | null;
  depositDay: number | null;
  snapshots: readonly { recordedOn: string; balancePence: number }[];
  rates: readonly RateObservation[];
  contributionDates: readonly string[];
}): AccountOverviewFigures {
  const byDay = new Map<string, number>();
  for (const row of input.snapshots) if (row.recordedOn <= input.today) byDay.set(row.recordedOn, row.balancePence);
  const days = [...byDay.entries()].sort((left, right) => (left[0] < right[0] ? -1 : 1));
  const latest = days.at(-1);
  const previous = days.at(-2);

  return {
    latestBalancePence: latest?.[1] ?? null,
    latestRecordedOn: latest?.[0] ?? null,
    previousBalancePence: previous?.[1] ?? null,
    previousRecordedOn: previous?.[0] ?? null,
    deltaPence: latest && previous ? latest[1] - previous[1] : null,
    aerBps: currentAerBps(input.rates, input.today),
    daysToMaturity: input.maturesOn == null ? null : calendarDaysBetween(input.today, input.maturesOn),
    regularSaverDeposit:
      input.type === 'regular_saver'
        ? regularSaverDepositStatus({
            today: input.today,
            depositDay: input.depositDay,
            contributionDates: input.contributionDates,
          })
        : null,
  };
}
