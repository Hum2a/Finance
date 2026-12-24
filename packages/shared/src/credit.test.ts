import { describe, expect, it } from 'vitest';
import { activityTotals } from './activity';
import { contributionSchema } from './savings';
import {
  creditBalance,
  creditBalanceSnapshotBulkSchema,
  creditBalanceSnapshotSchema,
  creditCardFigures,
  creditCardSchema,
  creditEntrySchema,
  creditEntryInputSchema,
  creditPayoff,
  creditSpending,
  creditStatementProgress,
  creditStatementSchema,
  creditTotals,
  creditReconciliation,
  suggestedStatementDate,
} from './credit';
const card = creditCardSchema.parse({
  id: 'card',
  userId: 'owner',
  createdAt: '2026-09-01T12:00:00Z',
  name: 'Everyday',
  issuer: 'American Express',
  creditLimitPence: 100000,
  openedOn: '2026-09-01',
  openingRecordedOn: '2026-09-01',
  openingBalancePence: 20000,
  purchaseAprBps: 2490,
});
const entry = (patch: Record<string, unknown> = {}) =>
  creditEntrySchema.parse({
    id: 'entry',
    userId: 'owner',
    createdAt: '2026-09-02T12:00:00Z',
    cardId: 'card',
    kind: 'purchase',
    amountPence: 5000,
    postedOn: '2026-09-02',
    ...patch,
  });
