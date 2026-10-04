import { describe, expect, it } from 'vitest';
import {
  annualSalaryPence,
  estimateSelfAssessmentTax,
  freelanceProfit,
  freelanceProfitByYear,
  invoiceInputSchema,
  monthlySalaryPence,
  paymentsOnAccount,
  summariseSelfAssessment,
  type IncomeContext,
  type Invoice,
} from './self-assessment';
import { accountCreateSchema, contributionCreateSchema } from './savings';
import { projectPsa } from './psa';
import {
  overdueInvoiceReminders,
  taxDeadlineReminders,
  taxPotReminders,
  newReminders,
} from './reminders';

const invoice = (overrides: Partial<Invoice> = {}): Invoice => ({
  id: 'i',
  userId: 'u',
  clientId: 'c',
  number: 'INV-1',
  issuedOn: '2026-04-01',
  dueOn: '2026-04-30',
  paidOn: '2026-10-01',
  amountPence: 2_500_000,
  status: 'paid',
  notes: null,
  ...overrides,
});
const context = (overrides: Partial<IncomeContext> = {}): IncomeContext => ({
  asOf: '2026-10-02',
  accounts: [],
  entries: [],
  snapshots: [],
  rates: [],
  invoices: [],
  expenses: [],
  taxPayments: [],
  taxPotAccountId: 'pot',
  taxPotBalancePence: 100_000,
  taxPotBalanceOn: '2026-10-02',
  ...overrides,
});
describe('cash-basis freelance tax', () => {
  it('recognises invoices when paid, expenses when spent, and excludes other statuses/future cash', () => {
    const rows = [
      invoice(),
      invoice({ id: 'draft', status: 'draft', paidOn: null }),
      invoice({ id: 'sent', status: 'sent', paidOn: null }),
      invoice({ id: 'void', status: 'void', paidOn: null }),
      invoice({ id: 'future', paidOn: '2026-11-01' }),
    ];
    const expenses = [
      {
        id: 'e',
        userId: 'u',
        spentOn: '2026-09-01',
        amountPence: 50_000,
        category: 'office' as const,
        description: 'Software',
      },
    ];
    expect(freelanceProfit(rows, expenses, '2026/27', '2026-10-02')).toEqual({
      incomePence: 2_500_000,
      expensesPence: 50_000,
      profitPence: 2_450_000,
    });
    expect(freelanceProfitByYear([], [], '2026-10-02')).toEqual({});
  });
  it('attributes cash on 5 and 6 April to different tax years', () => {
    const rows = [
      invoice({ id: 'a', paidOn: '2026-04-05' }),
      invoice({ id: 'b', paidOn: '2026-04-06' }),
    ];
    expect(freelanceProfit(rows, [], '2025/26', '2026-10-02').incomePence).toBe(
      2_500_000
    );
    expect(freelanceProfit(rows, [], '2026/27', '2026-10-02').incomePence).toBe(
      2_500_000
    );
  });
  it('calculates the allowance, basic/higher/additional bands and Class 4 boundaries', () => {
    expect(estimateSelfAssessmentTax(1_257_000, 0, '2026/27').totalPence).toBe(
      0
    );
    expect(estimateSelfAssessmentTax(2_500_000, 0, '2026/27')).toMatchObject({
      incomeTaxPence: 248_600,
      class4Pence: 74_580,
      totalPence: 323_180,
      suggestedSetAsideBps: 2600,
    });
    expect(estimateSelfAssessmentTax(5_027_000, 0, '2026/27')).toMatchObject({
      incomeTaxPence: 754_000,
      class4Pence: 226_200,
    });
    expect(estimateSelfAssessmentTax(5_027_100, 0, '2026/27')).toMatchObject({
      incomeTaxPence: 754_040,
      class4Pence: 226_202,
    });
    expect(estimateSelfAssessmentTax(12_514_100, 0, '2026/27')).toMatchObject({
      incomeTaxPence: 4_251_645,
      suggestedSetAsideBps: 4700,
    });
  });
  it('tapers personal allowance and suggests the effective marginal rate', () => {
    expect(estimateSelfAssessmentTax(11_000_000, 0, '2026/27')).toMatchObject({
      personalAllowancePence: 757_000,
      incomeTaxPence: 3_343_200,
      suggestedSetAsideBps: 6200,
    });
    expect(
      estimateSelfAssessmentTax(12_514_000, 0, '2026/27').personalAllowancePence
    ).toBe(0);
    expect(estimateSelfAssessmentTax(-100_000, 0, '2026/27').totalPence).toBe(
      0
    );
    expect(() => estimateSelfAssessmentTax(100.5, 0, '2026/27')).toThrow(
      'integer pence'
    );
  });
  it('charges income tax on salary plus profit, and Class 4 on profit only', () => {
    const profitOnly = estimateSelfAssessmentTax(2_500_000, 0, '2026/27');
    const withSalary = estimateSelfAssessmentTax(
      2_500_000,
      0,
      '2026/27',
      1_257_000
    );
    expect(withSalary.class4Pence).toBe(profitOnly.class4Pence);
    expect(withSalary.incomeTaxPence).toBe(500_000);
    expect(withSalary.personalAllowancePence).toBe(1_257_000);
    expect(
      estimateSelfAssessmentTax(0, 0, '2026/27', 1_257_000)
        .suggestedSetAsideBps
    ).toBe(2000);
  });
  it('stores a monthly salary as twelve months and reduces the amount still due by PAYE', () => {
    expect(annualSalaryPence('monthly', 300_000)).toBe(3_600_000);
    expect(monthlySalaryPence(3_600_000)).toBe(300_000);
    expect(monthlySalaryPence(6)).toBe(1);
    const withoutPaye = summariseSelfAssessment(
      context({ salaryGrossPenceByYear: { '2026/27': 4_000_000 } })
    );
    const withPaye = summariseSelfAssessment(
      context({
        salaryGrossPenceByYear: { '2026/27': 4_000_000 },
        salaryPayePenceByYear: { '2026/27': 400_000 },
      })
    );
    expect(withoutPaye).toMatchObject({
      salaryGrossPence: 4_000_000,
      salaryMonthlyPence: monthlySalaryPence(4_000_000),
      salaryPayePence: 0,
      class4Pence: 0,
      incomeTaxPence: 548_600,
      stillDuePence: 548_600,
      previousLiabilityKnown: false,
    });
    expect(withPaye.stillDuePence).toBe(148_600);
    expect(withPaye.previousLiabilityKnown).toBe(false);
    expect(
      summariseSelfAssessment(
        context({
          salaryGrossPenceByYear: { '2025/26': 4_000_000 },
          salaryPayePenceByYear: { '2025/26': 400_000 },
        })
      ).previousLiabilityKnown
    ).toBe(true);
    const relief = projectPsa({
      ...context(),
      estimatedFreelanceProfitPenceByYear: { '2026/27': 6_000_000 },
      employmentIncomePenceByYear: { '2026/27': 1_000_000 },
    });
    expect(relief).toMatchObject({
      incomeSource: 'salary',
      otherIncomePence: 7_000_000,
    });
  });
  it('reuses starting-rate/PSA relief and stacks savings across bands at the correct annual rates', () => {
    expect(
      estimateSelfAssessmentTax(1_000_000, 500_000, '2026/27').savingsTaxPence
    ).toBe(0);
    expect(
      estimateSelfAssessmentTax(6_000_000, 60_000, '2026/27').savingsTaxPence
    ).toBe(4000);
    expect(
      estimateSelfAssessmentTax(6_000_000, 60_000, '2027/28').savingsTaxPence
    ).toBe(4200);
    // £50,000 profit + £1,000 interest: higher-rate PSA; £500 taxed at higher rate.
    expect(
      estimateSelfAssessmentTax(5_000_000, 100_000, '2026/27').savingsTaxPence
    ).toBe(20_000);
  });
  it('requires POAs at exactly £1,000, with a strictly-more-than-80% source exemption', () => {
    expect(paymentsOnAccount(99_999, 0, '2026/27')).toEqual({
      required: false,
      instalmentPence: 0,
    });
    expect(paymentsOnAccount(100_000, 0, '2026/27')).toEqual({
      required: true,
      instalmentPence: 50_000,
    });
    expect(paymentsOnAccount(1_000_000, 800_000, '2026/27')).toEqual({
      required: true,
      instalmentPence: 100_000,
    });
    expect(paymentsOnAccount(1_000_000, 800_001, '2026/27').required).toBe(
      false
    );
  });
  it('rejects inconsistent paid/date pairs and backwards invoice dates', () => {
    const { id: _id, userId: _user, ...fields } = invoice();
    expect(
      invoiceInputSchema.safeParse({ ...fields, status: 'sent' }).success
    ).toBe(false);
    expect(
      invoiceInputSchema.safeParse({ ...fields, dueOn: '2026-03-01' }).success
    ).toBe(false);
  });
});
describe('bills, payments and tax pot', () => {
  it('keeps the upcoming filing deadline when the previous year is unknown', () => {
    const result = summariseSelfAssessment(context());
    expect(result.previousLiabilityKnown).toBe(false);
    expect(
      result.deadlines.find((d) => d.key === '2025/26:filing')
    ).toMatchObject({ dueOn: '2027-01-31', kind: 'filing' });
  });
  it('keeps January advances and balancing payments separate and applies recorded payments once', () => {
    const result = summariseSelfAssessment(
      context({
        invoices: [invoice()],
        previousYearLiabilityPenceByYear: { '2024/25': 0, '2025/26': 200_000 },
        taxPayments: [
          {
            id: 'p',
            userId: 'u',
            taxYear: '2026/27',
            kind: 'payment_on_account_1',
            paidOn: '2026-09-01',
            amountPence: 100_000,
          },
        ],
      })
    );
    const bills = result.deadlines.filter((d) => d.taxYear === '2026/27');
    expect(bills.find((d) => d.kind === 'payment_on_account_1')).toMatchObject({
      dueOn: '2027-01-31',
      amountPence: 100_000,
      outstandingPence: 0,
    });
    expect(bills.find((d) => d.kind === 'payment_on_account_2')).toMatchObject({
      dueOn: '2027-07-31',
      outstandingPence: 100_000,
    });
    expect(bills.find((d) => d.kind === 'balancing')).toMatchObject({
      dueOn: '2028-01-31',
      outstandingPence: 123_180,
    });
    expect(result).toMatchObject({
      alreadyPaidPence: 100_000,
      stillDuePence: 223_180,
      previousLiabilityKnown: true,
    });
    expect(result.taxPot).toMatchObject({
      neededNext12MonthsPence: 300_000,
      surplusPence: -200_000,
      setAsideTargetToDatePence: 423_180,
    });
  });
  it('settles the oldest bill with other payments and preserves excess as credit', () => {
    const result = summariseSelfAssessment(
      context({
        invoices: [invoice()],
        taxPayments: [
          {
            id: 'p',
            userId: 'u',
            taxYear: '2026/27',
            kind: 'other',
            paidOn: '2026-10-01',
            amountPence: 400_000,
          },
        ],
      })
    );
    expect(result).toMatchObject({ stillDuePence: 0, creditPence: 76_820 });
    expect(
      result.deadlines
        .filter((d) => d.taxYear === '2026/27')
        .reduce((s, d) => s + d.outstandingPence, 0)
    ).toBe(0);
  });
  it('uses the MTD base-year gross amount, strict threshold, and all four deadlines', () => {
    const input = context({
      mtdQualifyingIncomePenceByYear: { '2024/25': 5_000_001 },
    });
    const result = summariseSelfAssessment(input);
    expect(result).toMatchObject({
      mtdRequired: true,
      mtdBaseTaxYear: '2024/25',
    });
    expect(
      result.deadlines
        .filter((d) => d.taxYear === '2026/27' && d.kind === 'mtd')
        .map((d) => d.dueOn)
    ).toEqual(['2026-08-07', '2026-11-07', '2027-02-07', '2027-05-07']);
    expect(
      summariseSelfAssessment(
        context({ mtdQualifyingIncomePenceByYear: { '2024/25': 5_000_000 } })
      ).mtdRequired
    ).toBe(false);
    expect(
      summariseSelfAssessment(context()).mtdQualifyingIncomePence
    ).toBeNull();
    expect(
      summariseSelfAssessment(
        context({ mtdQualifyingIncomePenceByYear: { '2026/27': 2_000_001 } }),
        '2028/29'
      ).mtdRequired
    ).toBe(true);
  });
  it('includes only posted, non-ISA savings interest and feeds profit to PSA', () => {
    const account = (id: string, isa: boolean) => ({
      ...accountCreateSchema.parse({
        providerId: 'bank',
        name: id,
        type: isa ? 'cash_isa' : 'easy_access',
        isIsa: isa,
        isaType: isa ? 'cash' : null,
        openedOn: '2026-04-06',
      }),
      id,
      userId: 'u',
      createdAt: '2026-04-06T00:00:00Z',
    });
    const entry = (id: string, accountId: string, planned = false) => ({
      ...contributionCreateSchema.parse({
        accountId,
        kind: 'interest',
        contributedOn: '2026-09-01',
        taxYear: '2026/27',
        amountPence: 60_000,
        isaTreatment: 'none',
        isPlanned: planned,
      }),
      id,
      userId: 'u',
    });
    const input = context({
      invoices: [invoice({ amountPence: 6_000_000 })],
      accounts: [account('cash', false), account('isa', true)],
      entries: [
        entry('a', 'cash'),
        entry('b', 'isa'),
        entry('plan', 'cash', true),
      ],
    });
    expect(summariseSelfAssessment(input)).toMatchObject({
      savingsInterestPence: 60_000,
      savingsTaxPence: 4000,
    });
    const projected = projectPsa({
      ...input,
      otherIncomePenceByYear: { '2026/27': 1_000_000 },
      estimatedFreelanceProfitPenceByYear: freelanceProfitByYear(
        input.invoices,
        [],
        input.asOf
      ),
    });
    expect(projected).toMatchObject({
      incomeSource: 'freelance',
      otherIncomePence: 6_000_000,
      startingRateAvailablePence: 0,
    });
  });
  it('flags incomplete payroll and suppresses amount-based reminders while retaining filing dates', () => {
    const input = { ...context({ asOf: '2027-01-01', salaryGrossPenceByYear: { '2026/27': 3_000_000 }, salaryIncompleteByYear: { '2026/27': true }, previousYearLiabilityPenceByYear: { '2025/26': 200_000 } }), providers: [] };
    expect(summariseSelfAssessment(input).salaryIncomplete).toBe(true);
    expect(summariseSelfAssessment({ ...input, salaryRecordModeByYear: { '2026/27': 'records' } }).salaryPayePence).toBeNull();
    expect(summariseSelfAssessment(input).assumptions.some((note) => note.includes('Employment records are incomplete'))).toBe(true);
    expect(taxPotReminders(input)).toEqual([]);
    expect(taxDeadlineReminders(input).every((r) => !r.key.includes('payment_on_account'))).toBe(true);
    expect(taxDeadlineReminders(input).some((r) => r.key.includes('filing'))).toBe(true);
    expect(summariseSelfAssessment(context({ salaryGrossPenceByYear: { '2025/26': 3_000_000 }, salaryIncompleteByYear: { '2025/26': true } })).previousLiabilityKnown).toBe(false);
  });
  it('creates stable reminder keys for tax deadlines, overdue invoices and weekly pot shortfalls', () => {
    const reminderInput = {
      ...context({
        asOf: '2027-01-01',
        invoices: [
          invoice({ status: 'sent', paidOn: null, dueOn: '2026-12-18' }),
        ],
        previousYearLiabilityPenceByYear: { '2025/26': 200_000 },
      }),
      providers: [],
    };
    expect(
      taxDeadlineReminders(reminderInput).some(
        (r) => r.key === 'tax-deadline:2026/27:payment_on_account_1:30'
      )
    ).toBe(true);
    expect(overdueInvoiceReminders(reminderInput)[0]).toMatchObject({
      key: 'invoice-overdue:i:2026-12-18',
      type: 'invoiceOverdue',
    });
    expect(taxPotReminders(reminderInput)[0]?.key).toBe(
      'tax-pot:pot:2026-12-28'
    );
    const monday = taxPotReminders({ ...reminderInput, asOf: '2027-01-04' });
    expect(
      newReminders(
        monday,
        [{ key: 'tax-pot:pot:2026-12-28', sentOn: '2027-01-03' }],
        '2027-01-04'
      )
    ).toEqual([]);
    expect(
      taxPotReminders({ ...reminderInput, taxPotBalancePence: null })
    ).toEqual([]);
  });
});
