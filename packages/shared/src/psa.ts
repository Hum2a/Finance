import { z } from 'zod';
import { activityBalances, type ActivityResponse } from './activity';
import { addCalendarDays, addCalendarMonths } from './calendar';
import { projectRegularSaverInterest, scheduledDepositDates } from './interest';
import { currentAerBps } from './overview';
import { accountCategory } from './net-worth';
import {
  calendarDateSchema,
  taxYearSchema,
  type SavingsAccount,
} from './savings';
import { taxYearEndDate, ukTaxYear } from './tax-year';

export const taxBandSchema = z.enum(['basic', 'higher', 'additional']);
export type TaxBand = z.infer<typeof taxBandSchema>;
export const taxPreferencesSchema = z.object({
  taxBandByYear: z.record(taxYearSchema, taxBandSchema).default({}),
  otherIncomePenceByYear: z
    .record(
      taxYearSchema,
      z.number().int().nonnegative().max(2_147_483_647).nullable()
    )
    .default({}),
});
export type TaxPreferences = z.infer<typeof taxPreferencesSchema>;
export const taxPreferencesUpdateSchema = taxPreferencesSchema
  .partial()
  .strict();

export const PSA_SOURCE_URLS = {
  allowances:
    'https://www.gov.uk/apply-tax-free-interest-on-savings/how-much-is-tax-free',
  personalAllowance: 'https://www.gov.uk/income-tax-rates',
  historicAllowances:
    'https://www.gov.uk/government/publications/rates-and-allowances-income-tax/income-tax-rates-and-allowances-current-and-past',
  historic2017:
    'https://www.gov.uk/government/publications/autumn-budget-2017-overview-of-tax-legislation-and-rates-ootlar/annex-a-rates-and-allowances',
  historic2019:
    'https://www.gov.uk/government/publications/income-tax-personal-allowance-and-basic-rate-limit-from-2019-to-2020/income-tax-personal-allowance-and-basic-rate-limit-from-2019-20',
  savingsRates:
    'https://www.gov.uk/government/publications/income-tax-changes-to-tax-rates-for-property-savings-and-dividend-income/income-tax-changes-to-tax-rates-for-property-savings-and-dividend-income',
  paymentDates:
    'https://www.gov.uk/hmrc-internal-manuals/savings-and-investment-manual/saim2440',
} as const;
type PsaRules = {
  allowancePence: Record<TaxBand, number>;
  savingsTaxRateBps: Record<TaxBand, number>;
  startingRateMaxPence: number;
  personalAllowancePence: number;
  taperStartsPence: number;
  sourceUrls: readonly string[];
};
function rules(personalAllowancePence: number, post2027 = false): PsaRules {
  return {
    allowancePence: { basic: 100_000, higher: 50_000, additional: 0 },
    // Finance Act 2026 s5 confirms the 2027/28 rates, not just the Budget announcement.
    // https://www.legislation.gov.uk/ukpga/2026/11/section/5/enacted
    savingsTaxRateBps: post2027
      ? { basic: 2200, higher: 4200, additional: 4700 }
      : { basic: 2000, higher: 4000, additional: 4500 },
    startingRateMaxPence: 500_000,
    personalAllowancePence,
    taperStartsPence: 10_000_000,
    sourceUrls: Object.values(PSA_SOURCE_URLS),
  };
}
export const PSA_RULES_BY_TAX_YEAR: Record<string, PsaRules> = {
  '2017/18': rules(1_150_000),
  '2018/19': rules(1_185_000),
  '2019/20': rules(1_250_000),
  '2020/21': rules(1_250_000),
  '2021/22': rules(1_257_000),
  '2022/23': rules(1_257_000),
  '2023/24': rules(1_257_000),
  '2024/25': rules(1_257_000),
  '2025/26': rules(1_257_000),
  '2026/27': rules(1_257_000),
  '2027/28': rules(1_257_000, true),
};
export function psaRulesForTaxYear(taxYear: string) {
  taxYearSchema.parse(taxYear);
  const last = Object.keys(PSA_RULES_BY_TAX_YEAR).sort().at(-1)!;
  const known = PSA_RULES_BY_TAX_YEAR[taxYear];
  if (!known && taxYear < last)
    throw new Error(`Savings tax rules are not configured for ${taxYear}.`);
  return { ...(known ?? PSA_RULES_BY_TAX_YEAR[last]!), assumed: !known };
}

