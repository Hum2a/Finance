import { z } from 'zod';
import { calendarDateSchema, taxYearSchema } from './savings';
import { savingsTaxRelief } from './psa';
import { payrollTaxCodeSchema } from './tax-code';
import { addCalendarDays, addCalendarMonths, calendarDaysBetween, daysInCalendarMonth } from './calendar';

export const salaryEstimateSchema = z.object({
  annualGrossPence: z.number().int().positive().max(2_147_483_647),
  region: z.enum(['rest_uk', 'scotland']).default('rest_uk'),
  pensionBps: z.number().int().min(0).max(10_000).default(0),
  pensionMethod: z.enum(['salary_sacrifice', 'net_pay', 'relief_at_source']).default('salary_sacrifice'),
  pensionBasis: z.enum(['full_salary', 'qualifying_earnings']).default('full_salary'),
  niCategory: z.enum(['A', 'B', 'C', 'J']).default('A'),
  studentLoan: z.enum(['none', 'plan_1', 'plan_2', 'plan_4', 'plan_5']).default('none'),
  postgraduateLoan: z.boolean().default(false),
  otherMonthlyPence: z.number().int().min(0).max(2_147_483_647).default(0),
}).strict();
export type SalaryEstimate = z.infer<typeof salaryEstimateSchema>;
type PayRules = { scottishEnds: readonly number[]; loanMonthly: Record<string, number | null>; sourceUrl: string };
export const TAKE_HOME_RULES_BY_TAX_YEAR: Record<string, PayRules> = {
  '2024/25': { scottishEnds: [230600, 1399100, 3109200, 6243000, 12514000], loanMonthly: { plan_1: 208250, plan_2: 227458, plan_4: 261625, plan_5: null }, sourceUrl: 'https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2024-to-2025' },
  '2025/26': { scottishEnds: [282700, 1492100, 3109200, 6243000, 12514000], loanMonthly: { plan_1: 217208, plan_2: 237250, plan_4: 272875, plan_5: null }, sourceUrl: 'https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2025-to-2026' },
  '2026/27': { scottishEnds: [396700, 1695600, 3109200, 6243000, 12514000], loanMonthly: { plan_1: 224166, plan_2: 244875, plan_4: 281625, plan_5: 208333 }, sourceUrl: 'https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027' },
};
export const TAKE_HOME_SOURCES = {
  pension: 'https://www.gov.uk/tax-on-your-private-pension/pension-tax-relief',
  sacrifice: 'https://www.gov.uk/guidance/salary-sacrifice-and-the-effects-on-paye',
  loanRounding: 'https://www.gov.uk/hmrc-internal-manuals/collection-of-student-loans-manual/cslm17065',
  codes: 'https://www.gov.uk/tax-codes/what-your-tax-code-means',
};
const rounded = (n: bigint, d: bigint) => Number((n + d / 2n) / d);
export const salaryMonthlyPence = (annualPence: number) => rounded(BigInt(annualPence), 12n);
/** Optional calendar-day proration. Employer methods can differ; never apply silently. */
export function salaryCalendarMonthGross(annualPence: number, periodMonth: string, startedOn: string, endedOn: string | null) {
  z.number().int().positive().max(2_147_483_647).parse(annualPence);
  const first = calendarDateSchema.parse(`${periodMonth}-01`);
  calendarDateSchema.parse(startedOn); if (endedOn) calendarDateSchema.parse(endedOn);
  const last = addCalendarDays(addCalendarMonths(first, 1), -1);
  const from = startedOn > first ? startedOn : first, to = endedOn && endedOn < last ? endedOn : last;
  const days = from > to ? 0 : calendarDaysBetween(from, to) + 1;
  return rounded(BigInt(annualPence) * BigInt(days), 12n * BigInt(daysInCalendarMonth(first)));
}
const percent = (pence: number, bps: number) => rounded(BigInt(pence) * BigInt(bps), 10_000n);

function bands(amount: number, ends: readonly number[], rates: readonly number[]) {
  let from = 0, numerator = 0n;
  for (let index = 0; index < rates.length; index++) {
    const to = ends[index] ?? Number.MAX_SAFE_INTEGER;
    numerator += BigInt(Math.max(0, Math.min(amount, to) - from)) * BigInt(rates[index]!);
    from = to;
  }
  return numerator;
}

