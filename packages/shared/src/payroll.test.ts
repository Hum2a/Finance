import { describe, expect, it } from 'vitest';
import { payrollPaymentInputSchema, payrollSourceInputSchema, payrollSuggestions, payrollYearTotals, resolvePayrollIncome, type PayrollPayment, type PayrollSource } from './payroll';

const source: PayrollSource = { id: 'role', userId: 'owner', name: 'New job', kind: 'job', startedOn: '2026-08-10', endedOn: null, schedule: 'monthly', payDay: 31, usualNetPence: 20000, usualGrossPence: null, usualPayePence: null, usualTaxCode: null, salaryEstimate: null, archivedAt: null };
const payment = (patch: Partial<PayrollPayment> = {}): PayrollPayment => ({ id: 'payment', userId: 'owner', sourceId: 'role', paidOn: '2026-08-31', periodMonth: '2026-08', netPence: 200000, grossPence: 250000, payePence: 20000, taxCode: null, amountsEstimated: false, notes: null, ...patch });
describe('payroll suggestions and actual income', () => {
  it('suggests August and September for a role started August 10, flags partial pay and leaves October future', () => {
    const rows = payrollSuggestions(source, [], '2026/27', '2026-10-04');
    expect(rows.filter((r) => !r.upcoming)).toEqual([
      { paidOn: '2026-08-31', periodMonth: '2026-08', partial: true, upcoming: false },
      { paidOn: '2026-09-30', periodMonth: '2026-09', partial: false, upcoming: false },
    ]);
    expect(rows.find((r) => r.periodMonth === '2026-10')?.upcoming).toBe(true);
    expect(payrollSuggestions(source, [payment()], '2026/27', '2026-10-04').filter((r) => !r.upcoming).map((r) => r.periodMonth)).toEqual(['2026-09']);
  });
  it('clamps paydays to month ends, handles leap February, short roles, archives and irregular pay', () => {
    expect(payrollSuggestions({ ...source, startedOn: '2028-01-01', endedOn: '2028-02-10' }, [], '2027/28', '2028-03-01').map((r) => r.paidOn)).toEqual(['2028-01-31', '2028-02-29']);
    expect(payrollSuggestions({ ...source, archivedAt: '2026-10-04T12:00:00Z' }, [], '2026/27', '2026-10-04')).toEqual([]);
    expect(payrollSuggestions({ ...source, schedule: 'ad_hoc' }, [], '2026/27', '2026-10-04')).toEqual([]);
    expect(payrollSuggestions({ ...source, payDay: 5 }, [], '2026/27', '2026-10-04')[0]?.paidOn).toBe('2026-09-05');
  });
  it('sums several payrolls in exact pence by receipt tax year without inferring gross from net', () => {
    const rows = [payment(), payment({ id: 'second', sourceId: 'second', netPence: 20000, grossPence: null, payePence: null }), payment({ id: 'next', paidOn: '2027-04-06', grossPence: 300000 })];
    expect(payrollYearTotals(rows, '2026-10-04')['2026/27']).toMatchObject({ grossPence: 250000, payePence: 20000, netPence: 220000, incomplete: true, count: 2 });
    expect(payrollYearTotals(rows, '2027-04-06')['2027/28']?.grossPence).toBe(300000);
    expect(resolvePayrollIncome({}, [payment({ grossPence: null, payePence: null })], '2026-10-04').salaryGrossPenceByYear['2026/27']).toBeNull();
  });
  it('preserves old yearly totals until switched, then replaces them rather than counting twice', () => {
    const manual = { salaryGrossPenceByYear: { '2026/27': 3600000 }, salaryPayePenceByYear: { '2026/27': 400000 } };
    expect(resolvePayrollIncome(manual, [payment()], '2026-10-04').salaryGrossPenceByYear['2026/27']).toBe(3600000);
    const records = resolvePayrollIncome({ ...manual, salaryRecordModeByYear: { '2026/27': 'records' } }, [payment()], '2026-10-04');
    expect(records.salaryGrossPenceByYear['2026/27']).toBe(250000);
    expect(records.salaryPayePenceByYear['2026/27']).toBe(20000);
    expect(resolvePayrollIncome({}, [payment()], '2026-10-04').salaryGrossPenceByYear['2026/27']).toBe(250000);
    expect(resolvePayrollIncome({ salaryRecordModeByYear: { '2026/27': 'records' } }, [], '2026-10-04').salaryGrossPenceByYear['2026/27']).toBeNull();
  });
  it('validates dates, whole pence and separate receipt/payslip fields', () => {
    expect(payrollSourceInputSchema.safeParse({ ...source, id: undefined, userId: undefined, archivedAt: undefined }).success).toBe(false);
    const { id: _id, userId: _owner, ...input } = payment();
    expect(payrollPaymentInputSchema.safeParse({ ...input, grossPence: null, payePence: null }).success).toBe(true);
    for (const patch of [{ netPence: 1.5 }, { paidOn: '2026-02-30' }, { netPence: null, grossPence: null }, { payePence: 999999 }, { periodMonth: '2026-13' }]) expect(payrollPaymentInputSchema.safeParse({ ...input, ...patch }).success).toBe(false);
  });
});