/** Shared PSA/starting-rate relief for actual tax and interest projections; integer pence. */
export function savingsTaxRelief(taxYear: string, band: TaxBand, otherIncome: number | null, interestPence: number) {
  const config = psaRulesForTaxYear(taxYear);
  const taper = otherIncome == null ? 0 : Math.max(0, otherIncome + interestPence - config.taperStartsPence);
  const personalAllowancePence = Math.max(0, config.personalAllowancePence - Number(BigInt(taper) / 2n));
  const personalAllowanceAvailablePence = otherIncome == null ? 0 : Math.max(0, personalAllowancePence - otherIncome);
  const startingRateAvailablePence = otherIncome == null ? 0 : Math.max(0, config.startingRateMaxPence - Math.max(0, otherIncome - personalAllowancePence));
  const allowancePence = config.allowancePence[band];
  return { personalAllowancePence, personalAllowanceAvailablePence, startingRateAvailablePence, allowancePence, totalAllowancePence: allowancePence + startingRateAvailablePence + personalAllowanceAvailablePence };
}

const penny = z.number().int();
const paymentSchema = z.object({
  accountId: z.string(),
  name: z.string(),
  date: calendarDateSchema,
  amountPence: penny,
  source: z.enum(['paid', 'planned', 'estimated']),
  maturity: z.boolean(),
});
export const psaResponseSchema = z.object({
  taxYear: taxYearSchema,
  taxBand: taxBandSchema,
  bandAssumed: z.boolean(),
  rulesAssumed: z.boolean(),
  otherIncomePence: penny.nullable(),
  incomeSource: z.enum(['manual', 'freelance', 'salary', 'unknown']),
  allowancePence: penny,
  startingRateAvailablePence: penny,
  personalAllowancePence: penny,
  personalAllowanceAvailablePence: penny,
  totalAllowancePence: penny,
  usedPence: penny,
  plannedPence: penny,
  estimatedPence: penny,
  projectedTotalPence: penny,
  projectedExcessPence: penny,
  estimatedTaxPence: penny,
  savingsTaxRateBps: penny,
  accounts: z.array(
    z.object({
      accountId: z.string(),
      name: z.string(),
      usedPence: penny,
      projectedPence: penny,
    })
  ),
  maturities: z.array(paymentSchema.extend({ tipsOver: z.boolean() })),
  assumptions: z.array(z.string()),
  missingAccountIds: z.array(z.string()),
});
export type PsaSummary = z.infer<typeof psaResponseSchema>;
type Payment = z.infer<typeof paymentSchema>;
export type PsaContext = Pick<
  ActivityResponse,
  'asOf' | 'accounts' | 'entries' | 'snapshots' | 'rates'
> &
  Partial<TaxPreferences> & {
    estimatedFreelanceProfitPenceByYear?: Record<string, number>;
    employmentIncomePenceByYear?: Record<string, number>;
    salaryIncompleteByYear?: Record<string, boolean>;
  };

/** Taxable cash savings only. ISA, pension growth and interest on liabilities are excluded. */
export function isTaxableSavingsAccount(
  account: Pick<SavingsAccount, 'isIsa' | 'type'>
) {
  return !account.isIsa && accountCategory(account) === 'cash';
}

