import { describe, expect, it } from 'vitest';
import {
  accountSchema,
  buildUpcomingCashflow,
  creditCardSchema,
  isConnectionStale,
} from './index';

describe('PRJ-2524 sync provenance, connection status, and card repayment funding', () => {
  it('flags bank_down and needs_renewal as connectionStale', () => {
    expect(isConnectionStale('bank_down')).toBe(true);
    expect(isConnectionStale('needs_renewal')).toBe(true);
    expect(isConnectionStale('working')).toBe(false);
    expect(isConnectionStale('manual')).toBe(false);
    expect(isConnectionStale(null)).toBe(false);
  });

  it('defaults connectionStatus to manual on accounts and credit cards', () => {
    const account = accountSchema.parse({
      id: 'acc-1',
      userId: 'user-1',
      providerId: 'prov-1',
      name: 'Chase Current',
      type: 'current_account',
      isIsa: false,
      isaType: null,
      isFlexibleIsa: false,
      openedOn: '2025-01-01',
      maturesOn: null,
      noticeDays: null,
      monthlyLimitPence: null,
      depositDay: null,
      status: 'active',
      source: 'manual',
      externalId: null,
      sortOrder: 0,
      notes: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      archivedAt: null,
    });
    expect(account.connectionStatus).toBe('manual');

    const card = creditCardSchema.parse({
      id: 'card-1',
      userId: 'user-1',
      name: 'Halifax Clarity',
      issuer: 'Halifax',
      creditLimitPence: 500000,
      openedOn: '2025-01-01',
      openingRecordedOn: '2025-01-01',
      directDebitAccountId: 'acc-1',
      expectedMonthlyRepaymentPence: 25000,
      connectionStatus: 'bank_down',
      createdAt: '2025-01-01T00:00:00.000Z',
    });
    expect(card.directDebitAccountId).toBe('acc-1');
    expect(card.expectedMonthlyRepaymentPence).toBe(25000);
    expect(card.connectionStatus).toBe('bank_down');
  });

  it('uses card.directDebitAccountId as non-inferred repayment source in cashflow', () => {
    const acc = accountSchema.parse({
      id: 'acc-hsbc',
      userId: 'user-1',
      providerId: 'prov-1',
      name: 'HSBC Advance',
      type: 'current_account',
      isIsa: false,
      isaType: null,
      isFlexibleIsa: false,
      openedOn: '2025-01-01',
      maturesOn: null,
      noticeDays: null,
      monthlyLimitPence: null,
      depositDay: null,
      status: 'active',
      source: 'manual',
      externalId: null,
      connectionStatus: 'bank_down',
      sortOrder: 0,
      notes: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      archivedAt: null,
    });
    const card = creditCardSchema.parse({
      id: 'card-halifax',
      userId: 'user-1',
      name: 'Halifax',
      issuer: 'Halifax',
      creditLimitPence: 500000,
      openedOn: '2025-01-01',
      openingRecordedOn: '2025-01-01',
      statementDay: 1,
      paymentDueDays: 25,
      directDebit: 'full',
      directDebitAccountId: 'acc-hsbc',
      expectedMonthlyRepaymentPence: 18000,
      createdAt: '2025-01-01T00:00:00.000Z',
    });

    const result = buildUpcomingCashflow(
      {
        bills: { bills: [], revisions: [], overrides: [], allocations: [], attention: [] },
        cards: [card],
        cardEntries: [],
        cardStatements: [],
        accounts: [{ account: acc, latestBalancePence: 100000, balanceRecordedOn: '2026-12-20' }],
        contributions: [],
        payrollSources: [],
        payrollPayments: [],
        invoices: [],
        taxPayments: [],
      },
      { from: '2026-12-25', to: '2027-01-31', asOf: '2026-12-25', include: 'cards' },
      { accounts: new Map([['acc-hsbc', 'HSBC Advance']]), cards: new Map([['card-halifax', 'Halifax']]) }
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const item = result.data.groups.flatMap((g) => g.items).find((i) => i.kind === 'card_repayment');
    expect(item).toBeDefined();
    expect(item?.source?.id).toBe('acc-hsbc');
    expect(item?.sourceInferred).toBe(false);
    expect(item?.amountPence).toBe(18000);
    expect(item?.estimated).toBe(true);
    const group = result.data.groups.find((g) => g.source?.id === 'acc-hsbc');
    expect(group?.connectionStatus).toBe('bank_down');
    expect(group?.connectionStale).toBe(true);
    expect(group?.staleSources).toEqual(['acc-hsbc']);
  });
});
