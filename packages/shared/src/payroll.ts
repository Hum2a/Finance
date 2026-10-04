import { z } from 'zod';
import { addCalendarDays, addCalendarMonths } from './calendar';
import { calendarDateSchema, taxYearSchema } from './savings';
import { taxYearEndDate, ukTaxYear } from './tax-year';
import { payrollTaxCodeSchema } from './tax-code';
import { salaryEstimateSchema } from './take-home';

const amount = z.number().int().min(0).max(2_147_483_647);
const optionalAmount = amount.nullable();
export const payrollSourceInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  kind: z.enum(['job', 'payroll_contract']),
  startedOn: calendarDateSchema,
  endedOn: calendarDateSchema.nullable(),
  schedule: z.enum(['monthly', 'ad_hoc']),
  payDay: z.number().int().min(1).max(31),
  usualNetPence: optionalAmount,
  usualGrossPence: optionalAmount,
  usualPayePence: optionalAmount,
  usualTaxCode: payrollTaxCodeSchema.nullable().optional(),
  salaryEstimate: salaryEstimateSchema.nullable().optional(),
}).strict().refine((r) => !r.endedOn || r.endedOn >= r.startedOn, { path: ['endedOn'], message: 'End date must follow the start date.' });
export const payrollSourceSchema = payrollSourceInputSchema.innerType().extend({
  id: z.string().min(1), userId: z.string().min(1), archivedAt: z.string().datetime().nullable(),
  usualTaxCode: payrollTaxCodeSchema.nullable().default(null),
  salaryEstimate: salaryEstimateSchema.nullable().default(null),
}).refine((r) => !r.endedOn || r.endedOn >= r.startedOn, { path: ['endedOn'], message: 'End date must follow the start date.' });
export const payrollPaymentInputSchema = z.object({
  sourceId: z.string().min(1),
  paidOn: calendarDateSchema,
  periodMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable(),
  netPence: optionalAmount,
  grossPence: optionalAmount,
  payePence: optionalAmount,
  taxCode: payrollTaxCodeSchema.nullable().optional(),
  amountsEstimated: z.boolean().optional(),
  notes: z.string().trim().max(1000).nullable(),
}).strict().refine((r) => (r.netPence ?? 0) > 0 || (r.grossPence ?? 0) > 0, { path: ['netPence'], message: 'Enter net received or gross pay.' })
  .refine((r) => r.grossPence == null || r.payePence == null || r.payePence <= r.grossPence, { path: ['payePence'], message: 'PAYE cannot exceed gross pay.' });
export const payrollPaymentSchema = payrollPaymentInputSchema.innerType().innerType().extend({ id: z.string().min(1), userId: z.string().min(1), taxCode: payrollTaxCodeSchema.nullable().default(null), amountsEstimated: z.boolean().default(false) })
  .refine((r) => (r.netPence ?? 0) > 0 || (r.grossPence ?? 0) > 0, { path: ['netPence'], message: 'Enter net received or gross pay.' })
  .refine((r) => r.grossPence == null || r.payePence == null || r.payePence <= r.grossPence, { path: ['payePence'], message: 'PAYE cannot exceed gross pay.' });
export const payrollBulkInputSchema = z.object({ requestId: z.string().uuid(), payments: z.array(payrollPaymentInputSchema).min(1).max(36) }).strict();
export const quickContractInputSchema = z.object({
  requestId: z.string().uuid(),
  clientId: z.string().min(1).nullable(), clientName: z.string().trim().min(1).max(160).nullable(),
  paidOn: calendarDateSchema, amountPence: amount.refine((v) => v > 0), notes: z.string().trim().max(1000).nullable(),
}).strict().refine((r) => !!r.clientId !== !!r.clientName, { message: 'Choose a client or enter a new name.' });
export type PayrollSource = z.infer<typeof payrollSourceSchema>;
export type PayrollPayment = z.infer<typeof payrollPaymentSchema>;
export type PayrollSourceInput = z.infer<typeof payrollSourceInputSchema>;
export type PayrollPaymentInput = z.infer<typeof payrollPaymentInputSchema>;

