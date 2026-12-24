import { describe, expect, it } from 'vitest';
import { buildDeadlineDigest, buildTodayActionList } from './today';

describe('buildTodayActionList (PRJ-2123) & buildDeadlineDigest (PRJ-2089)', () => {
  it('merges, deduplicates, and sorts overdue, due, deadline, stale, and decision items', () => {
    const list = buildTodayActionList({
      todayOn: '2026-12-24',
      lookaheadDays: 14,
      bills: [
        { id: 'b-overdue', name: 'Water', dueOn: '2026-12-20', amountPence: 3_500 },
        { id: 'b-soon', name: 'Broadband', dueOn: '2026-12-26', amountPence: 4_000, estimated: true },
        { id: 'b-unknown', name: 'Gas', dueOn: '2026-12-30', amountPence: null },
        { id: 'b-far', name: 'Annual Insurance', dueOn: '2027-02-01', amountPence: 50_000 },
      ],
      cards: [
        { id: 'c-1', name: 'Amex', dueOn: '2026-12-27', minimumPence: 2_500 },
      ],
      staleAccounts: [
        { id: 'a-stale', name: 'Easy Access', lastRecordedOn: '2026-11-01', staleAfterDays: 30 },
        { id: 'a-fresh', name: 'Current', lastRecordedOn: '2026-12-20', staleAfterDays: 30 },
      ],
      deadlines: [
        { id: 't-1', kind: 'trial_ending', title: 'Music trial ends', dueOn: '2026-12-28', amountPence: 1_099 },
        { id: 'p-1', kind: 'price_rise', title: 'Phone price rise', dueOn: '2027-01-02', amountPence: 3_200, estimated: true },
      ],
      decisions: [
        { id: 'd-1', title: 'Review idle cash', subtitle: 'Move savings to higher AER', route: '/interest', priority: 'low' },
      ],
    });

    expect(list.items[0]?.id).toBe('bill:b-overdue:2026-12-20');
    expect(list.items[0]?.priority).toBe('critical');
    expect(list.items.some((i) => i.title === 'Annual Insurance')).toBe(false);
    expect(list.items.some((i) => i.title === 'Update Current')).toBe(false);
    expect(list.counts).toEqual({
      total: 8,
      overdue: 1,
      dueSoon: 3,
      stale: 1,
      deadlines: 2,
      decisions: 1,
    });
    expect(list.totalKnownDuePence).toBe(10_000);
    expect(list.hasUnknownAmounts).toBe(true);
  });

  it('builds a deterministic email/digest summary covering deadlines without non-deadline noise', () => {
    const digest = buildDeadlineDigest({
      todayOn: '2026-12-24',
      kind: 'weekly',
      lookaheadDays: 14,
      bills: [
        { id: 'b-1', name: 'Rent', dueOn: '2026-12-28', amountPence: 120_000 },
        { id: 'b-2', name: 'Electricity', dueOn: '2026-12-29', amountPence: null },
      ],
      deadlines: [
        { id: 'c-1', kind: 'cancellation_deadline', title: 'Gym notice cutoff', dueOn: '2026-12-30' },
      ],
      staleAccounts: [
        { id: 'a-1', name: 'Saver', lastRecordedOn: null, staleAfterDays: 30 },
      ],
      decisions: [
        { id: 'd-1', title: 'Check ISA', subtitle: 'Unused allowance', route: '/dashboard' },
      ],
    });

    expect(digest.digestKey).toBe('deadlines:weekly:2026-12-24');
    expect(digest.itemCount).toBe(3);
    expect(digest.subject).toContain('3 item(s)');
    expect(digest.lines.some((l) => l.includes('Rent') && l.includes('£1,200.00'))).toBe(true);
    expect(digest.lines.some((l) => l.includes('Electricity') && l.includes('amount unknown'))).toBe(true);
    expect(digest.lines.some((l) => l.includes('Gym notice cutoff'))).toBe(true);
    expect(digest.lines.some((l) => l.includes('Saver'))).toBe(false);
    expect(digest.lines.some((l) => l.includes('Check ISA'))).toBe(false);
  });
});
