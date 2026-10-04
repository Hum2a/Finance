import { z } from 'zod';
import { payrollPaymentSchema, payrollSourceSchema } from './payroll';
import { calendarDateSchema, taxYearSchema } from './savings';
import {
  projectPsa,
  psaRulesForTaxYear,
  savingsTaxRelief,
  type PsaContext,
} from './psa';
import { addCalendarMonths } from './calendar';
import { taxYearEndDate, ukTaxYear } from './tax-year';

const money = z.number().int().nonnegative().max(2_147_483_647);
const text = z.string().trim().min(1).max(200);
const notes = z.string().trim().max(4000).nullable().default(null);
export const invoiceStatusSchema = z.enum(['draft', 'sent', 'paid', 'void']);
export const EXPENSE_CATEGORIES = {
  office: 'Office equipment & software',
  communications: 'Phone & internet',
  travel: 'Business travel',
  professional: 'Professional fees',
  financial: 'Bank charges & finance',
  insurance: 'Business insurance',
  premises: 'Business premises',
  marketing: 'Advertising & marketing',
  training: 'Business training',
  staff: 'Staff & subcontractors',
  other: 'Other allowable costs',
} as const;
export const expenseCategorySchema = z.enum([
  'office',
  'communications',
  'travel',
  'professional',
  'financial',
  'insurance',
  'premises',
  'marketing',
  'training',
  'staff',
  'other',
]);
export const taxPaymentKindSchema = z.enum([
  'payment_on_account_1',
  'payment_on_account_2',
  'balancing',
  'other',
]);
export const clientInputSchema = z.object({ name: text, notes }).strict();
export const clientSchema = clientInputSchema.extend({
  id: z.string(),
  userId: z.string(),
  archivedAt: z.string().datetime().nullable(),
});
const invoiceFields = z
  .object({
    clientId: z.string().min(1),
    number: text,
    issuedOn: calendarDateSchema,
    dueOn: calendarDateSchema,
    paidOn: calendarDateSchema.nullable().default(null),
    amountPence: money.refine((v) => v > 0, 'Enter a positive amount.'),
    status: invoiceStatusSchema,
    notes,
  })
  .strict();
function invoiceValid(
  row: z.infer<typeof invoiceFields>,
  ctx: z.RefinementCtx
) {
  if (row.dueOn < row.issuedOn)
    ctx.addIssue({
      code: 'custom',
      path: ['dueOn'],
      message: 'Due date must be on or after issue date.',
    });
  if ((row.status === 'paid') !== (row.paidOn !== null))
    ctx.addIssue({
      code: 'custom',
      path: ['paidOn'],
      message: 'Only paid invoices must have a payment date.',
    });
  if (row.paidOn && row.paidOn < row.issuedOn)
    ctx.addIssue({
      code: 'custom',
      path: ['paidOn'],
      message: 'Payment date must be on or after issue date.',
    });
}
export const invoiceInputSchema = invoiceFields.superRefine(invoiceValid);
export const invoiceSchema = invoiceFields
  .extend({ id: z.string(), userId: z.string() })
  .superRefine(invoiceValid);
export const invoicePaidSchema = z
  .object({ paidOn: calendarDateSchema })
  .strict();
export const expenseInputSchema = z
  .object({
    spentOn: calendarDateSchema,
    amountPence: money.refine((v) => v > 0),
    category: expenseCategorySchema,
    description: text,
  })
  .strict();
export const expenseSchema = expenseInputSchema.extend({
  id: z.string(),
  userId: z.string(),
});
export const taxPaymentInputSchema = z
  .object({
    taxYear: taxYearSchema,
    kind: taxPaymentKindSchema,
    paidOn: calendarDateSchema,
    amountPence: money.refine((v) => v > 0),
  })
  .strict();
