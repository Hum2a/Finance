import { describe, expect, it } from 'vitest';
import {
  accountCreateSchema,
  accountSchema,
  contributionSchema,
  type SavingsAccount,
} from './savings';
import {
  bonusRateReminders,
  isaAllowanceReminders,
  londonNotificationSchedule,
  maturityReminders,
  newReminders,
  notificationWeek,
  regularSaverDepositReminders,
  staleBalanceReminders,
  weeklyDigestFigures,
  type ReminderContext,
} from './reminders';

function account(patch: Record<string, unknown> = {}): SavingsAccount {
  return accountSchema.parse({
    ...accountCreateSchema.parse({
      providerId: 'bank',
      name: 'Saver',
      type: 'regular_saver',
      isIsa: false,
      isaType: null,
      openedOn: '2026-01-01',
      depositDay: 5,
      monthlyLimitPence: 25000,
      maturesOn: '2026-12-31',
      ...patch,
    }),
    id: patch.id ?? 'saver',
    userId: 'owner',
    createdAt: '2026-01-01T00:00:00Z',
  });
}
function context(
  today = '2026-10-05',
  patch: Partial<ReminderContext> = {}
): ReminderContext {
  return {
    asOf: today,
    accounts: [account()],
    providers: [
      {
        id: 'bank',
        userId: 'owner',
        name: 'Nationwide',
        colour: '#123456',
        notes: null,
        archivedAt: null,
      },
    ],
    entries: [],
    snapshots: [],
    rates: [],
    ...patch,
  };
}
function entry(patch: Record<string, unknown> = {}) {
  return contributionSchema.parse({
    id: 'entry',
    userId: 'owner',
    accountId: 'saver',
    kind: 'deposit',
    amountPence: 25000,
    contributedOn: '2026-10-05',
    taxYear: '2026/27',
    isIsaSubscription: false,
    affectsBalance: true,
    note: null,
    ...patch,
  });
}
describe('London notification schedule', () => {
  it.each([
    ['2026-01-04T06:00:00Z', false, false],
    ['2026-01-04T07:00:00Z', true, true],
    ['2026-07-05T06:00:00Z', true, true],
    ['2026-07-05T07:00:00Z', false, false],
    ['2026-03-29T06:00:00Z', true, true],
    ['2026-03-29T07:00:00Z', false, false],
    ['2026-10-25T06:00:00Z', false, false],
    ['2026-10-25T07:00:00Z', true, true],
    ['2026-10-02T06:00:00Z', true, false],
  ])(
    'gates %s correctly across GMT/BST transitions',
    (instant, daily, weekly) => {
      expect(londonNotificationSchedule(new Date(instant))).toEqual({
        today: instant.slice(0, 10),
        daily,
        weekly,
      });
      expect(londonNotificationSchedule(Date.parse(instant)).daily).toBe(daily);
    }
  );
  it('buckets weeks across year boundaries using calendar days', () => {
    expect(notificationWeek('2027-01-03')).toBe('2026-12-28');
    expect(
      londonNotificationSchedule(new Date('2026-06-01T23:30:00Z')).today
    ).toBe('2026-06-02');
  });
});
describe('action reminders', () => {
  it('sends deposits only on the due day or beyond the grace period, ignoring planned/future/withdrawal entries', () => {
    expect(regularSaverDepositReminders(context('2026-10-04'))).toEqual([]);
    expect(regularSaverDepositReminders(context())).toMatchObject([
      { key: 'deposit:saver:2026-10', dueOn: '2026-10-05', urgency: 'today' },
    ]);
    expect(regularSaverDepositReminders(context('2026-10-08'))).toEqual([]);
    expect(
      regularSaverDepositReminders(context('2026-10-09'))[0]?.urgency
    ).toBe('overdue');
    expect(
      regularSaverDepositReminders(
        context('2026-10-09', { entries: [entry()] })
      )
    ).toEqual([]);
    expect(
      regularSaverDepositReminders(
        context('2026-10-09', {
          entries: [
            entry({ isPlanned: true }),
            entry({ id: 'future', contributedOn: '2026-10-10' }),
            entry({ id: 'withdraw', kind: 'withdrawal', amountPence: -25000 }),
          ],
        })
      )
    ).toHaveLength(1);
  });
  it('clamps month-end deposits and respects opening, term, maturity and archived/closed accounts', () => {
    expect(
      regularSaverDepositReminders(
        context('2026-02-28', { accounts: [account({ depositDay: 31 })] })
      )[0]?.dueOn
    ).toBe('2026-02-28');
    for (const patch of [
      { openedOn: '2026-10-06' },
      { maturesOn: '2026-10-04' },
      { status: 'closed' },
      { archivedAt: '2026-10-01T00:00:00Z' },
      { depositDay: null },
      { openedOn: '2020-01-01', maturesOn: null },
    ]) {
      expect(
        regularSaverDepositReminders(
          context('2026-10-05', { accounts: [account(patch)] })
        )
      ).toEqual([]);
    }
  });
  it.each([14, 3, 0])('reminds about maturity %i days before', (days) => {
    const date =
      days === 14 ? '2026-12-17' : days === 3 ? '2026-12-28' : '2026-12-31';
    expect(maturityReminders(context(date))[0]?.key).toBe(
      `maturity:saver:2026-12-31:${days}`
    );
    expect(maturityReminders(context(date))[0]?.urgency).toBe(
      days ? 'upcoming' : 'today'
    );
  });
  it('keeps maturity reminders silent outside milestones and without a maturity', () => {
    expect(maturityReminders(context('2026-12-29'))).toEqual([]);
    expect(maturityReminders(context('2027-01-01'))).toEqual([]);
    expect(
      maturityReminders(
        context('2026-12-31', { accounts: [account({ maturesOn: null })] })
      )
    ).toEqual([]);
  });
  it('uses only the current bonus and its 30/7-day milestones', () => {
    const rate = {
      id: 'bonus',
      userId: 'owner',
      accountId: 'saver',
      aerBps: 500,
      isBonus: true,
      bonusEndsOn: '2026-11-04',
      effectiveFrom: '2026-01-01',
    };
    expect(
      bonusRateReminders(context('2026-10-05', { rates: [rate] }))[0]?.key
    ).toBe('bonus:saver:2026-11-04:30');
    expect(
      bonusRateReminders(context('2026-10-28', { rates: [rate] }))
    ).toHaveLength(1);
    expect(
      bonusRateReminders(context('2026-10-29', { rates: [rate] }))
    ).toEqual([]);
    expect(
      bonusRateReminders(
        context('2026-10-05', {
          rates: [
            rate,
            {
              ...rate,
              id: 'new',
              isBonus: false,
              bonusEndsOn: null,
              effectiveFrom: '2026-10-01',
            },
          ],
        })
      )
    ).toEqual([]);
    expect(
      bonusRateReminders(
        context('2026-10-05', {
          rates: [{ ...rate, effectiveFrom: '2026-10-06' }],
        })
      )
    ).toEqual([]);
  });
  it('handles absent, 29-day, 30-day and future checkpoints and a rolling seven-day cooldown', () => {
    const checkpoint = {
      id: 'balance',
      userId: 'owner',
      accountId: 'saver',
      balancePence: 10000,
      recordedOn: '2026-09-05',
      note: null,
      createdAt: '2026-09-05T00:00:00Z',
    };
    expect(staleBalanceReminders(context())).toHaveLength(1);
    expect(
      staleBalanceReminders(context('2026-10-04', { snapshots: [checkpoint] }))
    ).toEqual([]);
    const stale = staleBalanceReminders(
      context('2026-10-05', {
        snapshots: [
          checkpoint,
          { ...checkpoint, id: 'future', recordedOn: '2026-10-06' },
        ],
      })
    );
    expect(stale[0]?.dueOn).toBe('2026-10-05');
    expect(
      newReminders(
        stale,
        [{ key: 'stale:saver:2026-09-28', sentOn: '2026-10-04' }],
        '2026-10-05'
      )
    ).toEqual([]);
    expect(
      newReminders(
        stale,
        [{ key: 'stale:saver:2026-09-28', sentOn: '2026-09-28' }],
        '2026-10-05'
      )
    ).toHaveLength(1);
  });
  it('reminds about remaining ISA allowance only in the March/April window, excludes plans and ISA transfers', () => {
    const isa = account({
      type: 'cash_isa',
      isIsa: true,
      isaType: 'cash',
      isFlexibleIsa: true,
    });
    const paid = entry({
      isIsaSubscription: true,
      isaTreatment: 'subscription',
      amountPence: 500000,
    });
    const base = {
      accounts: [isa],
      entries: [
        paid,
        entry({
          id: 'planned',
          isPlanned: true,
          isIsaSubscription: true,
          isaTreatment: 'subscription',
          amountPence: 1500000,
        }),
        entry({
          id: 'transfer',
          kind: 'transfer_in',
          transferId: 'pair',
          isaTreatment: 'none',
          isIsaSubscription: false,
        }),
      ],
    };
    const reminders = isaAllowanceReminders(context('2027-03-01', base));
    expect(reminders[0]?.title).toContain('£15,000.00');
    expect(reminders[0]?.detail).toContain('35 days left');
    expect(
      isaAllowanceReminders(context('2027-04-05', base))[0]?.detail
    ).toContain('Today is the last day');
    expect(isaAllowanceReminders(context('2027-02-28', base))).toEqual([]);
    expect(isaAllowanceReminders(context('2027-04-06', base))).toEqual([]);
    expect(
      isaAllowanceReminders(
        context('2027-03-01', {
          accounts: [isa],
          entries: [
            entry({
              amountPence: 2000000,
              isIsaSubscription: true,
              isaTreatment: 'subscription',
            }),
          ],
        })
      )
    ).toEqual([]);
  });
  it('de-duplicates stable keys and groups urgency without mutating input', () => {
    const due = regularSaverDepositReminders(context())[0]!;
    const review = staleBalanceReminders(context())[0]!;
    const input = [review, due, due];
    expect(newReminders(input, [])).toEqual([due, review]);
    expect(newReminders(input, [due.key])).toEqual([review]);
    expect(input).toHaveLength(3);
  });
});
describe('weekly savings digest', () => {
  it('uses real posted movements, discloses unknown balances, includes upcoming events and flexible ISA subscriptions', () => {
    const ctx = context('2026-10-11', {
      accounts: [
        account({ depositDay: 15, maturesOn: '2026-10-20' }),
        account({ id: 'unknown', name: 'No balance' }),
        account({ id: 'matured', status: 'matured' }),
      ],
      snapshots: [
        {
          id: 'balance',
          userId: 'owner',
          accountId: 'saver',
          balancePence: 100000,
          recordedOn: '2026-10-01',
          note: null,
          createdAt: '2026-10-01T00:00:00Z',
        },
        {
          id: 'matured-balance',
          userId: 'owner',
          accountId: 'matured',
          balancePence: 10000,
          recordedOn: '2026-10-01',
          note: null,
          createdAt: '2026-10-01T00:00:00Z',
        },
      ],
      entries: [
        entry({
          kind: 'interest',
          amountPence: 123,
          contributedOn: '2026-10-06',
        }),
        entry({ id: 'planned', isPlanned: true, amountPence: 25000 }),
        entry({
          id: 'old-interest',
          kind: 'interest',
          amountPence: 555,
          contributedOn: '2026-10-04',
          affectsBalance: false,
        }),
      ],
      rates: [
        {
          id: 'bonus',
          userId: 'owner',
          accountId: 'saver',
          aerBps: 500,
          isBonus: true,
          bonusEndsOn: '2026-10-25',
          effectiveFrom: '2026-01-01',
        },
      ],
    });
    const figures = weeklyDigestFigures(ctx);
    expect(figures).toMatchObject({
      totalPence: 110123,
      changePence: 123,
      interestPence: 123,
      unknownBalances: 1,
      unknownChanges: 1,
    });
    expect(figures.upcoming.map((row) => row.dueOn)).toContain('2026-10-15');
    expect(figures.upcoming.map((row) => row.dueOn)).toContain('2026-10-20');
    expect(figures.upcoming.map((row) => row.dueOn)).toContain('2026-10-25');
    expect(figures.isa.overall.remainingPence).toBe(2000000);
  });
});
describe('attention centre', () => {
  it('unifies overdue invoices, unconfirmed bills and card data gaps, honouring toggles', async () => {
    const { buildAttentionItems, attentionResponse, DEFAULT_NOTIFICATION_SETTINGS } =
      await import('./reminders');
    const ctx = context('2027-01-02', {
      invoices: [
        {
          id: 'inv1',
          number: 'INV-1',
          status: 'sent',
          dueOn: '2026-12-01',
          amountPence: 50000,
        } as never,
      ],
    });
    const items = buildAttentionItems({
      context: ctx,
      settings: DEFAULT_NOTIFICATION_SETTINGS,
      bills: [
        { id: 'b1', name: 'UC Repayment', dueOn: '2027-01-01', amountPence: 500, status: 'needs_confirmation' },
        { id: 'b2', name: 'Paid bill', dueOn: '2026-12-01', amountPence: 100, status: 'paid' },
      ],
      cards: [
        { id: 'c1', name: 'Chase credit card', statementDay: null, purchaseAprBps: 2990, balanceTransferAprBps: 20990, archivedAt: null },
        { id: 'c2', name: 'Archived card', statementDay: null, purchaseAprBps: 99999, balanceTransferAprBps: null, archivedAt: '2026-01-01T00:00:00Z' },
      ],
    });
    expect(items.map((i) => i.key)).toContain('invoice-overdue:inv1:2026-12-01');
    expect(items.find((i) => i.key === 'bill-needs-confirmation:b1')).toMatchObject({
      urgency: 'overdue',
      path: '/bills',
    });
    expect(items.some((i) => i.key.includes('b2'))).toBe(false);
    expect(items.find((i) => i.type === 'cardAprReview')?.detail).toContain('209.90%');
    expect(items.some((i) => i.key.includes('c2'))).toBe(false);
    const response = attentionResponse('2027-01-02', items);
    expect(response.counts.total).toBe(items.length);
    expect(response.counts.overdue).toBeGreaterThanOrEqual(2);
    const muted = buildAttentionItems({
      context: ctx,
      settings: { ...DEFAULT_NOTIFICATION_SETTINGS, invoiceOverdue: false },
    });
    expect(muted.some((i) => i.type === 'invoiceOverdue')).toBe(false);
  });

  it('flags bill setup gaps, possible duplicates, card DD/promo, payroll and planning gaps', async () => {
    const { buildAttentionItems, billDuplicateKey, DEFAULT_NOTIFICATION_SETTINGS } =
      await import('./reminders');
    expect(billDuplicateKey('Google AI Pro (business)')).toBe(
      billDuplicateKey('google ai-pro')
    );
    const ctx = context('2027-01-02', {
      payrollPayments: [
        { id: 'p1', paidOn: '2026-12-31', netPence: 100, grossPence: null, payePence: null },
        { id: 'p2', paidOn: '2026-11-30', netPence: 100, grossPence: 200, payePence: 20 },
        { id: 'p3', paidOn: '2027-02-01', netPence: 100, grossPence: null, payePence: null },
      ] as never,
    });
    const items = buildAttentionItems({
      context: ctx,
      settings: DEFAULT_NOTIFICATION_SETTINGS,
      billSetups: [
        { id: 'b1', name: 'Google AI Pro', method: 'card', hasSource: true },
        { id: 'b2', name: 'Google AI Pro (business)', method: 'card', hasSource: true },
        { id: 'b3', name: 'PureGym', method: 'unknown', hasSource: true },
        { id: 'b4', name: 'Three', method: 'direct_debit', hasSource: false },
        { id: 'b5', name: 'Cursor', method: 'card', hasSource: true },
      ],
      cards: [
        {
          id: 'c1', name: 'Chase', statementDay: 1, purchaseAprBps: 2990,
          balanceTransferAprBps: null, archivedAt: null, directDebit: 'none',
          purchasePromoAprBps: 0, purchasePromoEndsOn: null,
          transferPromoAprBps: null, transferPromoEndsOn: null,
        },
        {
          id: 'c2', name: 'Lloyds', statementDay: 2, purchaseAprBps: 2990,
          balanceTransferAprBps: null, archivedAt: null, directDebit: 'full',
          purchasePromoAprBps: 0, purchasePromoEndsOn: '2027-06-01',
        },
      ],
      planning: { goalCount: 0, forecastMonthlyPence: 0, hasForecastDestination: false },
    });
    const byType = (type: string) => items.filter((i) => i.type === type);
    expect(byType('billDuplicateReview')).toHaveLength(1);
    expect(byType('billDuplicateReview')[0]?.detail).toContain('never cancels');
    expect(byType('billSetupIncomplete')[0]?.title).toContain('2 bills');
    expect(byType('billSetupIncomplete')[0]?.detail).toContain('PureGym');
    expect(byType('cardDirectDebitMissing')[0]?.detail).toContain('Chase');
    expect(byType('cardDirectDebitMissing')[0]?.detail).not.toContain('Lloyds');
    expect(byType('cardPromoEndMissing')).toHaveLength(1);
    // Only the received, incomplete payment counts; future pay is excluded.
    expect(byType('payrollIncomplete')[0]?.title).toContain('1 payroll payment');
    expect(byType('planningSetupIncomplete')).toHaveLength(1);
    expect(items.every((i) => i.urgency === 'review')).toBe(true);
  });

  it('stays silent for annual-mode payroll and a partial planning setup', async () => {
    const { buildAttentionItems, DEFAULT_NOTIFICATION_SETTINGS } =
      await import('./reminders');
    const ctx = context('2027-01-02', {
      salaryRecordModeByYear: { '2026/27': 'annual' },
      payrollPayments: [
        { id: 'p1', paidOn: '2026-12-31', netPence: 100, grossPence: null, payePence: null },
      ] as never,
    });
    const items = buildAttentionItems({
      context: ctx,
      settings: DEFAULT_NOTIFICATION_SETTINGS,
      billSetups: [{ id: 'b1', name: 'Cursor', method: 'card', hasSource: true }],
      planning: { goalCount: 1, forecastMonthlyPence: 0, hasForecastDestination: false },
    });
    expect(items.filter((i) => i.source !== 'reminder')).toEqual([]);
    const noDestination = buildAttentionItems({
      context: context('2027-01-02'),
      settings: DEFAULT_NOTIFICATION_SETTINGS,
      planning: { goalCount: 1, forecastMonthlyPence: 10000, hasForecastDestination: false },
    });
    expect(noDestination.filter((i) => i.source !== 'reminder').map((i) => i.type)).toEqual(['planningSetupIncomplete']);
  });
});
