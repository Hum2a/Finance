import { describe, expect, it } from 'vitest';
import { addCalendarMonths } from './calendar';
import {
  monthlyFactorFromAerBps,
  projectRegularSaverInterest,
  scheduledDepositDates,
  summariseRegularSaver,
  type SaverDeposit,
} from './interest';
import type { RateObservation } from './overview';

const standard = (aerBps: number, effectiveFrom = '2020-01-01'): RateObservation => ({
  aerBps,
  effectiveFrom,
  isBonus: false,
  bonusEndsOn: null,
});

describe('projectRegularSaverInterest', () => {
  it('earns nothing at a zero rate, with no deposits, or when nothing compounds before maturity', () => {
    expect(
      projectRegularSaverInterest({
        maturesOn: '2027-01-01',
        deposits: [{ contributedOn: '2026-01-01', amountPence: 25_000 }],
        rates: [standard(0)],
      }),
    ).toBe(0);
    expect(
      projectRegularSaverInterest({
        maturesOn: '2027-01-01',
        deposits: [],
        rates: [standard(650)],
      }),
    ).toBe(0);
    expect(
      projectRegularSaverInterest({
        maturesOn: '2026-06-01',
        deposits: [{ contributedOn: '2026-07-01', amountPence: 25_000 }],
        rates: [standard(650)],
      }),
    ).toBe(0);
    expect(
      projectRegularSaverInterest({
        maturesOn: '2026-01-01',
        deposits: [{ contributedOn: '2026-01-01', amountPence: 25_000 }],
        rates: [standard(650)],
      }),
    ).toBe(0);
  });

  it('ignores withdrawals and compounds each deposit on its own anniversary', () => {
    const rates = [standard(650)];
    const year = projectRegularSaverInterest({
      maturesOn: '2027-01-01',
      deposits: [{ contributedOn: '2026-01-01', amountPence: 25_000 }],
      rates,
    });
    expect(year).toBe(compounded(25_000, 650, 12));
    expect(year).toBeGreaterThan(0);
    const first = projectRegularSaverInterest({
      maturesOn: '2027-03-15',
      deposits: [{ contributedOn: '2026-01-01', amountPence: 25_000 }],
      rates,
    });
    const second = projectRegularSaverInterest({
      maturesOn: '2027-03-15',
      deposits: [{ contributedOn: '2026-03-15', amountPence: 10_000 }],
      rates,
    });
    expect(
      projectRegularSaverInterest({
        maturesOn: '2027-03-15',
        deposits: [
          { contributedOn: '2026-01-01', amountPence: 25_000 },
          { contributedOn: '2026-03-15', amountPence: 10_000 },
          { contributedOn: '2026-02-01', amountPence: -5_000 },
        ],
        rates,
      }),
    ).toBe(first + second);
  });

  it('uses the rate in force on the anniversary, not the rate on the deposit date', () => {
    const rates: RateObservation[] = [
      standard(0, '2026-01-01'),
      standard(1_200, '2026-02-01'),
    ];
    expect(
      projectRegularSaverInterest({
        maturesOn: '2026-03-01',
        deposits: [{ contributedOn: '2026-01-01', amountPence: 10_000 }],
        rates,
      }),
    ).toBe(compounded(10_000, 1_200, 2));

    const bonusEndsBeforeAnniversary: RateObservation[] = [
      standard(100, '2026-01-01'),
      { aerBps: 1_000, effectiveFrom: '2026-01-01', isBonus: true, bonusEndsOn: '2026-01-15' },
    ];
    expect(
      projectRegularSaverInterest({
        maturesOn: '2026-02-01',
        deposits: [{ contributedOn: '2026-01-01', amountPence: 10_000 }],
        rates: bonusEndsBeforeAnniversary,
      }),
    ).toBe(compounded(10_000, 100, 1));
  });

  it('clamps a 31st deposit onto the end of February and still compounds in March', () => {
    const twoSteps = projectRegularSaverInterest({
      maturesOn: '2026-03-31',
      deposits: [{ contributedOn: '2026-01-31', amountPence: 100_000 }],
      rates: [standard(500)],
    });
    expect(addCalendarMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(twoSteps).toBe(compounded(100_000, 500, 2));
    expect(twoSteps).not.toBe(compounded(100_000, 500, 1));
  });

  it('includes planned future deposits and leaves past gaps unfilled', () => {
    const actual = projectRegularSaverInterest({
      maturesOn: '2026-04-01',
      deposits: [{ contributedOn: '2026-01-01', amountPence: 25_000 }],
      rates: [standard(650)],
    });
    const withPlan = projectRegularSaverInterest({
      maturesOn: '2026-04-01',
      deposits: [{ contributedOn: '2026-01-01', amountPence: 25_000 }],
      planned: [{ contributedOn: '2026-03-01', amountPence: 25_000 }],
      rates: [standard(650)],
    });
    expect(withPlan).toBeGreaterThan(actual);
  });
});

describe('summariseRegularSaver', () => {
  const rates = [standard(650)];

  it('counts the opening month and caps the term at 12', () => {
    expect(summary('2026-01-15', '2026-01-15').monthsElapsed).toBe(1);
    expect(summary('2026-01-15', '2026-02-14').monthsElapsed).toBe(1);
    expect(summary('2026-01-15', '2026-02-15').monthsElapsed).toBe(2);
    expect(summary('2026-01-15', '2028-01-15').monthsElapsed).toBe(12);
    expect(summary('2026-06-01', '2026-05-01').monthsElapsed).toBe(0);
  });

  it('counts distinct deposit months against the schedule', () => {
    const deposits: SaverDeposit[] = [
      { contributedOn: '2026-01-02', amountPence: 25_000 },
      { contributedOn: '2026-01-20', amountPence: 1_000 },
      { contributedOn: '2026-02-01', amountPence: 25_000 },
    ];
    const result = summariseRegularSaver({
      today: '2026-03-01',
      openedOn: '2026-01-01',
      maturesOn: '2027-01-01',
      depositDay: 1,
      monthlyLimitPence: 25_000,
      deposits,
      rates,
    });
    expect(result.depositsMade).toBe(2);
    expect(result.depositsExpected).toBe(3);
    expect(scheduledDepositDates('2026-01-01', 1, 12)[0]).toBe('2026-01-01');
    expect(scheduledDepositDates('2026-01-15', 1, 1)).toEqual(['2026-02-01']);
  });

  it('warns the day after the deposit day plus three days, and clears once logged', () => {
    const base = {
      openedOn: '2026-10-01',
      maturesOn: '2027-10-01',
      depositDay: 1,
      monthlyLimitPence: 25_000,
      deposits: [] as SaverDeposit[],
      rates,
    };
    expect(summariseRegularSaver({ ...base, today: '2026-10-04' }).depositLate).toBe(false);
    expect(summariseRegularSaver({ ...base, today: '2026-10-05' }).depositLate).toBe(true);
    expect(
      summariseRegularSaver({
        ...base,
        today: '2026-10-05',
        deposits: [{ contributedOn: '2026-10-02', amountPence: 25_000 }],
      }).depositLate,
    ).toBe(false);
  });

  it('projects interest from later months that have not been deposited yet', () => {
    const input = {
      today: '2026-01-15',
      openedOn: '2026-01-01',
      maturesOn: '2026-04-01',
      depositDay: 1,
      monthlyLimitPence: 25_000,
      deposits: [{ contributedOn: '2026-01-01', amountPence: 25_000 }],
      rates,
    };
    const withFuture = summariseRegularSaver(input).projectedInterestPence;
    const actualOnly = projectRegularSaverInterest({
      maturesOn: '2026-04-01',
      deposits: input.deposits,
      rates,
    });
    expect(withFuture).toBeGreaterThan(actualOnly);
  });

  function summary(openedOn: string, today: string) {
    return summariseRegularSaver({
      today,
      openedOn,
      maturesOn: '2027-01-15',
      depositDay: 1,
      monthlyLimitPence: null,
      deposits: [],
      rates,
    });
  }
});

/** Independent month-by-month rounding, so a change of compounding schedule fails the test. */
function compounded(principal: number, aerBps: number, months: number): number {
  const factor = monthlyFactorFromAerBps(aerBps);
  let balance = principal;
  for (let step = 0; step < months; step += 1) balance += Math.round(balance * factor);
  return balance - principal;
}