export const taxPaymentSchema = taxPaymentInputSchema.extend({
  id: z.string(),
  userId: z.string(),
});
export type Invoice = z.infer<typeof invoiceSchema>;
export type BusinessExpense = z.infer<typeof expenseSchema>;
export type TaxPayment = z.infer<typeof taxPaymentSchema>;
export const incomePreferencesSchema = z.object({
  taxPotAccountId: z.string().min(1).nullable().default(null),
  // Keys are the actual liability year (2025/26 means the 2025/26 bill), not the payment date.
  previousYearLiabilityPenceByYear: z
    .record(taxYearSchema, money.nullable())
    .default({}),
  taxCollectedAtSourcePenceByYear: z
    .record(taxYearSchema, money.nullable())
    .default({}),
  // Gross self-employment + property income from the HMRC return; overrides incomplete invoices.
  mtdQualifyingIncomePenceByYear: z
    .record(taxYearSchema, money.nullable())
    .default({}),
  // Yearly gross and PAYE. Monthly entry is converted to twelve equal months before it is stored.
  salaryGrossPenceByYear: z
    .record(taxYearSchema, money.nullable())
    .default({}),
  salaryPayePenceByYear: z
    .record(taxYearSchema, money.nullable())
    .default({}),
  salaryEntryByYear: z
    .record(taxYearSchema, z.enum(['monthly', 'annual']).nullable())
    .default({}),
  salaryRecordModeByYear: z.record(taxYearSchema, z.enum(['records', 'annual'])).default({}),
});
export type IncomePreferences = z.infer<typeof incomePreferencesSchema>;

