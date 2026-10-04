import { describe, expect, it } from 'vitest';
import { PAYROLL_TAX_CODE_OPTIONS, payrollTaxCodeSchema } from './tax-code';
import { payrollPaymentInputSchema, payrollPaymentSchema, payrollSourceSchema, payrollYearTotals } from './payroll';

const payment = { id: 'pay', userId: 'owner', sourceId: 'job', paidOn: '2026-08-31', periodMonth: '2026-08', netPence: 200000, grossPence: 250000, payePence: 20000, notes: null };
describe('payslip tax codes', () => {
  it('normalises custom codes and preserves emergency suffixes and regional prefixes', () => {
    for (const code of ['K475', '1383M', '1131N', 'S1060T', 'C1257L M1', 'BR W1', '1257L NONCUM']) expect(payrollTaxCodeSchema.parse(`  ${code.toLowerCase()}  `)).toBe(code);
    expect(payrollTaxCodeSchema.parse('1257l   m1')).toBe('1257L M1');
    for (const option of PAYROLL_TAX_CODE_OPTIONS) expect(payrollTaxCodeSchema.parse(option.code)).toBe(option.code);
  });
  it('rejects blank, oversized and malformed codes while allowing unknown metadata', () => {
    for (const code of ['', ' ', 'A'.repeat(25), '1257L<script>', '1257L-M1']) expect(payrollTaxCodeSchema.safeParse(code).success).toBe(false);
    expect(payrollPaymentInputSchema.safeParse({ ...payment, id: undefined, userId: undefined, taxCode: 'BR' }).success).toBe(false);
    expect(payrollPaymentSchema.parse(payment).taxCode).toBeNull();
    expect(payrollSourceSchema.parse({ id: 'job', userId: 'owner', name: 'Job', kind: 'job', startedOn: '2026-08-10', endedOn: null, schedule: 'monthly', payDay: 31, usualNetPence: null, usualGrossPence: null, usualPayePence: null, archivedAt: null }).usualTaxCode).toBeNull();
  });
  it('does not change received income or actual PAYE when a tax code changes', () => {
    const plain = payrollPaymentSchema.parse(payment);
    expect(payrollYearTotals([{ ...plain, taxCode: 'BR' }], '2026-10-04')).toEqual(payrollYearTotals([plain], '2026-10-04'));
    const { id: _id, userId: _owner, ...input } = payment;
    expect(payrollPaymentInputSchema.parse(input)).not.toHaveProperty('taxCode');
    expect(payrollPaymentInputSchema.parse({ ...input, taxCode: null }).taxCode).toBeNull();
  });
});
