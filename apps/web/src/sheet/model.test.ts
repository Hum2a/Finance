import { describe, expect, it } from 'vitest';
import type { AccountOverviewRow } from '@finance/shared';
import { groupSheetRows, moveCell, rowChange, summariseBalances } from './model';

function row(partial: {
  id: string;
  name: string;
  type: AccountOverviewRow['account']['type'];
  providerId: string;
  providerName: string;
  sortOrder: number;
  isIsa?: boolean;
}): AccountOverviewRow {
  return {
    account: {
      id: partial.id,
      userId: 'user-1',
      providerId: partial.providerId,
      name: partial.name,
      type: partial.type,
      isIsa: partial.isIsa ?? false,
      isaType: partial.isIsa ? 'cash' : null,
      isFlexibleIsa: false,
      openedOn: '2024-01-01',
      maturesOn: null,
      noticeDays: null,
      monthlyLimitPence: null,
      depositDay: null,
      status: 'active',
      source: 'manual',
      externalId: null,
      sortOrder: partial.sortOrder,
      notes: null,
      createdAt: '2024-01-01T00:00:00.000Z',
      archivedAt: null,
    },
    provider: {
      id: partial.providerId,
      userId: 'user-1',
      name: partial.providerName,
      colour: '#005EB8',
      notes: null,
      archivedAt: null,
    },
    latestBalancePence: null,
    latestRecordedOn: null,
    previousBalancePence: null,
    previousRecordedOn: null,
    deltaPence: null,
    aerBps: null,
    daysToMaturity: null,
    regularSaverDeposit: null,
  };
}

describe('groupSheetRows', () => {
  const rows = [
    row({ id: 'b', name: 'Flex', type: 'regular_saver', providerId: 'nw', providerName: 'Nationwide', sortOrder: 0 }),
    row({ id: 'a', name: 'Saver', type: 'easy_access', providerId: 'ch', providerName: 'Chase', sortOrder: 1 }),
    row({ id: 'c', name: 'Cash ISA', type: 'cash_isa', providerId: 'ch', providerName: 'Chase', sortOrder: 0, isIsa: true }),
  ];

  it('groups by provider and keeps sort order inside the group', () => {
    const groups = groupSheetRows(rows, 'provider');
    expect(groups.map((group) => group.label)).toEqual(['Chase', 'Nationwide']);
    expect(groups[0]?.rows.map((item) => item.account.name)).toEqual(['Cash ISA', 'Saver']);
  });

  it('groups by account type', () => {
    const groups = groupSheetRows(rows, 'type');
    expect(groups.map((group) => group.label)).toEqual(['Cash ISA', 'Easy access', 'Regular saver']);
  });
});

describe('summariseBalances', () => {
  it('sums all accounts, ISAs, regular savers, and the change column', () => {
    const summary = summariseBalances([
      { balancePence: 10_000, isIsa: true, isRegularSaver: false, changePence: 100 },
      { balancePence: 2_500, isIsa: false, isRegularSaver: true, changePence: -50 },
      { balancePence: null, isIsa: false, isRegularSaver: false, changePence: null },
    ]);
    expect(summary).toEqual({
      totalPence: 12_500,
      isaPence: 10_000,
      regularPence: 2_500,
      changePence: 50,
    });
  });
});

describe('rowChange', () => {
  it('uses the unsaved balance against the last snapshot', () => {
    expect(rowChange(5_000, 100, 7_000)).toBe(2_000);
    expect(rowChange(5_000, 100, undefined)).toBe(100);
  });
});

describe('moveCell', () => {
  it('moves with arrows and wraps Tab through the grid', () => {
    expect(moveCell({ row: 0, col: 0, rowCount: 2, colCount: 3, key: 'ArrowRight', shift: false })).toEqual({
      row: 0,
      col: 1,
    });
    expect(moveCell({ row: 0, col: 2, rowCount: 2, colCount: 3, key: 'Tab', shift: false })).toEqual({
      row: 1,
      col: 0,
    });
    expect(moveCell({ row: 1, col: 2, rowCount: 2, colCount: 3, key: 'Tab', shift: false })).toEqual({
      row: 0,
      col: 0,
    });
    expect(moveCell({ row: 0, col: 0, rowCount: 2, colCount: 3, key: 'ArrowUp', shift: false })).toEqual({
      row: 0,
      col: 0,
    });
  });
});