export const SELF_ASSESSMENT_SOURCES = {
  income:
    'https://www.gov.uk/government/publications/rates-and-allowances-income-tax/income-tax-rates-and-allowances-current-and-past',
  nationalInsurance:
    'https://www.gov.uk/self-employed-national-insurance-rates',
  historicNationalInsurance:
    'https://www.gov.uk/government/publications/rates-and-allowances-national-insurance-contributions/rates-and-allowances-national-insurance-contributions',
  payments:
    'https://www.gov.uk/understand-self-assessment-bill/payments-on-account',
  filing: 'https://www.gov.uk/self-assessment-tax-returns/deadlines',
  mtd: 'https://www.gov.uk/guidance/find-out-if-and-when-you-need-to-use-making-tax-digital-for-income-tax',
  quarterly:
    'https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/send-quarterly-updates',
  expenses: 'https://www.gov.uk/expenses-if-youre-self-employed',
  basis: 'https://www.gov.uk/simpler-income-tax-cash-basis',
} as const;
type TaxRules = {
  personalAllowancePence: number;
  taperStartsPence: number;
  taperDivisor: number;
  basicLimitPence: number;
  higherLimitPence: number;
  incomeRatesBps: readonly [number, number, number];
  class4LowerPence: number;
  class4UpperPence: number;
  class4MainBps: number;
  class4UpperBps: number;
  compulsoryClass2: boolean;
  poaMinimumPence: number;
  poaSourceExemptionBps: number;
  poaInstalmentBps: number;
  paymentDates: readonly [string, string];
  filingDate: string;
  quarterlyDates: readonly string[];
  mtdThresholdPence: number | null;
  mtdBaseYearOffset: number;
  sourceUrls: readonly string[];
};
function rules(mtdThresholdPence: number | null): TaxRules {
  // England/Wales/NI rates. Verified GOV.UK URLs above; savings rates are separately configured in psa.ts.
  return {
    personalAllowancePence: 1_257_000,
    taperStartsPence: 10_000_000,
    taperDivisor: 2,
    basicLimitPence: 3_770_000,
    higherLimitPence: 12_514_000,
    incomeRatesBps: [2000, 4000, 4500],
    class4LowerPence: 1_257_000,
    class4UpperPence: 5_027_000,
    class4MainBps: 600,
    class4UpperBps: 200,
    compulsoryClass2: false,
    poaMinimumPence: 100_000,
    poaSourceExemptionBps: 8000,
    poaInstalmentBps: 5000,
    paymentDates: ['01-31', '07-31'],
    filingDate: '01-31',
    quarterlyDates: ['08-07', '11-07', '02-07', '05-07'],
    mtdThresholdPence,
    mtdBaseYearOffset: 2,
    sourceUrls: Object.values(SELF_ASSESSMENT_SOURCES),
  };
}
export const SELF_ASSESSMENT_RULES_BY_TAX_YEAR: Record<string, TaxRules> = {
  '2024/25': rules(null),
  '2025/26': rules(null),
  '2026/27': rules(5_000_000),
};
// The MTD phase-in is confirmed separately from future annual tax/NI rates.
export const MTD_THRESHOLDS_BY_TAX_YEAR: Record<string, number> = {
  '2026/27': 5_000_000,
  '2027/28': 3_000_000,
  '2028/29': 2_000_000,
};
export function selfAssessmentRulesForTaxYear(taxYear: string) {
  taxYearSchema.parse(taxYear);
  if (taxYear < '2024/25')
    throw new Error('Income tax estimates are available from 2024/25.');
  const known = SELF_ASSESSMENT_RULES_BY_TAX_YEAR[taxYear];
  const mtdYear = Object.keys(MTD_THRESHOLDS_BY_TAX_YEAR)
    .sort()
    .filter((y) => y <= taxYear)
    .at(-1);
  return {
    ...(known ?? SELF_ASSESSMENT_RULES_BY_TAX_YEAR['2026/27']!),
    mtdThresholdPence: mtdYear ? MTD_THRESHOLDS_BY_TAX_YEAR[mtdYear]! : null,
    assumed: !known,
  };
}
export function adjacentTaxYear(year: string, offset: number) {
  taxYearSchema.parse(year);
  return ukTaxYear(`${Number(year.slice(0, 4)) + offset}-04-06`);
}
/** Integer pence throughout; round half a penny upwards once per tax component. */
function roundTax(numerator: bigint) {
  return Number((numerator + 5000n) / 10000n);
}
function bandNumerator(
  from: number,
  to: number,
  config: TaxRules,
  rates: readonly number[]
) {
  const ends = [
    config.basicLimitPence,
    config.higherLimitPence,
    Number.MAX_SAFE_INTEGER,
  ];
  let start = 0,
    total = 0n;
  for (let i = 0; i < ends.length; i++) {
    const width = Math.max(0, Math.min(to, ends[i]!) - Math.max(from, start));
    total += BigInt(width) * BigInt(rates[i]!);
    start = ends[i]!;
  }
  return total;
}
export function freelanceProfit(
  invoices: readonly Invoice[],
  expenses: readonly BusinessExpense[],
  taxYear: string,
  asOf: string
) {
  const incomePence = invoices
    .filter(
      (r) =>
        r.status === 'paid' &&
        r.paidOn &&
        r.paidOn <= asOf &&
        ukTaxYear(r.paidOn) === taxYear
    )
    .reduce((s, r) => s + r.amountPence, 0);
  const expensesPence = expenses
    .filter((r) => r.spentOn <= asOf && ukTaxYear(r.spentOn) === taxYear)
    .reduce((s, r) => s + r.amountPence, 0);
  return {
    incomePence,
    expensesPence,
    profitPence: incomePence - expensesPence,
  };
}
export function freelanceProfitByYear(
  invoices: readonly Invoice[],
  expenses: readonly BusinessExpense[],
  asOf: string
) {
  const years = new Set([
    ...invoices
      .filter((r) => r.status === 'paid' && r.paidOn && r.paidOn <= asOf)
      .map((r) => ukTaxYear(r.paidOn!)),
    ...expenses
      .filter((r) => r.spentOn <= asOf)
      .map((r) => ukTaxYear(r.spentOn)),
  ]);
  return Object.fromEntries(
    [...years].map((y) => [
      y,
      Math.max(0, freelanceProfit(invoices, expenses, y, asOf).profitPence),
    ])
  );
}
export type SalaryEntry = 'monthly' | 'annual';