const statement = creditStatementSchema.parse({
  id: 'statement',
  userId: 'owner',
  createdAt: '2026-09-10T12:00:00Z',
  cardId: 'card',
  statementOn: '2026-09-10',
  dueOn: '2026-09-30',
  balancePence: 30000,
  minimumPence: 2000,
});
describe('credit-card accounting', () => {
  it('anchors closing statements and distinguishes posted debt, pending reservations and plans', () => {
    const entries = [
      entry(),
      entry({ id: 'closing-day', postedOn: '2026-09-10', amountPence: 8000 }),
      entry({ id: 'payment', kind: 'payment', postedOn: '2026-09-12', amountPence: -10000 }),
      entry({ id: 'pending', status: 'pending', amountPence: 2000 }),
      entry({ id: 'plan', status: 'planned', amountPence: 90000 }),
    ];
    expect(creditBalance(card, entries, [statement], '2026-09-12')).toBe(20000);
    expect(creditCardFigures(card, entries, [statement], '2026-09-12')).toMatchObject({
      debtPence: 20000,
      pendingPence: 2000,
      availablePence: 78000,
      utilisationBps: 2000,
    });
    expect(creditBalance(card, entries, [], '2026-08-31')).toBeNull();
    expect(
      creditBalance(
        { ...card, openingBalanceTiming: 'start_of_day' },
        [entry({ postedOn: '2026-09-01' })],
        [],
        '2026-09-01'
      )
    ).toBe(25000);
    expect(
      creditReconciliation(
        { ...card, openingBalanceTiming: 'start_of_day' },
        [{ ...statement, statementOn: '2026-09-01', balancePence: 25000 }],
        [entry({ postedOn: '2026-09-01' })]
      ).statement
    ).toBe(0);
  });
  it('tracks statement minimums from repayments, excludes refunds and preserves lateness after payment', () => {
    const refund = entry({ kind: 'refund', amountPence: -10000, postedOn: '2026-09-12' });
    const payments = [
      entry({
        id: 'early',
        kind: 'payment',
        amountPence: -1000,
        postedOn: '2026-09-29',
        statementId: 'statement',
      }),
      entry({
        id: 'late',
        kind: 'payment',
        amountPence: -1000,
        postedOn: '2026-10-01',
        statementId: 'statement',
      }),
    ];
    expect(creditStatementProgress(statement, [refund], [], '2026-10-01')).toMatchObject({
      minimumRemainingPence: 2000,
      status: 'overdue',
    });
    expect(creditStatementProgress(statement, payments, [], '2026-10-01')).toMatchObject({
      minimumRemainingPence: 0,
      remainingPence: 28000,
      status: 'minimum_met',
      late: true,
    });
    const next = { ...statement, id: 'next', statementOn: '2026-10-10', dueOn: '2026-10-30' };
    expect(
      creditStatementProgress(
        statement,
        [entry({ kind: 'payment', amountPence: -5000, postedOn: '2026-10-11' })],
        [next],
        '2026-10-12'
      )
    ).toMatchObject({ paidPence: 0, status: 'superseded' });
  });
  it('keeps paired transfers and debt in transit out of spending, while counting the fee', () => {
    const destination = { ...card, id: 'other', openingBalancePence: 0 };
    const entries = [
      entry({
        id: 'out',
        kind: 'transfer_out',
        amountPence: -10000,
        postedOn: '2026-09-03',
        transferId: 'transfer',
      }),
      entry({
        id: 'in',
        cardId: 'other',
        kind: 'transfer_in',
        amountPence: 10000,
        postedOn: '2026-09-05',
        transferId: 'transfer',
      }),
      entry({
        id: 'fee',
        cardId: 'other',
        kind: 'fee',
        amountPence: 300,
        postedOn: '2026-09-05',
        transferId: 'transfer',
      }),
    ];
    expect(creditTotals([card, destination], entries, [], '2026-09-04')).toMatchObject({
      debtPence: 20000,
      transitPence: 10000,
    });
    expect(creditTotals([card, destination], entries, [], '2026-09-05').debtPence).toBe(20300);
    expect(creditSpending(entries, '2026-09-01', '2026-10-01')).toMatchObject({
      spendingPence: 0,
      paymentsPence: 0,
      feesPence: 300,
    });
  });
  it('retains closed and archived debt and credit balances without treating available credit as cash', () => {
    const debt = { ...card, status: 'closed' as const, archivedAt: '2026-09-20T12:00:00Z' };
    const inCredit = { ...card, id: 'credit', openingBalancePence: -5000 };
    expect(creditCardFigures(inCredit, [], [], '2026-10-01').availablePence).toBe(105000);
    expect(creditTotals([debt, inCredit], [], [], '2026-10-01')).toMatchObject({
      debtPence: 20000,
      creditPence: 5000,
      netDebtPence: 15000,
      limitPence: 100000,
    });
    const cash = contributionSchema.parse({
      id: 'cash',
      userId: 'owner',
      accountId: 'saver',
      contributedOn: '2026-09-12',
      taxYear: '2026/27',
      kind: 'card_payment',
      amountPence: -10000,
      affectsBalance: true,
      isIsaSubscription: false,
      note: null,
    });
    expect(activityTotals([cash], '2026-09-01', '2026-10-01')).toMatchObject({
      netFundingPence: 0,
      withdrawalsPence: 0,
      cardRepaymentsPence: 10000,
    });
  });
  it('uses integer-pence payoff estimates, handles non-clearing payments and clamps statement days', () => {
    expect(creditPayoff(10000, 0, 2500, '2026-10-01')).toEqual({
      months: 4,
      interestPence: 0,
      debtFreeOn: '2027-02-01',
    });
    expect(creditPayoff(10000, 2400, 100, '2026-10-01')?.months).toBeNull();
    expect(creditPayoff(10001, 1200, 5000, '2026-10-01')?.interestPence).toBe(155);
    expect(suggestedStatementDate({ statementDay: 31 }, '2026-03-01')).toBe('2026-02-28');
  });
  it('treats balance snapshots as closing checkpoints beating statements and opening on a tie', () => {
    const snapshot = (patch: Record<string, unknown> = {}) =>
      creditBalanceSnapshotSchema.parse({
        id: 'snapshot',
        userId: 'owner',
        createdAt: '2026-09-10T12:00:00Z',
        cardId: 'card',
        recordedOn: '2026-09-10',
        balancePence: 31000,
        ...patch,
      });
    expect(snapshot()).toMatchObject({ source: 'manual', note: null });
    const entries = [
      entry({ id: 'closing-day', postedOn: '2026-09-10', amountPence: 8000 }),
      entry({ id: 'after', kind: 'payment', postedOn: '2026-09-12', amountPence: -1000 }),
    ];
    // Same day as the statement (30000): the snapshot wins and already
    // includes that day's movements, so only the later repayment applies.
    expect(creditBalance(card, entries, [statement], '2026-09-12', [snapshot()])).toBe(30000);
    expect(
      creditCardFigures(card, entries, [statement], '2026-09-12', [snapshot()]).debtPence
    ).toBe(30000);
    expect(creditTotals([card], entries, [statement], '2026-09-12', [snapshot()]).debtPence).toBe(
      30000
    );
    // A snapshot before the statement is superseded by it; other cards' rows
    // are ignored; a snapshot on the opening day beats the opening balance.
    expect(
      creditBalance(card, entries, [statement], '2026-09-12', [
        snapshot({ recordedOn: '2026-09-05', balancePence: 1 }),
      ])
    ).toBe(29000);
    expect(
      creditBalance(card, [], [], '2026-09-01', [
        snapshot({ recordedOn: '2026-09-01', balancePence: 12345 }),
        snapshot({ id: 'other', cardId: 'other', recordedOn: '2026-09-01', balancePence: 1 }),
      ])
    ).toBe(12345);
    // Bulk items are snake_case, bounded, and keep source/note optional.
    expect(
      creditBalanceSnapshotBulkSchema.parse([
        { card_id: 'card', recorded_on: '2026-09-10', balance_pence: 31000, source: 'emma' },
      ])
    ).toEqual([
      { card_id: 'card', recorded_on: '2026-09-10', balance_pence: 31000, source: 'emma' },
    ]);
    expect(creditBalanceSnapshotBulkSchema.safeParse([]).success).toBe(false);
    expect(
      creditBalanceSnapshotBulkSchema.safeParse(
        Array.from({ length: 51 }, () => ({
          card_id: 'card',
          recorded_on: '2026-09-10',
          balance_pence: 1,
        }))
      ).success
    ).toBe(false);
    expect(
      creditBalanceSnapshotBulkSchema.safeParse([
        { card_id: 'card', recorded_on: '2026-09-10', balance_pence: 1, source: 'bank' },
      ]).success
    ).toBe(false);
  });
  it('rejects malformed amounts, unsafe card details and invalid cash links', () => {
    expect(creditEntryInputSchema.safeParse({ ...entry(), amountPence: 0 }).success).toBe(false);
    expect(creditEntryInputSchema.safeParse({ ...entry(), amountPence: -1 }).success).toBe(false);
    expect(
      creditEntryInputSchema.safeParse({
        ...entry(),
        kind: 'payment',
        amountPence: -1,
        fundingAccountId: 'cash',
        debitedOn: '2026-09-03',
      }).success
    ).toBe(false);
    expect(creditCardSchema.safeParse({ ...card, lastFour: '1234567890123456' }).success).toBe(
      false
    );
    expect(
      creditStatementSchema.safeParse({ ...statement, dueOn: statement.statementOn }).success
    ).toBe(false);
  });
});
