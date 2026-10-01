import { addCalendarDays, addCalendarMonths, daysInCalendarMonth } from './calendar';
import { currentAerBps, type RateObservation } from './overview';

/** A regular saver's usual term. The panel shows months elapsed against this. */
export const REGULAR_SAVER_TERM_MONTHS = 12;

/** Warn once today is after the deposit day plus this many calendar days. */
export const DEPOSIT_GRACE_DAYS = 3;

export type SaverDeposit = {
  contributedOn: string;
  amountPence: number;
};

export type RegularSaverSummary = {
  monthsElapsed: number;
  termMonths: number;
  depositsMade: number;
  depositsExpected: number;
  projectedInterestPence: number;
  depositLate: boolean;
};

/**
 * Monthly compound factor for an AER in basis points.
 * 525 basis points is 5.25% AER. The factor is zero when the rate is zero.
 */
export function monthlyFactorFromAerBps(aerBps: number): number {
  if (aerBps <= 0) return 0;
  return (1 + aerBps / 10_000) ** (1 / 12) - 1;
}

/**
 * Interest, in pence, from monthly compounding through `maturesOn`.
 * Each deposit compounds on the monthly anniversary of its own date.
 * The anniversary uses the rate in force that day. Interest is rounded to
 * the nearest pence at each step. A partial final month earns nothing.
 * `planned` deposits are future amounts assumed to arrive on those dates.
 */
export function projectRegularSaverInterest(input: {
  maturesOn: string;
  deposits: readonly SaverDeposit[];
  rates: readonly RateObservation[];
  planned?: readonly SaverDeposit[];
}): number {
  const deposits = [...input.deposits, ...(input.planned ?? [])];
  let interest = 0;
  for (const deposit of deposits) {
    if (deposit.amountPence <= 0 || deposit.contributedOn > input.maturesOn) continue;
    interest += interestOnDeposit(deposit.amountPence, deposit.contributedOn, input.maturesOn, input.rates);
  }
  return interest;
}

/**
 * Regular saver progress and the interest it is projected to earn by maturity.
 * Past contributions keep their real dates. Months still ahead, with no
 * contribution yet, are assumed to receive `monthlyLimitPence` on the deposit day.
 */
export function summariseRegularSaver(input: {
  today: string;
  openedOn: string;
  maturesOn: string | null;
  depositDay: number | null;
  monthlyLimitPence: number | null;
  deposits: readonly SaverDeposit[];
  rates: readonly RateObservation[];
}): RegularSaverSummary {
  const maturity = input.maturesOn ?? addCalendarMonths(input.openedOn, REGULAR_SAVER_TERM_MONTHS);
  const schedule =
    input.depositDay == null ? [] : scheduledDepositDates(input.openedOn, input.depositDay, REGULAR_SAVER_TERM_MONTHS);
  const positive = input.deposits.filter((deposit) => deposit.amountPence > 0 && deposit.contributedOn <= input.today);
  const madeMonths = new Set(
    positive
      .filter((deposit) => deposit.contributedOn >= input.openedOn && deposit.contributedOn <= maturity)
      .map((deposit) => deposit.contributedOn.slice(0, 7)),
  );
  const expectedDates = schedule.filter((date) => date <= input.today && date <= maturity);
  const planned = plannedDeposits({
    today: input.today,
    maturity,
    monthlyLimitPence: input.monthlyLimitPence,
    schedule,
    madeMonths,
  });

  return {
    monthsElapsed: monthsElapsed(input.openedOn, input.today > maturity ? maturity : input.today),
    termMonths: REGULAR_SAVER_TERM_MONTHS,
    depositsMade: madeMonths.size,
    depositsExpected: expectedDates.length,
    projectedInterestPence: projectRegularSaverInterest({
      maturesOn: maturity,
      deposits: input.deposits,
      rates: input.rates,
      planned,
    }),
    depositLate: depositIsLate({
      today: input.today,
      openedOn: input.openedOn,
      maturity,
      depositDay: input.depositDay,
      schedule,
      madeMonths,
    }),
  };
}

/** Twelve deposit days on or after `openedOn`, clamped to short months. */
export function scheduledDepositDates(openedOn: string, depositDay: number, count: number): string[] {
  const dates: string[] = [];
  let year = Number(openedOn.slice(0, 4));
  let month = Number(openedOn.slice(5, 7));
  const first = depositDate(year, month, depositDay);
  if (first < openedOn) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  while (dates.length < count) {
    dates.push(depositDate(year, month, depositDay));
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return dates;
}

function plannedDeposits(input: {
  today: string;
  maturity: string;
  monthlyLimitPence: number | null;
  schedule: readonly string[];
  madeMonths: ReadonlySet<string>;
}): SaverDeposit[] {
  const amount = input.monthlyLimitPence;
  if (amount == null || amount <= 0) return [];
  return input.schedule.flatMap((date) => {
    if (date <= input.today || date > input.maturity) return [];
    if (input.madeMonths.has(date.slice(0, 7))) return [];
    return [{ contributedOn: date, amountPence: amount }];
  });
}

function depositIsLate(input: {
  today: string;
  openedOn: string;
  maturity: string;
  depositDay: number | null;
  schedule: readonly string[];
  madeMonths: ReadonlySet<string>;
}): boolean {
  if (input.depositDay == null || input.today < input.openedOn) return false;
  if (input.today.slice(0, 7) > input.maturity.slice(0, 7)) return false;
  const month = input.today.slice(0, 7);
  if (!input.schedule.some((date) => date.slice(0, 7) === month)) return false;
  if (input.madeMonths.has(month)) return false;
  const depositDate = `${month}-${String(Math.min(input.depositDay, daysInCalendarMonth(input.today))).padStart(2, '0')}`;
  return input.today > addCalendarDays(depositDate, DEPOSIT_GRACE_DAYS);
}

function monthsElapsed(openedOn: string, today: string): number {
  if (today < openedOn) return 0;
  const whole = wholeMonthsBetween(openedOn, today);
  return Math.min(REGULAR_SAVER_TERM_MONTHS, whole + 1);
}

function wholeMonthsBetween(from: string, to: string): number {
  const fromYear = Number(from.slice(0, 4));
  const fromMonth = Number(from.slice(5, 7));
  const fromDay = Number(from.slice(8, 10));
  const toYear = Number(to.slice(0, 4));
  const toMonth = Number(to.slice(5, 7));
  const toDay = Number(to.slice(8, 10));
  let months = (toYear - fromYear) * 12 + (toMonth - fromMonth);
  if (toDay < fromDay) months -= 1;
  return Math.max(0, months);
}

function depositDate(year: number, month: number, depositDay: number): string {
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
  const day = Math.min(depositDay, daysInCalendarMonth(iso));
  return `${iso.slice(0, 8)}${String(day).padStart(2, '0')}`;
}

function interestOnDeposit(
  amountPence: number,
  contributedOn: string,
  maturesOn: string,
  rates: readonly RateObservation[],
): number {
  let balance = amountPence;
  for (let step = 1; step <= 600; step += 1) {
    const anniversary = addCalendarMonths(contributedOn, step);
    if (anniversary > maturesOn) break;
    const factor = monthlyFactorFromAerBps(currentAerBps(rates, anniversary) ?? 0);
    balance += Math.round(balance * factor);
  }
  return balance - amountPence;
}