/** Monthly pay is twelve equal months of the tax year. The stored figure is always the yearly total. */
export function annualSalaryPence(entry: SalaryEntry, amountPence: number) {
  if (!Number.isSafeInteger(amountPence) || amountPence < 0)
    throw new Error('Money must be integer pence.');
  const annual = entry === 'monthly' ? amountPence * 12 : amountPence;
  if (!Number.isSafeInteger(annual) || annual > 2_147_483_647)
    throw new Error('Money must be integer pence.');
  return annual;
}

/** Half-up to the nearest penny. Exact halves round up. */
export function monthlySalaryPence(annualPence: number) {
  if (!Number.isSafeInteger(annualPence) || annualPence < 0)
    throw new Error('Money must be integer pence.');
  return Math.floor((annualPence + 6) / 12);
}

export function recordedSalary(
  map: Record<string, number | null> | undefined,
  year: string
) {
  const value = map?.[year];
  return typeof value === 'number' ? value : null;
}

export function employmentIncomeByYear(
  map: Record<string, number | null> | undefined
) {
  return Object.fromEntries(
    Object.entries(map ?? {}).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number'
    )
  );
}

export function estimateSelfAssessmentTax(
  profitPence: number,
  savingsInterestPence: number,
  taxYear: string,
  salaryPence = 0
) {
  if (
    !Number.isSafeInteger(profitPence) ||
    !Number.isSafeInteger(savingsInterestPence) ||
    savingsInterestPence < 0 ||
    !Number.isSafeInteger(salaryPence) ||
    salaryPence < 0
  )
    throw new Error('Money must be integer pence.');
  const config = selfAssessmentRulesForTaxYear(taxYear);
  const profit = Math.max(0, profitPence);
  const salary = salaryPence;
  const nonSavings = salary + profit;
  const pa = Math.max(
    0,
    config.personalAllowancePence -
      Number(
        BigInt(
          Math.max(
            0,
            nonSavings + savingsInterestPence - config.taperStartsPence
          )
        ) / BigInt(config.taperDivisor)
      )
  );
  const taxableNonSavings = Math.max(0, nonSavings - pa);
  const totalTaxable =
    taxableNonSavings +
    Math.max(0, savingsInterestPence - Math.max(0, pa - nonSavings));
  const band =
    totalTaxable > config.higherLimitPence
      ? 'additional'
      : totalTaxable > config.basicLimitPence
      ? 'higher'
      : 'basic';
  // Same relief helper as projectPsa, with actual paid interest for the allowance taper.
  const relief = savingsTaxRelief(
    taxYear,
    band,
    nonSavings,
    savingsInterestPence
  );
  const free = Math.min(
    Math.max(0, savingsInterestPence - relief.personalAllowanceAvailablePence),
    relief.allowancePence + relief.startingRateAvailablePence
  );
  const savingsRates = psaRulesForTaxYear(taxYear).savingsTaxRateBps;
  const incomeTaxPence = roundTax(
    bandNumerator(0, taxableNonSavings, config, config.incomeRatesBps)
  );
  const savingsTaxPence = roundTax(
    bandNumerator(taxableNonSavings + free, totalTaxable, config, [
      savingsRates.basic,
      savingsRates.higher,
      savingsRates.additional,
    ])
  );
  const niNumerator =
    BigInt(
      Math.max(
        0,
        Math.min(profit, config.class4UpperPence) - config.class4LowerPence
      )
    ) *
      BigInt(config.class4MainBps) +
    BigInt(Math.max(0, profit - config.class4UpperPence)) *
      BigInt(config.class4UpperBps);
  const class4Pence = roundTax(niNumerator);
  const niRate =
    profit < config.class4LowerPence
      ? 0
      : profit < config.class4UpperPence
      ? config.class4MainBps
      : config.class4UpperBps;
  const taxableAtNextPenny = Math.max(0, nonSavings + 1 - pa);
  const incomeRate =
    taxableAtNextPenny === 0
      ? 0
      : taxableAtNextPenny <= config.basicLimitPence
      ? config.incomeRatesBps[0]
      : taxableAtNextPenny <= config.higherLimitPence
      ? config.incomeRatesBps[1]
      : config.incomeRatesBps[2];
  const taperRate =
    nonSavings + savingsInterestPence >= config.taperStartsPence && pa > 0
      ? Number(BigInt(config.incomeRatesBps[1]) / BigInt(config.taperDivisor))
      : 0;
  return {
    incomeTaxPence,
    savingsTaxPence,
    class4Pence,
    totalPence: incomeTaxPence + savingsTaxPence + class4Pence,
    personalAllowancePence: pa,
    suggestedSetAsideBps: incomeRate + niRate + taperRate,
    rulesAssumed: config.assumed || psaRulesForTaxYear(taxYear).assumed,
  };
}
export function paymentsOnAccount(
  liabilityPence: number,
  collectedAtSourcePence: number,
  taxYear: string
) {
  const config = selfAssessmentRulesForTaxYear(taxYear);
  const source = Math.min(liabilityPence, collectedAtSourcePence);
  const net = Math.max(0, liabilityPence - source);
  const exempt =
    net < config.poaMinimumPence ||
    BigInt(source) * 10000n >
      BigInt(liabilityPence) * BigInt(config.poaSourceExemptionBps);
  return {
    required: !exempt,
    instalmentPence: exempt
      ? 0
      : roundTax(BigInt(net) * BigInt(config.poaInstalmentBps)),
  };
}