/** Suggestions only. Never invent first-month proration, move weekends, or post future pay. */
export function payrollSuggestions(source: PayrollSource, payments: readonly PayrollPayment[], taxYear: string, asOf: string) {
  if (source.archivedAt || source.schedule !== 'monthly') return [];
  taxYearSchema.parse(taxYear);
  const from = `${taxYear.slice(0, 4)}-04-06`, to = taxYearEndDate(taxYear);
  const recorded = new Set(payments.filter((p) => p.sourceId === source.id && p.periodMonth).map((p) => p.periodMonth));
  const result: { periodMonth: string; paidOn: string; partial: boolean; upcoming: boolean }[] = [];
  for (let month = `${from.slice(0, 7)}-01`; month <= to; month = addCalendarMonths(month, 1)) {
    const next = addCalendarMonths(month, 1);
    const lastDay = Number(addCalendarDays(next, -1).slice(8));
    const paidOn = `${month.slice(0, 7)}-${String(Math.min(source.payDay, lastDay)).padStart(2, '0')}`;
    if (paidOn < from || paidOn > to || paidOn < source.startedOn || (source.endedOn && month.slice(0, 7) > source.endedOn.slice(0, 7)) || recorded.has(month.slice(0, 7))) continue;
    const partial = source.startedOn.slice(0, 7) === month.slice(0, 7) && source.startedOn.slice(8) !== '01' || !!(source.endedOn && source.endedOn.slice(0, 7) === month.slice(0, 7) && Number(source.endedOn.slice(8)) < lastDay);
    result.push({ periodMonth: month.slice(0, 7), paidOn, partial, upcoming: paidOn > asOf });
  }
  return result;
}

/** Recorded employment replaces a manual yearly total, never adds to it. */
export function payrollYearTotals(payments: readonly PayrollPayment[], asOf: string) {
  const years: Record<string, { grossPence: number; payePence: number; netPence: number; knownGross: number; knownPaye: number; missingNet: number; estimatedCount: number; incomplete: boolean; count: number }> = {};
  for (const payment of payments) {
    if (payment.paidOn > asOf) continue;
    const year = ukTaxYear(payment.paidOn);
    const row = years[year] ??= { grossPence: 0, payePence: 0, netPence: 0, knownGross: 0, knownPaye: 0, missingNet: 0, estimatedCount: 0, incomplete: false, count: 0 };
    row.grossPence += payment.amountsEstimated ? 0 : payment.grossPence ?? 0;
    row.payePence += payment.amountsEstimated ? 0 : payment.payePence ?? 0;
    row.netPence += payment.netPence ?? 0;
    row.knownGross += payment.amountsEstimated || payment.grossPence == null ? 0 : 1;
    row.knownPaye += payment.amountsEstimated || payment.payePence == null ? 0 : 1;
    row.missingNet += payment.netPence == null ? 1 : 0;
    row.estimatedCount += payment.amountsEstimated ? 1 : 0;
    row.incomplete ||= payment.amountsEstimated || payment.grossPence == null || payment.payePence == null;
    row.count++;
  }
  return years;
}

export function resolvePayrollIncome(input: {
  salaryGrossPenceByYear?: Record<string, number | null>;
  salaryPayePenceByYear?: Record<string, number | null>;
  salaryEntryByYear?: Record<string, 'monthly' | 'annual' | null>;
  salaryRecordModeByYear?: Record<string, 'records' | 'annual'>;
}, payments: readonly PayrollPayment[], asOf: string) {
  const salaryGrossPenceByYear = { ...input.salaryGrossPenceByYear };
  const salaryPayePenceByYear = { ...input.salaryPayePenceByYear };
  const salaryEntryByYear = { ...input.salaryEntryByYear };
  const salaryIncompleteByYear: Record<string, boolean> = {};
  const salaryRecordModeByYear = { ...input.salaryRecordModeByYear };
  const totals = payrollYearTotals(payments, asOf);
  for (const year of new Set([...Object.keys(totals), ...Object.keys(input.salaryRecordModeByYear ?? {})])) {
    taxYearSchema.parse(year);
    const mode = input.salaryRecordModeByYear?.[year] ?? (input.salaryGrossPenceByYear?.[year] != null ? 'annual' : 'records');
    salaryRecordModeByYear[year] = mode;
    if (mode !== 'records') continue;
    const row = totals[year];
    salaryGrossPenceByYear[year] = row?.knownGross ? row.grossPence : null;
    salaryPayePenceByYear[year] = row?.knownPaye ? row.payePence : null;
    salaryEntryByYear[year] = row ? 'annual' : null;
    salaryIncompleteByYear[year] = row?.incomplete ?? false;
  }
  return { salaryGrossPenceByYear, salaryPayePenceByYear, salaryEntryByYear, salaryIncompleteByYear, salaryRecordModeByYear };
}
