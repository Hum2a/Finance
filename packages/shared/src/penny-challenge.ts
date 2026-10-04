import { z } from 'zod';
import { addCalendarDays, calendarDaysBetween } from './calendar';
import { accountCategory } from './net-worth';
import { calendarDateSchema, type PennyChallengeConfig, type SavingsAccount } from './savings';

export function pennyChallengeEligible(account: Pick<SavingsAccount, 'type' | 'isaType' | 'isIsa' | 'source' | 'status'> & { archivedAt: string | Date | null }) {
  return accountCategory(account) === 'cash' && !account.isIsa && account.source === 'manual' &&
    account.status === 'active' && account.archivedAt == null;
}

/** Day 1 = increment pence, day 2 = twice the increment. No instant/timezone arithmetic. */
export function pennyChallengeSummary(config: PennyChallengeConfig, asOf: string) {
  const endOn = addCalendarDays(config.startOn, config.lengthDays - 1);
  const elapsedDays = Math.max(0, Math.min(config.lengthDays, calendarDaysBetween(config.startOn, asOf) + 1));
  const sum = (n: number) => Number(BigInt(n) * BigInt(n + 1) * BigInt(config.incrementPence) / 2n);
  return {
    endOn,
    elapsedDays,
    expectedPence: sum(elapsedDays),
    targetPence: sum(config.lengthDays),
    todayPence: asOf >= config.startOn && asOf <= endOn ? elapsedDays * config.incrementPence : 0,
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
    entries.push({ date, day, amountPence: day * config.incrementPence });
  }
  return entries;
}

export const pennyChallengeCatchUpResponseSchema = z.object({
  checkedOn: calendarDateSchema,
  updates: z.array(z.object({ accountId: z.string(), days: z.number().int().nonnegative(), amountPence: z.number().int().nonnegative() })),
});

export const pennyChallengeSessionSchema = z.object({ hasDailySavers: z.boolean().default(false) });
