import { z } from 'zod';
import { addCalendarDays, calendarDaysBetween } from './calendar';
import { accountCategory } from './net-worth';
import { calendarDateSchema, type PennyChallengeConfig, type SavingsAccount } from './savings';

export function pennyChallengeEligible(account: Pick<SavingsAccount, 'type' | 'isaType' | 'isIsa' | 'source' | 'status'> & { archivedAt: string | Date | null }) {
  return accountCategory(account) === 'cash' && !account.isIsa && account.source === 'manual' &&
    account.status === 'active' && account.archivedAt == null;
}

export function pennyChallengeMultiplierForDay(config: PennyChallengeConfig, day: number): number {
  let mult = config.multiplier ?? 1;
  if (config.schedule && config.schedule.length > 0) {
    const sorted = [...config.schedule].sort((a, b) => a.fromDay - b.fromDay);
    for (const step of sorted) {
      if (day >= step.fromDay) mult = step.multiplier;
    }
  }
  return mult;
}

export function pennyChallengeDayAmountPence(config: PennyChallengeConfig, day: number): number {
  return day * config.incrementPence * pennyChallengeMultiplierForDay(config, day);
}

/** Day 1 = increment pence * multiplier(1). No instant/timezone arithmetic. */
export function pennyChallengeSummary(config: PennyChallengeConfig, asOf: string) {
  const endOn = addCalendarDays(config.startOn, config.lengthDays - 1);
  const elapsedDays = Math.max(0, Math.min(config.lengthDays, calendarDaysBetween(config.startOn, asOf) + 1));
  const sum = (n: number) => {
    if (!config.schedule || config.schedule.length === 0) {
      const mult = config.multiplier ?? 1;
      return Number((BigInt(n) * BigInt(n + 1) * BigInt(config.incrementPence) * BigInt(mult)) / 2n);
    }
    let total = 0;
    for (let d = 1; d <= n; d += 1) total += pennyChallengeDayAmountPence(config, d);
    return total;
  };
  return {
    endOn,
    elapsedDays,
    expectedPence: sum(elapsedDays),
    targetPence: sum(config.lengthDays),
    todayPence:
      asOf >= config.startOn && asOf <= endOn ? pennyChallengeDayAmountPence(config, elapsedDays) : 0,
    complete: asOf >= endOn,
  };
}

export function pennyChallengeCatchUp(config: PennyChallengeConfig, processedThrough: string | null, asOf: string) {
  const summary = pennyChallengeSummary(config, asOf);
  const through = asOf < summary.endOn ? asOf : summary.endOn;
  const first = processedThrough && processedThrough >= config.startOn
    ? addCalendarDays(processedThrough, 1) : config.startOn;
  const entries: { date: string; amountPence: number; day: number }[] = [];
  if (!config.enabled || first > through || asOf < config.startOn) return entries;
  for (let date = first; date <= through; date = addCalendarDays(date, 1)) {
    const day = calendarDaysBetween(config.startOn, date) + 1;
    entries.push({ date, day, amountPence: pennyChallengeDayAmountPence(config, day) });
  }
  return entries;
}

export const pennyChallengeCatchUpResponseSchema = z.object({
  checkedOn: calendarDateSchema,
  updates: z.array(z.object({ accountId: z.string(), days: z.number().int().nonnegative(), amountPence: z.number().int().nonnegative() })),
});

export const pennyChallengeSessionSchema = z.object({ hasDailySavers: z.boolean().default(false) });