/** Steady monthly PAYE approximation, not a cumulative payroll engine or a tax return. */
export function estimateTakeHome(profileInput: SalaryEstimate, taxYear: string, taxCode: string | null, grossOverridePence?: number) {
  const profile = salaryEstimateSchema.parse(profileInput);
  taxYearSchema.parse(taxYear);
  if (taxYear < '2024/25') throw new Error('Take-home estimates are available from 2024/25.');
  const rulesYear = TAKE_HOME_RULES_BY_TAX_YEAR[taxYear] ? taxYear : '2026/27';
  const rules = TAKE_HOME_RULES_BY_TAX_YEAR[rulesYear]!;
  const grossPence = grossOverridePence ?? salaryMonthlyPence(profile.annualGrossPence);
  z.number().int().min(0).max(2_147_483_647).parse(grossPence);
  const code = taxCode == null ? null : payrollTaxCodeSchema.parse(taxCode);
  const scottish = code?.startsWith('S') || (!code?.startsWith('C') && profile.region === 'scotland');
  const base = code?.replace(/^[SC]/, '').replace(/\s*(?:W1|M1|NONCUM|X)$/, '') ?? null;
  const warnings = ['Steady monthly estimate: cumulative PAYE, earlier jobs, bonuses, benefits and refunds can change your payslip.'];
  if (rulesYear !== taxYear) warnings.push(`${taxYear} rates are assumed from ${rulesYear}.`);
  if (code && /(?:W1|M1|X|NONCUM)$/.test(code)) warnings.push('Emergency basis: no unused allowance or earlier PAYE is carried forward.');
  const pensionBase = profile.pensionBasis === 'qualifying_earnings' ? Math.max(0, Math.min(grossPence, 418900) - 52000) : grossPence;
  const pensionGrossPence = percent(pensionBase, profile.pensionBps);
  const sacrifice = profile.pensionMethod === 'salary_sacrifice' ? pensionGrossPence : 0;
  const taxableGrossPence = grossPence - (profile.pensionMethod === 'relief_at_source' ? 0 : pensionGrossPence);
  const niGross = grossPence - sacrifice;
  const pensionPence = profile.pensionMethod === 'relief_at_source' ? percent(pensionGrossPence, 8000) : pensionGrossPence;
  if (profile.pensionBps && profile.pensionMethod === 'relief_at_source') warnings.push('Pension percentage is the gross contribution including the provider’s 20% top-up; extra relief is not added to take-home.');
  let allowance = 0, flatRate: number | null = null, supported = true;
  if (base == null) {
    // Same personal allowance/taper as the existing savings tax calculation.
    allowance = savingsTaxRelief(rulesYear, 'basic', Math.max(0, profile.annualGrossPence - pensionGrossPence * 12), 0).personalAllowancePence;
    warnings.push('No tax code recorded: standard personal allowance and its income taper are assumed for this role only.');
  } else if (base === 'NT') flatRate = 0;
  else if (base === 'BR') flatRate = 2000;
  else if (/^D[0-3]$/.test(base)) {
    const rates: Record<string, number> = scottish ? { D0: 2100, D1: 4200, D2: 4500, D3: 4800 } : { D0: 4000, D1: 4500 };
    flatRate = rates[base] ?? null;
    supported = flatRate != null;
  } else if (base === '0T') allowance = 0;
  else if (/^\d{1,6}[LMNT]$/.test(base)) {
    allowance = Number(base.slice(0, -1)) * 1000;
    if (profile.annualGrossPence > 10_000_000) warnings.push('The allowance encoded in your tax code is used as entered. HMRC may reduce it for income over £100,000.');
  } else if (/^K\d{1,6}$/.test(base)) allowance = -Number(base.slice(1)) * 1000;
  else supported = false;
  if (!supported) warnings.push('This custom tax code is not supported by the calculator. Enter take-home and PAYE from the payslip.');
  const annualTaxable = Math.max(0, taxableGrossPence * 12 - allowance);
  const taxNumerator = flatRate == null
    ? bands(annualTaxable, scottish ? rules.scottishEnds : [3770000, 12514000], scottish ? [1900, 2000, 2100, 4200, 4500, 4800] : [2000, 4000, 4500])
    : BigInt(taxableGrossPence) * 12n * BigInt(flatRate);
  let payePence = supported ? rounded(taxNumerator, 120_000n) : null;
  if (base?.startsWith('K') && payePence != null) payePence = Math.min(payePence, Number(BigInt(taxableGrossPence) / 2n));
  const niMainBps = { A: 800, B: 185, C: 0, J: 200 }[profile.niCategory];
  const niUpperBps = profile.niCategory === 'C' ? 0 : 200;
  const niPence = rounded(BigInt(Math.max(0, Math.min(niGross, 418900) - 104800)) * BigInt(niMainBps) + BigInt(Math.max(0, niGross - 418900)) * BigInt(niUpperBps), 10_000n);
  const loanThreshold = rules.loanMonthly[profile.studentLoan];
  const loanSupported = profile.studentLoan === 'none' || loanThreshold != null;
  if (!loanSupported) warnings.push('This student-loan plan has no repayments configured for this year. Enter actual deductions.');
  // HMRC loan deductions round down to whole pounds, separately for each loan.
  const loan = (threshold: number, bps: number) => Number(BigInt(Math.max(0, niGross - threshold)) * BigInt(bps) / 1_000_000n) * 100;
  const studentLoanPence = profile.studentLoan === 'none' ? 0 : loanThreshold == null ? null : loan(loanThreshold, 900);
  const postgraduatePence = profile.postgraduateLoan ? loan(175000, 600) : 0;
  const deductions = (payePence ?? 0) + niPence + pensionPence + (studentLoanPence ?? 0) + postgraduatePence + profile.otherMonthlyPence;
  if (deductions > grossPence) warnings.push('Deductions exceed gross pay. Check pension and other deductions; take-home is shown as zero.');
  return { taxYear, rulesYear, assumed: rulesYear !== taxYear, grossPence, taxableGrossPence, payePence, niPence, pensionPence, studentLoanPence, postgraduatePence, otherPence: profile.otherMonthlyPence,
    netPence: supported && loanSupported ? Math.max(0, grossPence - deductions) : null,
    warnings, sourceUrl: rules.sourceUrl };
}