/** Forecasts payments, never reclassifies daily accrual as actual taxable interest. */
export function projectPsa(
  input: PsaContext,
  taxYear = ukTaxYear(input.asOf)
): PsaSummary {
  const config = psaRulesForTaxYear(taxYear);
  const from = `${taxYear.slice(0, 4)}-04-06`;
  const end = taxYearEndDate(taxYear);
  const band = input.taxBandByYear?.[taxYear] ?? 'basic';
  const freelance = input.estimatedFreelanceProfitPenceByYear?.[taxYear];
  const salary = input.employmentIncomePenceByYear?.[taxYear];
  const otherIncome =
    freelance != null || salary != null
      ? (freelance ?? 0) + (salary ?? 0)
      : input.otherIncomePenceByYear?.[taxYear] ?? null;
  const accounts = input.accounts.filter(isTaxableSavingsAccount);
  const payments: Payment[] = [];
  const assumptions = new Set<string>([
    'Only interest paid or credited in this tax year counts; ISA interest is excluded.',
    'Estimated tax uses your selected band; update it if savings income changes your band.',
  ]);
  if (otherIncome == null)
    assumptions.add(
      'Other income is unknown: no starting-rate or unused personal-allowance relief is assumed.'
    );
  else
    assumptions.add(
      salary != null
        ? 'Other income is employment salary plus freelance profit, before savings interest. Pension, Gift Aid and property income are not modelled.'
        : 'Other income is treated as adjusted income before adding savings interest; pension and Gift Aid adjustments are not modelled.'
    );
  if (config.assumed)
    assumptions.add(
      'Future savings tax rules are not yet confirmed; the latest confirmed rules are assumed.'
    );
  const missingAccountIds: string[] = [];
  if (input.salaryIncompleteByYear?.[taxYear]) assumptions.add('Employment payslip details are incomplete. Savings tax relief uses only known gross income; net pay is not gross pay.');
  for (const account of accounts) {
    const logged = input.entries.filter(
      (row) =>
        row.accountId === account.id &&
        row.kind === 'interest' &&
        (row.isPlanned || row.contributedOn <= input.asOf)
    );
    for (const entry of logged) {
      if (
        entry.taxYear !== taxYear ||
        entry.contributedOn < from ||
        entry.contributedOn > end ||
        (!entry.isPlanned && entry.contributedOn > input.asOf)
      )
        continue;
      payments.push({
        accountId: account.id,
        name: account.name,
        date: entry.contributedOn,
        amountPence: entry.amountPence,
        source: entry.isPlanned ? 'planned' : 'paid',
        maturity: account.maturesOn === entry.contributedOn,
      });
    }
    if (account.archivedAt || account.status !== 'active' || end <= input.asOf)
      continue;
    const frequency = account.interestPayment;
    if (frequency === 'at_maturity' && !account.maturesOn) {
      missingAccountIds.push(account.id);
      continue;
    }
    const periods = paymentPeriods(account, end);
    for (const period of periods) {
      if (period.to < from || period.to > end || period.to <= input.asOf)
        continue;
      // A logged or planned payment replaces the whole estimate for that payment period.
      if (
        logged.some(
          (row) =>
            row.contributedOn > period.from && row.contributedOn <= period.to
        )
      )
        continue;
      const amount = projectedPayment(input, account, period.from, period.to);
      if (amount == null) {
        if (!missingAccountIds.includes(account.id))
          missingAccountIds.push(account.id);
        continue;
      }
      if (amount <= 0) continue;
      payments.push({
        accountId: account.id,
        name: account.name,
        date: period.to,
        amountPence: amount,
        source: 'estimated',
        maturity: frequency === 'at_maturity',
      });
    }
  }
  if (payments.some((row) => row.source === 'estimated')) {
    assumptions.add(
      'Monthly payments are assumed at month end; annual payments on the opening anniversary. Confirm actual dates in Activity.'
    );
    assumptions.add(
      'Cash balances and the last recorded rate are held constant in the future. AER is approximated as daily simple interest, rounded once per payment.'
    );
    assumptions.add(
      'Regular savers use the shared deposit projection, including scheduled future monthly deposits; the final partial month follows that projection.'
    );
  }
  if (missingAccountIds.length)
    assumptions.add(
      `${missingAccountIds.length} account(s) could not be projected because a balance, rate or maturity date is missing.`
    );
  const sum = (source: Payment['source']) =>
    payments
      .filter((row) => row.source === source)
      .reduce((total, row) => total + row.amountPence, 0);
  const used = sum('paid'),
    planned = sum('planned'),
    estimated = sum('estimated');
  const total = used + planned + estimated;
  const relief = savingsTaxRelief(taxYear, band, otherIncome, total);
  const personalAllowance = relief.personalAllowancePence;
  const unusedPersonal = relief.personalAllowanceAvailablePence;
  const startingRate = relief.startingRateAvailablePence;
  const allowance = relief.allowancePence;
  const taxFree = relief.totalAllowancePence;
  const excess = Math.max(0, total - taxFree);
  let running = used;
  const maturities: PsaSummary['maturities'] = [];
  for (const row of payments
    .filter((payment) => payment.source !== 'paid')
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.accountId.localeCompare(b.accountId)
    )) {
    const before = running;
    running += row.amountPence;
    if (row.maturity)
      maturities.push({
        ...row,
        tipsOver: before <= taxFree && running > taxFree,
      });
  }
  return {
    taxYear,
    taxBand: band,
    bandAssumed: input.taxBandByYear?.[taxYear] == null,
    rulesAssumed: config.assumed,
    otherIncomePence: otherIncome,
    incomeSource:
      salary != null
        ? 'salary'
        : freelance != null
        ? 'freelance'
        : otherIncome != null
        ? 'manual'
        : 'unknown',
    allowancePence: allowance,
    startingRateAvailablePence: startingRate,
    personalAllowancePence: personalAllowance,
    personalAllowanceAvailablePence: unusedPersonal,
    totalAllowancePence: taxFree,
    usedPence: used,
    plannedPence: planned,
    estimatedPence: estimated,
    projectedTotalPence: total,
    projectedExcessPence: excess,
    estimatedTaxPence: Number(
      (BigInt(excess) * BigInt(config.savingsTaxRateBps[band]) + 5000n) / 10000n
    ),
    savingsTaxRateBps: config.savingsTaxRateBps[band],
    accounts: accounts
      .map((account) => ({
        accountId: account.id,
        name: account.name,
        usedPence: payments
          .filter(
            (row) => row.accountId === account.id && row.source === 'paid'
          )
          .reduce((sum, row) => sum + row.amountPence, 0),
        projectedPence: payments
          .filter((row) => row.accountId === account.id)
          .reduce((sum, row) => sum + row.amountPence, 0),
      }))
      .filter((row) => row.projectedPence > 0)
      .sort((a, b) => b.projectedPence - a.projectedPence),
    maturities,
    assumptions: [...assumptions],
    missingAccountIds,
  };
}

