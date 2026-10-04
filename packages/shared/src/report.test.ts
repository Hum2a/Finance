import { describe, expect, it } from 'vitest';
import {
  accountCreateSchema,
  accountSchema,
  balanceSnapshotSchema,
  contributionSchema,
  providerSchema,
} from './savings';
import { ukTaxYear } from './tax-year';
import {
  buildTaxYearReport,
  lastCompletedTaxYear,
  reportTaxYearFromPath,
  taxYearReportCsvRows,
  type ReportInput,
} from './report';
import {
  invoiceSchema,
  expenseSchema,
  taxPaymentSchema,
} from './self-assessment';

function account(patch: Record<string, unknown> = {}) {
  return accountSchema.parse({
    ...accountCreateSchema.parse({
      providerId: 'bank',
      name: 'Saver',
      type: 'easy_access',
      isIsa: false,
      isaType: null,
      openedOn: '2024-01-01',
      ...patch,
    }),
    id: 'saver',
    userId: 'owner',
    createdAt: '2024-01-01T00:00:00Z',
    ...patch,
  });
}
function entry(date: string, patch: Record<string, unknown> = {}) {
  return contributionSchema.parse({
    id: date,
    userId: 'owner',
    accountId: 'saver',
    contributedOn: date,
    taxYear: ukTaxYear(date),
    amountPence: 12345,
    kind: 'interest',
    isIsaSubscription: false,
    isaTreatment: 'none',
    affectsBalance: true,
    note: null,
    ...patch,
  });
}
function snapshot(date: string, amount: number, accountId = 'saver') {
  return balanceSnapshotSchema.parse({
    id: date + accountId,
    userId: 'owner',
    accountId,
    balancePence: amount,
    recordedOn: date,
    note: null,
    createdAt: `${date}T12:00:00Z`,
  });
}
function input(patch: Partial<ReportInput> = {}): ReportInput {
  return {
    asOf: '2026-10-02',
    accounts: [account()],
    providers: [
      providerSchema.parse({
        id: 'bank',
        userId: 'owner',
        name: 'Bank, plc',
        colour: '#123456',
        notes: null,
        archivedAt: null,
      }),
    ],
    entries: [],
    snapshots: [],
    rates: [],
    ...patch,
  };
}
describe('recorded tax-year reports', () => {
  it('attributes interest on 5 and 6 April to different years, excludes plans and includes archived accounts', () => {
    const ctx = input({
      accounts: [account({ archivedAt: '2026-07-01T00:00:00Z' })],
      entries: [
        entry('2026-04-05'),
        entry('2026-04-06'),
        entry('2025-09-01', { isPlanned: true }),
      ],
    });
    const r = buildTaxYearReport(ctx, '2025/26');
    expect(r.taxableInterest).toMatchObject({
      totalPence: 12345,
      rows: [{ archived: true, payments: 1, provider: 'Bank, plc' }],
    });
    expect(buildTaxYearReport(ctx, '2026/27').taxableInterest.totalPence).toBe(
      12345
    );
    expect(r.salary).toBeNull();
    expect(
      buildTaxYearReport(
        input({
          salaryGrossPenceByYear: { '2025/26': 3_600_000 },
          salaryPayePenceByYear: { '2025/26': 480_000 },
          salaryEntryByYear: { '2025/26': 'monthly' },
        }),
        '2025/26'
      ).salary
    ).toEqual({
      grossPence: 3_600_000,
      monthlyPence: 300_000,
      payePence: 480_000,
      entry: 'monthly',
      basis: 'annual',
      incomplete: false,
    });
  });
  it('keeps unknown recorded PAYE blank and labels received payroll subtotals in CSV', () => {
    const report = buildTaxYearReport(input({ salaryGrossPenceByYear: { '2025/26': 480000 }, salaryPayePenceByYear: { '2025/26': null }, salaryRecordModeByYear: { '2025/26': 'records' }, salaryIncompleteByYear: { '2025/26': true } }), '2025/26');
    expect(report.salary).toMatchObject({ grossPence: 480000, payePence: null, basis: 'records', incomplete: true });
    expect(taxYearReportCsvRows(report)).toContainEqual(expect.objectContaining({ section: 'salary', metric: 'paye', amount_pence: null, notes: expect.stringContaining('Missing payslip details') }));
  });
  it('carries statements forward to each 5 April without pulling the next tax year into closing', () => {
    const r = buildTaxYearReport(
      input({
        snapshots: [
          snapshot('2025-04-01', 100000),
          snapshot('2026-04-05', 125000),
          snapshot('2026-04-06', 200000),
        ],
      }),
      '2025/26'
    );
    expect(r.balances[0]).toMatchObject({
      openingPence: 100000,
      closingPence: 125000,
      changePence: 25000,
      openingRecordedOn: '2025-04-01',
      closingRecordedOn: '2026-04-05',
    });
  });
  it('leaves opening and net change unknown for accounts opened mid-year, including missing statements', () => {
    const r = buildTaxYearReport(
      input({
        accounts: [
          account({ openedOn: '2025-08-01' }),
          account({ id: 'missing', name: 'Missing' }),
        ],
        snapshots: [snapshot('2025-09-01', 10000)],
      }),
      '2025/26'
    );
    expect(r.balances.find((a) => a.accountId === 'saver')).toMatchObject({
      openedDuringYear: true,
      openingPence: null,
      closingPence: 10000,
      changePence: null,
    });
    expect(r.balances.find((a) => a.accountId === 'missing')).toMatchObject({
      openingPence: null,
      closingPence: null,
      changePence: null,
    });
  });
  it('shows actual interest only, leaves an unfinished year without closing balances and omits future accounts', () => {
    const r = buildTaxYearReport(
      input({
        accounts: [
          account(),
          account({ id: 'future', openedOn: '2027-01-01' }),
        ],
        entries: [entry('2026-08-01'), entry('2027-01-01')],
        snapshots: [snapshot('2026-08-01', 10000)],
      }),
      '2026/27'
    );
    expect(r.complete).toBe(false);
    expect(r.taxableInterest.totalPence).toBe(12345);
    expect(r.balances).toHaveLength(1);
    expect(r.balances[0]?.closingPence).toBeNull();
  });
  it('separates ISA interest, flexible subscriptions, and bonuses credited versus earned', () => {
    const ctx = input({
      accounts: [
        account({
          id: 'cash',
          type: 'cash_isa',
          isIsa: true,
          isaType: 'cash',
          isFlexibleIsa: true,
        }),
        account({
          id: 'lisa',
          type: 'lifetime_isa',
          isIsa: true,
          isaType: 'lifetime',
        }),
      ],
      entries: [
        entry('2025-06-01', {
          accountId: 'cash',
          kind: 'deposit',
          amountPence: 100000,
          isaTreatment: 'subscription',
          isIsaSubscription: true,
        }),
        entry('2025-07-01', {
          accountId: 'cash',
          kind: 'withdrawal',
          amountPence: -20000,
          isaTreatment: 'flexible_withdrawal',
        }),
        entry('2025-08-01', { accountId: 'cash' }),
        entry('2026-04-03', {
          accountId: 'lisa',
          kind: 'deposit',
          amountPence: 400000,
          isaTreatment: 'subscription',
          isIsaSubscription: true,
        }),
        entry('2026-05-01', {
          accountId: 'lisa',
          kind: 'government_bonus',
          amountPence: 100000,
          bonusForTaxYear: '2025/26',
        }),
      ],
    });
    const r = buildTaxYearReport(ctx, '2025/26');
    expect(r.taxableInterest.rows).toEqual([]);
    expect(r.isaInterest?.totalPence).toBe(12345);
    expect(r.isaSubscriptions?.limits?.overall.usedPence).toBe(480000);
    expect(r.lifetimeIsa?.rows[0]).toMatchObject({
      contributionsPence: 400000,
      bonusCreditedPence: 0,
      bonusPendingPence: 100000,
    });
    expect(
      buildTaxYearReport(ctx, '2026/27').lifetimeIsa?.rows[0]
        ?.bonusCreditedPence
    ).toBe(100000);
  });
  it('requires a recorded tax band and computes actual PSA excess with no projections', () => {
    const ctx = input({
      entries: [entry('2025-07-01', { amountPence: 60000 })],
      snapshots: [snapshot('2025-04-01', 10000000)],
      rates: [],
    });
    expect(buildTaxYearReport(ctx, '2025/26').psa?.summary).toBeNull();
    const r = buildTaxYearReport(
      { ...ctx, taxBandByYear: { '2025/26': 'higher' } },
      '2025/26'
    );
    expect(r.psa?.summary).toMatchObject({
      usedPence: 60000,
      allowancePence: 50000,
      projectedExcessPence: 10000,
      estimatedPence: 0,
    });
  });
  it('uses cash-basis dates and separates cash tax payments from liability-year payments', () => {
    const invoices = ['2026-04-05', '2026-04-06'].map((paidOn) =>
      invoiceSchema.parse({
        id: paidOn,
        userId: 'owner',
        clientId: 'client',
        number: paidOn,
        issuedOn: '2026-03-01',
        dueOn: paidOn,
        paidOn,
        amountPence: 100000,
        status: 'paid',
      })
    );
    const expenses = [
      expenseSchema.parse({
        id: 'expense',
        userId: 'owner',
        spentOn: '2026-04-05',
        amountPence: 10000,
        category: 'office',
        description: 'Software',
      }),
    ];
    const taxPayments = [
      taxPaymentSchema.parse({
        id: 'tax',
        userId: 'owner',
        taxYear: '2025/26',
        paidOn: '2026-07-31',
        kind: 'balancing',
        amountPence: 20000,
      }),
    ];
    const r = buildTaxYearReport(
      input({ invoices, expenses, taxPayments }),
      '2025/26'
    );
    expect(r.freelance).toMatchObject({
      incomePence: 100000,
      expensesPence: 10000,
      profitPence: 90000,
      taxPaidDuringYearPence: 0,
      taxPaidForLiabilityYearPence: 20000,
    });
  });
  it('marks empty sections honestly and keeps missing CSV amounts blank, not zero', () => {
    const r = buildTaxYearReport(
      input({ invoices: [], expenses: [], taxPayments: [] }),
      '2025/26'
    );
    expect(r.freelance?.hasRecords).toBe(false);
    expect(taxYearReportCsvRows(r)).toContainEqual(
      expect.objectContaining({
        section: 'taxable_interest',
        amount_pence: null,
        notes: 'Nothing recorded',
      })
    );
    expect(taxYearReportCsvRows(r)).toContainEqual(
      expect.objectContaining({
        section: 'balances',
        metric: 'opening_balance',
        amount_pence: null,
      })
    );
  });
  it('validates both path formats and defaults correctly on the April boundary', () => {
    expect(reportTaxYearFromPath('2025-26')).toBe('2025/26');
    expect(reportTaxYearFromPath('2025/26')).toBe('2025/26');
    expect(() => reportTaxYearFromPath('2025-27')).toThrow();
    expect(lastCompletedTaxYear('2026-04-05')).toBe('2024/25');
    expect(lastCompletedTaxYear('2026-04-06')).toBe('2025/26');
  });
  it('never represents today’s snapshot as a future opening balance', () => {
    const r = buildTaxYearReport(
      input({ snapshots: [snapshot('2026-10-01', 100000)] }),
      '2027/28'
    );
    expect(r.balances[0]).toMatchObject({
      openingPence: null,
      closingPence: null,
      changePence: null,
    });
    expect(r.taxableInterest.rows).toEqual([]);
  });
});
