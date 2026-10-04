import { describe, expect, it } from 'vitest';
import type { AccountOverviewRow } from '@finance/shared';
import {
  filterAccounts,
  groupSheetRows,
  moveCell,
  rowChange,
  sheetColumns,
  summariseBalances,
} from './model';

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

describe('filterAccounts', () => {
  const isa = row({
    id: 'isa',
    name: 'Cash ISA',
    type: 'cash_isa',
    providerId: 'ch',
    providerName: 'Chase',
    sortOrder: 0,
    isIsa: true,
  });
  const saver = row({
    id: 'regular',
    name: 'Flex',
    type: 'regular_saver',
    providerId: 'nw',
    providerName: 'Nationwide',
    sortOrder: 0,
  });
  const fresh = { ...saver, latestRecordedOn: '2026-10-01' };
  it('matches all search terms across providers, names and types', () => {
    expect(
      filterAccounts([isa, fresh], ' CHASE cash ', 'all', '2026-10-01')
    ).toEqual([isa]);
    expect(
      filterAccounts([isa, fresh], 'regular saver', 'all', '2026-10-01')
    ).toEqual([fresh]);
    expect(
      filterAccounts([isa, fresh], 'unknown', 'all', '2026-10-01')
    ).toEqual([]);
  });
  it('combines searches and category filters without mutating rows', () => {
    expect(filterAccounts([isa, fresh], '', 'isa', '2026-10-01')).toEqual([
      isa,
    ]);
    expect(filterAccounts([isa, fresh], '', 'regular', '2026-10-01')).toEqual([
      fresh,
    ]);
    expect(
      filterAccounts([isa, fresh], 'Chase', 'regular', '2026-10-01')
    ).toEqual([]);
  });
  it('uses the same stale rule as balance badges, including missing dates', () => {
    const old = { ...saver, latestRecordedOn: '2026-08-01' };
    expect(
      filterAccounts([isa, fresh, old], '', 'stale', '2026-10-01')
    ).toEqual([isa, old]);
    expect(filterAccounts([], '', 'all', '2026-10-01')).toEqual([]);
  });
});

describe('groupSheetRows', () => {
  const rows = [
    row({
      id: 'b',
      name: 'Flex',
      type: 'regular_saver',
      providerId: 'nw',
      providerName: 'Nationwide',
      sortOrder: 0,
    }),
    row({
      id: 'a',
      name: 'Saver',
      type: 'easy_access',
      providerId: 'ch',
      providerName: 'Chase',
      sortOrder: 1,
    }),
    row({
      id: 'c',
      name: 'Cash ISA',
      type: 'cash_isa',
      providerId: 'ch',
      providerName: 'Chase',
      sortOrder: 0,
      isIsa: true,
    }),
  ];

  it('groups by provider and keeps sort order inside the group', () => {
    const groups = groupSheetRows(rows, 'provider');
    expect(groups.map((group) => group.label)).toEqual(['Chase', 'Nationwide']);
    expect(groups[0]?.rows.map((item) => item.account.name)).toEqual([
      'Cash ISA',
      'Saver',
    ]);
  });

  it('groups by account type', () => {
    const groups = groupSheetRows(rows, 'type');
    expect(groups.map((group) => group.label)).toEqual([
      'Cash ISA',
      'Easy access',
      'Regular saver',
    ]);
  });
});

describe('summariseBalances', () => {
  it('sums all accounts, ISAs, regular savers, and the change column', () => {
    const summary = summariseBalances([
      {
        balancePence: 10_000,
        isIsa: true,
        isRegularSaver: false,
        changePence: 100,
      },
      {
        balancePence: 2_500,
        isIsa: false,
        isRegularSaver: true,
        changePence: -50,
      },
      {
        balancePence: null,
        isIsa: false,
        isRegularSaver: false,
        changePence: null,
      },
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

describe('sheetColumns', () => {
  it('adds optional columns last so other column indexes stay put', () => {
    const hidden = sheetColumns({ spread: false, real: false });
    const shown = sheetColumns({ spread: true, real: true });
    expect(hidden).not.toContain('spread');
    expect(hidden).not.toContain('real');
    expect(shown.slice(-2)).toEqual(['spread', 'real']);
    expect(shown.slice(0, hidden.length)).toEqual(hidden);
    expect(sheetColumns({ spread: false, real: true }).at(-1)).toBe('real');
  });
});

describe('moveCell', () => {
  it('moves with arrows and wraps Tab through the grid', () => {
    expect(
      moveCell({
        row: 0,
        col: 0,
        rowCount: 2,
        colCount: 3,
        key: 'ArrowRight',
        shift: false,
      })
    ).toEqual({
      row: 0,
      col: 1,
    });
    expect(
      moveCell({
        row: 0,
        col: 2,
        rowCount: 2,
        colCount: 3,
        key: 'Tab',
        shift: false,
      })
    ).toEqual({
      row: 1,
      col: 0,
    });
    expect(
      moveCell({
        row: 1,
        col: 2,
        rowCount: 2,
        colCount: 3,
        key: 'Tab',
        shift: false,
      })
    ).toEqual({
      row: 0,
      col: 0,
    });
    expect(
      moveCell({
        row: 0,
        col: 0,
        rowCount: 2,
        colCount: 3,
        key: 'ArrowUp',
        shift: false,
      })
    ).toEqual({
      row: 0,
      col: 0,
    });
  });
});

describe('category grouping', () => {
  it('groups cash, investments, pensions and liabilities in that order', () => {
    const groups = groupSheetRows(
      [
        row({ id: 'm', name: 'Mortgage', type: 'mortgage', providerId: 'p', providerName: 'P', sortOrder: 0 }),
        row({ id: 'p', name: 'Pension', type: 'pension_sipp', providerId: 'p', providerName: 'P', sortOrder: 0 }),
        row({ id: 'e', name: 'Easy', type: 'easy_access', providerId: 'p', providerName: 'P', sortOrder: 0 }),
      ],
      'category',
    );
    expect(groups.map((group) => group.label)).toEqual(['Cash', 'Pensions', 'Liabilities']);
  });
});
