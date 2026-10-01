import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_SOURCES,
  ACCOUNT_STATUSES,
  ACCOUNT_TYPES,
  ISA_TYPES,
} from '@finance/shared';
import { createDb, latestBalancesForUser, upsertBalanceSnapshot } from './index';
import {
  accountSourceValues,
  accountStatusValues,
  accountTypeValues,
  isaTypeValues,
} from './schema/savings';

describe('savings enums', () => {
  it('matches the shared API enums', () => {
    expect([...accountTypeValues]).toEqual([...ACCOUNT_TYPES]);
    expect([...isaTypeValues]).toEqual([...ISA_TYPES]);
    expect([...accountStatusValues]).toEqual([...ACCOUNT_STATUSES]);
    expect([...accountSourceValues]).toEqual([...ACCOUNT_SOURCES]);
  });
});

describe('latestBalancesForUser', () => {
  it('selects one row per account and filters by user id', () => {
    const db = createDb('postgresql://user:pass@localhost:5432/finance');
    const { sql, params } = latestBalancesForUser(db, 'user-1').toSQL();
    expect(sql.toLowerCase()).toContain('distinct on');
    expect(sql).toContain('user_id');
    expect(params).toEqual(['user-1']);
  });

  it('refuses a query with no user id', () => {
    const db = createDb('postgresql://user:pass@localhost:5432/finance');
    expect(() => latestBalancesForUser(db, '  ')).toThrow(/userId/);
  });

  it('replaces the same account and day on conflict', () => {
    const db = createDb('postgresql://user:pass@localhost:5432/finance');
    const { sql, params } = upsertBalanceSnapshot(db, {
      id: 'snap-1',
      userId: 'user-1',
      accountId: 'acct-1',
      balancePence: 100,
      recordedOn: '2026-09-30',
      note: null,
    }).toSQL();
    expect(sql.toLowerCase()).toContain('on conflict');
    expect(sql).toContain('account_id');
    expect(sql).toContain('recorded_on');
    expect(params).toContain('user-1');
  });

  it('keeps an existing note when a bulk balance replaces the amount', () => {
    const db = createDb('postgresql://user:pass@localhost:5432/finance');
    const { sql } = upsertBalanceSnapshot(
      db,
      {
        id: 'snap-1',
        userId: 'user-1',
        accountId: 'acct-1',
        balancePence: 100,
        recordedOn: '2026-09-30',
        note: null,
      },
      { keepNote: true },
    ).toSQL();
    const updateSet = sql.toLowerCase().split('do update set')[1] ?? '';
    expect(updateSet).toContain('balance_pence');
    expect(updateSet).not.toContain('note');
  });
});