export type IncomeContext = PsaContext &
  Partial<IncomePreferences> & {
    invoices: Invoice[];
    expenses: BusinessExpense[];
    taxPayments: TaxPayment[];
    taxPotBalancePence: number | null;
    taxPotBalanceOn: string | null;
    salaryIncompleteByYear?: Record<string, boolean>;
  };
const deadlineSchema = z.object({
  key: z.string(),
  taxYear: taxYearSchema,
  kind: z.enum([
    'payment_on_account_1',
    'payment_on_account_2',
    'balancing',
    'filing',
    'mtd',
  ]),
  title: z.string(),
  dueOn: calendarDateSchema,
  amountPence: z.number().int().nonnegative(),
  paidPence: z.number().int().nonnegative(),
  outstandingPence: z.number().int().nonnegative(),
  estimated: z.boolean(),
});
export const selfAssessmentSummarySchema = z.object({
  taxYear: taxYearSchema,
  incomePence: z.number().int(),
  expensesPence: z.number().int(),
  profitPence: z.number().int(),
  incomeTaxPence: money,
  savingsTaxPence: money,
  savingsInterestPence: money,
  class4Pence: money,
  totalPence: money,
  personalAllowancePence: money,
  alreadyPaidPence: money,
  stillDuePence: money,
  creditPence: money,
  suggestedSetAsideBps: z.number().int(),
  rulesAssumed: z.boolean(),
  salaryGrossPence: money.nullable(),
  salaryMonthlyPence: money.nullable(),
  salaryPayePence: money.nullable(),
  salaryIncomplete: z.boolean().default(false),
  deadlines: z.array(deadlineSchema),
  previousLiabilityKnown: z.boolean(),
  mtdRequired: z.boolean(),
  mtdBaseTaxYear: taxYearSchema,
  mtdQualifyingIncomePence: money.nullable(),
  taxPot: z.object({
    accountId: z.string().nullable(),
    balancePence: z.number().int().nullable(),
    balanceOn: calendarDateSchema.nullable(),
    neededNext12MonthsPence: money,
    setAsideTargetToDatePence: money,
    surplusPence: z.number().int().nullable(),
  }),
  assumptions: z.array(z.string()),
});
export type SelfAssessmentSummary = z.infer<typeof selfAssessmentSummarySchema>;