function paymentPeriods(account: SavingsAccount, end: string) {
  const start = account.openedOn;
  if (account.interestPayment === 'at_maturity')
    return account.maturesOn ? [{ from: start, to: account.maturesOn }] : [];
  const dates: string[] = [];
  if (account.interestPayment === 'annually') {
    for (let month = 12; ; month += 12) {
      const date = addCalendarMonths(account.openedOn, month);
      if (date > end || (account.maturesOn && date > account.maturesOn)) break;
      dates.push(date);
    }
  } else {
    for (
      let cursor = `${account.openedOn.slice(0, 7)}-01`;
      cursor <= end;
      cursor = addCalendarMonths(cursor, 1)
    ) {
      const lastDay = addCalendarDays(addCalendarMonths(cursor, 1), -1);
      if (account.maturesOn && lastDay > account.maturesOn) break;
      dates.push(lastDay);
    }
  }
  // Closing a term between normal payment dates releases its last accrued interest.
  if (
    account.maturesOn &&
    account.maturesOn <= end &&
    !dates.includes(account.maturesOn)
  )
    dates.push(account.maturesOn);
  let previous = start;
  return dates.sort().map((date) => {
    const period = { from: previous, to: date };
    previous = date;
    return period;
  });
}
function projectedPayment(
  input: PsaContext,
  account: SavingsAccount,
  from: string,
  to: string
): number | null {
  const rates = input.rates.filter((row) => row.accountId === account.id);
  if (!rates.length) return null;
  if (account.type === 'regular_saver') {
    const deposits = input.entries.filter(
      (row) =>
        row.accountId === account.id &&
        ['deposit', 'transfer_in'].includes(row.kind) &&
        row.amountPence > 0 &&
        (row.isPlanned || row.contributedOn <= input.asOf)
    );
    const made = new Set(deposits.map((row) => row.contributedOn.slice(0, 7)));
    const assumed =
      account.depositDay && account.monthlyLimitPence
        ? scheduledDepositDates(account.openedOn, account.depositDay, 12)
            .filter(
              (date) =>
                date > input.asOf && date <= to && !made.has(date.slice(0, 7))
            )
            .map((contributedOn) => ({
              contributedOn,
              amountPence: account.monthlyLimitPence!,
            }))
        : [];
    const payments = [...deposits, ...assumed];
    if (!payments.length) return null;
    return (
      projectRegularSaverInterest({
        maturesOn: to,
        deposits: payments,
        rates,
      }) -
      projectRegularSaverInterest({
        maturesOn: from,
        deposits: payments,
        rates,
      })
    );
  }
  const balances =
    activityBalances({
      from: addCalendarDays(from, 1),
      to,
      accountIds: [account.id],
      snapshots: input.snapshots.filter((row) => row.recordedOn <= input.asOf),
      entries: input.entries.filter((row) => row.contributedOn <= input.asOf),
    }).byAccount[account.id] ?? [];
  // Exact rational arithmetic for money. One denominator handles leap and ordinary years.
  const denominator = 10_000n * 365n * 366n;
  let numerator = 0n;
  for (const day of balances) {
    const aer = currentAerBps(rates, day.date);
    if (day.balancePence == null || aer == null) return null;
    const year = Number(day.date.slice(0, 4));
    const days =
      year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 366n : 365n;
    numerator +=
      BigInt(Math.max(0, day.balancePence)) *
      BigInt(aer) *
      ((366n * 365n) / days);
  }
  return Number((numerator + denominator / 2n) / denominator);
}
