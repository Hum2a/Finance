import { describe, expect, it } from 'vitest';
import { needsConfirmation, quickUpdateQueue, quickUpdateTotals } from './quick-update';

const today = '2026-10-02';

function row(id: string, latestRecordedOn: string | null, patch: Record<string, unknown> = {}, balance: number | null = 100_000) {
  return {
    account: {
      id,
      name: id,
      type: 'easy_access' as const,
      isaType: null,
      status: 'active' as const,
      archivedAt: null,
      sortOrder: 0,
      staleAfterDays: 30,
      ...patch,
    },
    latestRecordedOn,
    latestBalancePence: balance,
  } as never;
}

describe('quickUpdateQueue', () => {
  it('picks stale or older-than-N-days balances, never-updated first, then oldest', () => {
    const queue = quickUpdateQueue(
      [
        row('fresh', '2026-10-01'),
        row('week', '2026-09-24'),
        row('month', '2026-08-01'),
        row('never', null),
        row('archived', null, { archivedAt: '2026-01-01T00:00:00.000Z' }),
        row('matured', null, { status: 'matured' }),
      ],
      today,
    );
    expect(queue.map((item: { account: { id: string } }) => item.account.id)).toEqual(['never', 'month', 'week']);
  });

  it('honours the setting, a per-account stale threshold, and include-all', () => {
    const rows = [row('pension', '2026-08-01', { staleAfterDays: 90 }), row('fresh', '2026-10-01', { sortOrder: 1 })];
    expect(quickUpdateQueue(rows, today, { olderThanDays: 90 }).map((item: { account: { id: string } }) => item.account.id)).toEqual([]);
    expect(quickUpdateQueue(rows, today, { includeAll: true })).toHaveLength(2);
  });
});

describe('needsConfirmation', () => {
  it('asks about changes over 20% or a falling regular saver', () => {
    expect(needsConfirmation(100_000, 120_000, 'easy_access')).toBe(false);
    expect(needsConfirmation(100_000, 120_001, 'easy_access')).toBe(true);
    expect(needsConfirmation(100_000, 79_999, 'easy_access')).toBe(true);
    expect(needsConfirmation(100_000, 99_000, 'regular_saver')).toBe(true);
    expect(needsConfirmation(100_000, 99_000, 'easy_access')).toBe(false);
    expect(needsConfirmation(null, 5, 'easy_access')).toBe(false);
  });
});

describe('quickUpdateTotals', () => {
  it('compares net savings before and after, leaving out liabilities', () => {
    const rows = [row('a', today, {}, 100_000), row('b', today, {}, 50_000), row('loan', today, { type: 'loan' }, 900_000)];
    expect(quickUpdateTotals(rows, { a: 110_000, loan: 800_000 })).toEqual({
      beforePence: 150_000,
      afterPence: 160_000,
      changePence: 10_000,
      updatedCount: 2,
    });
  });
});
