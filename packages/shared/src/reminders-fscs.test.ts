import { describe, expect, it } from 'vitest';
import { fscsLimitReminders, type ReminderContext } from './reminders';

function context(balances: Record<string, number>): ReminderContext {
  const account = (id: string, providerId: string) => ({
    id,
    providerId,
    name: id,
    type: 'easy_access',
    isaType: null,
    status: 'active',
    openedOn: '2025-01-01',
    archivedAt: null,
  });
  return {
    asOf: '2026-10-02',
    accounts: [account('a', 'hsbc'), account('b', 'first-direct')],
    providers: [
      { id: 'hsbc', name: 'HSBC', licenceGroup: 'HSBC UK Bank' },
      { id: 'first-direct', name: 'first direct', licenceGroup: 'HSBC UK Bank' },
    ],
    snapshots: Object.entries(balances).map(([accountId, balancePence]) => ({ accountId, balancePence, recordedOn: '2026-09-30' })),
    entries: [],
  } as unknown as ReminderContext;
}

describe('fscsLimitReminders', () => {
  it('reminds once per licence group over the limit, with a stable key', () => {
    const reminders = fscsLimitReminders(context({ a: 7_000_000, b: 6_000_000 }));
    expect(reminders).toHaveLength(1);
    expect(reminders[0]).toMatchObject({ key: 'fscs:group:hsbc uk bank', type: 'fscsLimit', path: '/dashboard' });
    expect(reminders[0]?.detail).toContain('£10,000.00 over');
  });

  it('says nothing at or under the limit', () => {
    expect(fscsLimitReminders(context({ a: 6_000_000, b: 6_000_000 }))).toEqual([]);
  });
});