export function summariseSelfAssessment(
  input: IncomeContext,
  taxYear = ukTaxYear(input.asOf)
): SelfAssessmentSummary {
  const config = selfAssessmentRulesForTaxYear(taxYear);
  const profitMap = freelanceProfitByYear(
    input.invoices,
    input.expenses,
    input.asOf
  );
  const interestFor = (year: string) =>
    projectPsa(
      {
        ...input,
        asOf: taxYearEndDate(year),
        entries: input.entries.filter(
          (r) => !r.isPlanned && r.contributedOn <= input.asOf
        ),
        estimatedFreelanceProfitPenceByYear: profitMap,
        employmentIncomePenceByYear: employmentIncomeByYear(
          input.salaryGrossPenceByYear
        ),
      },
      year
    ).usedPence;
  const salaryFor = (year: string) =>
    recordedSalary(input.salaryGrossPenceByYear, year);
  const payeFor = (year: string) =>
    recordedSalary(input.salaryPayePenceByYear, year);
  const liabilityFor = (year: string) => {
    const manual = input.previousYearLiabilityPenceByYear?.[year];
    if (manual != null) return manual;
    if (year < '2024/25') return 0;
    return estimateSelfAssessmentTax(
      freelanceProfit(input.invoices, input.expenses, year, input.asOf)
        .profitPence,
      interestFor(year),
      year,
      salaryFor(year) ?? 0
    ).totalPence;
  };
  const knownYear = (year: string) =>
    input.previousYearLiabilityPenceByYear?.[year] != null ||
    (!input.salaryIncompleteByYear?.[year] && (profitMap[year] != null || salaryFor(year) != null));
  const paidFor = (year: string) =>
    input.taxPayments.filter(
      (p) => p.taxYear === year && p.paidOn <= input.asOf
    );
  const sourceFor = (year: string) =>
    (input.taxCollectedAtSourcePenceByYear?.[year] ?? 0) +
    (payeFor(year) ?? 0);
  const current = freelanceProfit(
    input.invoices,
    input.expenses,
    taxYear,
    input.asOf
  );
  const interest = interestFor(taxYear);
  const gross = salaryFor(taxYear);
  const estimate = estimateSelfAssessmentTax(
    current.profitPence,
    interest,
    taxYear,
    gross ?? 0
  );
  const previous = adjacentTaxYear(taxYear, -1);
  const currentCalendarYear = ukTaxYear(input.asOf);
  const timelineYears = new Set([
    ...Object.keys(profitMap),
    ...Object.keys(input.previousYearLiabilityPenceByYear ?? {}),
    ...input.taxPayments.map((p) => p.taxYear),
    ...Object.keys(input.salaryGrossPenceByYear ?? {}).filter(
      (year) => salaryFor(year) != null
    ),
    taxYear,
    adjacentTaxYear(taxYear, 1),
    previous,
    currentCalendarYear,
    adjacentTaxYear(currentCalendarYear, -1),
    adjacentTaxYear(currentCalendarYear, 1),
  ]);
  const deadlines: SelfAssessmentSummary['deadlines'] = [];
  for (const year of [...timelineYears].sort()) {
    if (year < '2024/25') continue;
    const r = selfAssessmentRulesForTaxYear(year),
      start = Number(year.slice(0, 4));
    const prior = adjacentTaxYear(year, -1);
    const poa = paymentsOnAccount(liabilityFor(prior), sourceFor(prior), year);
    const liability =
      year === taxYear ? estimate.totalPence : liabilityFor(year);
    const netLiability = Math.max(0, liability - sourceFor(year));
    const amounts = [
      poa.instalmentPence,
      poa.instalmentPence,
      Math.max(0, netLiability - poa.instalmentPence * 2),
    ];
    const kinds = [
      'payment_on_account_1',
      'payment_on_account_2',
      'balancing',
    ] as const;
    const payments = paidFor(year);
    const totalPaid = payments.reduce((s, p) => s + p.amountPence, 0);
    const obligations = amounts.reduce((s, a) => s + a, 0);
    // Apply designated payments first; surplus and 'other' payments then settle oldest remaining bills.
    const assigned = kinds.map((kind, i) =>
      Math.min(
        amounts[i]!,
        payments
          .filter((p) => p.kind === kind)
          .reduce((s, p) => s + p.amountPence, 0)
      )
    );
    let credit = totalPaid - assigned.reduce((s, a) => s + a, 0);
    for (let i = 0; i < kinds.length; i++) {
      const extra = Math.min(credit, amounts[i]! - assigned[i]!);
      assigned[i]! += extra;
      credit -= extra;
    }
    // Advance payments can exceed this year's estimate. Keep them as advances, not additional liability.
    const dates = [
      `${start + 1}-${r.paymentDates[0]}`,
      `${start + 1}-${r.paymentDates[1]}`,
      `${start + 2}-${r.filingDate}`,
    ];
    for (let i = 0; i < kinds.length; i++) {
      if (amounts[i]! <= 0) continue;
      deadlines.push({
        key: `${year}:${kinds[i]}`,
        taxYear: year,
        kind: kinds[i]!,
        title: `${year} ${
          i === 2 ? 'balancing payment' : `payment on account ${i + 1}`
        }`,
        dueOn: dates[i]!,
        amountPence: amounts[i]!,
        paidPence: assigned[i]!,
        outstandingPence: amounts[i]! - assigned[i]!,
        estimated:
          year === taxYear ||
          !knownYear(year) ||
          !knownYear(prior) ||
          obligations > netLiability,
      });
    }
    if (
      knownYear(year) ||
      year === taxYear ||
      year === adjacentTaxYear(currentCalendarYear, -1)
    )
      deadlines.push({
        key: `${year}:filing`,
        taxYear: year,
        kind: 'filing',
        title: `${year} online filing deadline`,
        dueOn: `${start + 2}-${r.filingDate}`,
        amountPence: 0,
        paidPence: 0,
        outstandingPence: 0,
        estimated: false,
      });
    const base = adjacentTaxYear(year, -r.mtdBaseYearOffset);
    const qualifying =
      input.mtdQualifyingIncomePenceByYear?.[base] ??
      (profitMap[base] != null
        ? freelanceProfit(input.invoices, input.expenses, base, input.asOf)
            .incomePence
        : null);
    if (
      r.mtdThresholdPence != null &&
      qualifying != null &&
      qualifying > r.mtdThresholdPence
    ) {
      r.quarterlyDates.forEach((day, i) =>
        deadlines.push({
          key: `${year}:mtd:${i + 1}`,
          taxYear: year,
          kind: 'mtd',
          title: `${year} MTD quarterly update ${i + 1}`,
          dueOn: `${start + (i >= 2 ? 1 : 0)}-${day}`,
          amountPence: 0,
          paidPence: 0,
          outstandingPence: 0,
          estimated: false,
        })
      );
    }
  }
  const baseYear = adjacentTaxYear(taxYear, -config.mtdBaseYearOffset);
  const qualifying =
    input.mtdQualifyingIncomePenceByYear?.[baseYear] ??
    (profitMap[baseYear] != null
      ? freelanceProfit(input.invoices, input.expenses, baseYear, input.asOf)
          .incomePence
      : null);
  const alreadyPaid = paidFor(taxYear).reduce((s, p) => s + p.amountPence, 0);
  const net = Math.max(0, estimate.totalPence - sourceFor(taxYear));
  const stillDue = Math.max(0, net - alreadyPaid);
  const priorUnpaid = Math.max(
    0,
    liabilityFor(previous) -
      sourceFor(previous) -
      paidFor(previous).reduce((s, p) => s + p.amountPence, 0)
  );
  const next12Months = addCalendarMonths(input.asOf, 12);
  const needed = deadlines
    .filter((d) => d.dueOn <= next12Months)
    .reduce((s, d) => s + d.outstandingPence, 0);
  return {
    taxYear,
    ...current,
    ...estimate,
    salaryGrossPence: gross,
    salaryMonthlyPence: gross == null ? null : monthlySalaryPence(gross),
    salaryPayePence: gross == null ? null : input.salaryRecordModeByYear?.[taxYear] === 'records' ? payeFor(taxYear) : payeFor(taxYear) ?? 0,
    salaryIncomplete: !!(input.salaryIncompleteByYear?.[taxYear] || input.salaryIncompleteByYear?.[previous]),
    savingsInterestPence: interest,
    alreadyPaidPence: alreadyPaid,
    stillDuePence: stillDue,
    creditPence: Math.max(0, alreadyPaid - net),
    previousLiabilityKnown: knownYear(previous),
    deadlines: deadlines.sort(
      (a, b) => a.dueOn.localeCompare(b.dueOn) || a.key.localeCompare(b.key)
    ),
    mtdBaseTaxYear: baseYear,
    mtdQualifyingIncomePence: qualifying,
    mtdRequired:
      config.mtdThresholdPence != null &&
      qualifying != null &&
      qualifying > config.mtdThresholdPence,
    taxPot: {
      accountId: input.taxPotAccountId ?? null,
      balancePence: input.taxPotBalancePence,
      balanceOn: input.taxPotBalanceOn,
      neededNext12MonthsPence: needed,
      setAsideTargetToDatePence: stillDue + priorUnpaid,
      surplusPence:
        input.taxPotBalancePence == null
          ? null
          : input.taxPotBalancePence - needed,
    },
    assumptions: [
      'Estimates, not tax advice. England, Wales and Northern Ireland income-tax bands; cash basis: income when paid, expenses when spent.',
      'Uses logged income, allowable business expenses and posted savings interest only. No annualisation or future-interest tax is included.',
      ...(input.salaryIncompleteByYear?.[taxYear] ? ['Employment records are incomplete. This estimate includes only known gross pay and PAYE; add missing payslip details before relying on the tax estimate or tax pot. Net pay is never treated as gross pay.'] : []),
      ...(input.salaryIncompleteByYear?.[previous] ? [`${previous} payroll has missing gross pay or PAYE. Review that year's received payments to complete previous-year and tax-pot estimates.`] : []),
      `${input.salaryRecordModeByYear?.[taxYear] === 'records' ? 'Employment uses gross pay and PAYE from received payroll payments only, across all roles. Expected future payments are excluded.' : 'Employment uses the gross salary and PAYE entered for each tax year. A manual monthly figure means twelve equal months.'} PAYE reduces the amount still to set aside. Class 1 National Insurance is not part of this bill. Pensions, Gift Aid, property income, dividends, capital gains, student loans, historic loss relief and voluntary Class 2 are not modelled. Class 4 is charged on freelance profit only and assumes you are liable.`,
      'Payments on account use the previous tax-year bill, before payments on account, less tax collected at source. Confirm reductions and credits with HMRC.',
      'MTD is based on gross self-employment and property income from the relevant earlier return. Logged freelance income is used only when no HMRC figure is supplied; continuing obligations and exemptions need confirmation with HMRC.',
      ...(knownYear(previous)
        ? []
        : [
            `${previous} liability is unknown. Add the HMRC bill to make advance payments and the tax pot reliable.`,
          ]),
      ...(estimate.rulesAssumed
        ? [
            'Future tax or NI rates are not yet confirmed; the latest known rates are assumed.',
          ]
        : []),
    ],
  };
}
export const incomeResponseSchema = z.object({
  asOf: calendarDateSchema,
  clients: z.array(clientSchema),
  invoices: z.array(invoiceSchema),
  expenses: z.array(expenseSchema),
  taxPayments: z.array(taxPaymentSchema),
  payrollSources: z.array(payrollSourceSchema).default([]),
  payrollPayments: z.array(payrollPaymentSchema).default([]),
  accounts: z.array(z.object({ id: z.string(), name: z.string() })),
  preferences: incomePreferencesSchema,
  summary: selfAssessmentSummarySchema,
});
export type IncomeResponse = z.infer<typeof incomeResponseSchema>;
