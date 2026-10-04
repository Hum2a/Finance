import { describe, expect, it } from 'vitest';
import { pennyChallengeCatchUp, pennyChallengeEligible, pennyChallengeSummary } from './penny-challenge';
import { pennyChallengeConfigSchema, pennyChallengeSchema } from './savings';
import { londonDate } from './tax-year';

const config = { enabled: true, startOn: '2026-01-01', lengthDays: 365 as const, incrementPence: 1, openingBalancePence: 0 };
describe('daily 1p challenge calculations', () => {
  it('matches the reference calculator for 364/365 days and integer multipliers', () => {
    expect(pennyChallengeSummary(config, '2027-01-01').targetPence).toBe(66795);
    expect(pennyChallengeSummary({ ...config, lengthDays: 364 }, '2026-12-31')).toMatchObject({ targetPence: 66430, endOn: '2026-12-30', todayPence: 0 });
    expect(pennyChallengeSummary({ ...config, incrementPence: 2 }, '2026-01-10')).toMatchObject({ expectedPence: 110, todayPence: 20 });
  });
  it('catches up only the missing days, including today, and stops at the end', () => {
    expect(pennyChallengeCatchUp(config, '2026-01-03', '2026-01-05')).toEqual([
      { date: '2026-01-04', day: 4, amountPence: 4 }, { date: '2026-01-05', day: 5, amountPence: 5 },
    ]);
    expect(pennyChallengeCatchUp(config, '2026-01-05', '2026-01-05')).toEqual([]);
    expect(pennyChallengeCatchUp(config, '2026-12-30', '2027-03-01')).toEqual([{ date: '2026-12-31', day: 365, amountPence: 365 }]);
  });
  it('does not post before the start, while paused, or after completion', () => {
    expect(pennyChallengeCatchUp(config, null, '2025-12-31')).toEqual([]);
    expect(pennyChallengeCatchUp({ ...config, enabled: false }, null, '2026-01-10')).toEqual([]);
    expect(pennyChallengeCatchUp(config, '2026-12-31', '2027-10-04')).toEqual([]);
    expect(pennyChallengeSummary(config, '2025-12-31').elapsedDays).toBe(0);
  });
  it('uses calendar days across leap days, DST and the London midnight boundary', () => {
    expect(pennyChallengeCatchUp({ ...config, startOn: '2028-02-28' }, null, '2028-03-01').map((entry) => entry.date)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
    expect(pennyChallengeCatchUp({ ...config, startOn: '2026-03-28' }, null, '2026-03-30').map((entry) => entry.amountPence)).toEqual([1, 2, 3]);
    expect(pennyChallengeSummary(config, londonDate(new Date('2026-07-01T23:30:00Z'))).todayPence).toBe(183);
  });
  it('rejects fractional money, invalid dates/lengths and client-controlled cursors', () => {
    for (const patch of [{ incrementPence: 1.5 }, { incrementPence: 0 }, { startOn: '2026-02-30' }, { lengthDays: 366 }, { processedThrough: '2026-10-04' }])
      expect(pennyChallengeConfigSchema.safeParse({ ...config, ...patch }).success).toBe(false);
    expect(pennyChallengeSchema.safeParse({ ...config, processedThrough: '2027-01-01' }).success).toBe(false);
  });
  it('keeps ISA, investment, liability, API, archived and inactive accounts ineligible', () => {
    const account = { type: 'easy_access' as const, isIsa: false, isaType: null, source: 'manual' as const, status: 'active' as const, archivedAt: null };
    expect(pennyChallengeEligible(account)).toBe(true);
    expect(pennyChallengeEligible({ ...account, isIsa: true, isaType: 'cash' })).toBe(false);
    expect(pennyChallengeEligible({ ...account, type: 'pension_sipp' })).toBe(false);
    expect(pennyChallengeEligible({ ...account, type: 'loan' })).toBe(false);
    expect(pennyChallengeEligible({ ...account, source: 'api' })).toBe(false);
    expect(pennyChallengeEligible({ ...account, status: 'matured' })).toBe(false);
    expect(pennyChallengeEligible({ ...account, archivedAt: '2026-10-04T00:00:00Z' })).toBe(false);
  });
});
