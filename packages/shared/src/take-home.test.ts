import { describe, expect, it } from 'vitest';
import { estimateTakeHome, salaryCalendarMonthGross, salaryEstimateSchema, salaryMonthlyPence } from './take-home';
import { payrollPaymentSchema, payrollSourceSchema, payrollYearTotals, resolvePayrollIncome } from './payroll';

const profile = salaryEstimateSchema.parse({ annualGrossPence: 3600000 });
describe('annual salary take-home estimates', () => {
  it('calculates a regular month with separate PAYE and employee NI in exact pence', () => {
    expect(estimateTakeHome(profile, '2026/27', '1257L')).toMatchObject({ grossPence: 300000, payePence: 39050, niPence: 15616, netPence: 245334 });
    expect(estimateTakeHome({ ...profile, annualGrossPence: 6000000 }, '2026/27', '1257L')).toMatchObject({ grossPence: 500000, payePence: 95267, niPence: 26750, netPence: 377983 });
    expect(salaryMonthlyPence(3600001)).toBe(300000);
    expect(salaryMonthlyPence(120006)).toBe(10001);
  });
  it('honours tax codes on second jobs, regional codes and supported custom codes', () => {
    expect(estimateTakeHome(profile, '2026/27', 'BR').payePence).toBe(60000);
    expect(estimateTakeHome(profile, '2026/27', 'D0').payePence).toBe(120000);
    expect(estimateTakeHome(profile, '2026/27', 'NT').payePence).toBe(0);
    expect(estimateTakeHome(profile, '2026/27', 'C1257L').payePence).toBe(39050);
    expect(estimateTakeHome(profile, '2026/27', 'S1257L').payePence).toBe(39259);
    expect(estimateTakeHome(profile, '2026/27', 'SD0').payePence).toBe(63000);
    expect(estimateTakeHome(profile, '2026/27', 'SD3').payePence).toBe(144000);
    expect(estimateTakeHome(profile, '2026/27', 'K999999').payePence).toBe(150000);
    expect(estimateTakeHome(profile, '2026/27', '1383M').payePence).toBe(36950);
    expect(estimateTakeHome(profile, '2026/27', '1257L M1').payePence).toBe(39050);
    expect(estimateTakeHome(profile, '2026/27', '1257L M1').warnings.join(' ')).toContain('Emergency basis');
  });
  it('uses standard allowance taper only when a code is unknown, without silently changing an assigned code', () => {
    const high = { ...profile, annualGrossPence: 12514000 };
    expect(estimateTakeHome(high, '2026/27', null).payePence).toBe(354300);
    expect(estimateTakeHome(high, '2026/27', '1257L').payePence).toBe(312400);
    expect(estimateTakeHome(high, '2026/27', '1257L').warnings.join(' ')).toContain('HMRC may reduce');
    expect(estimateTakeHome(profile, '2026/27', 'UNKNOWN')).toMatchObject({ netPence: null, payePence: null });
  });
  it('distinguishes salary sacrifice, net pay and relief at source pensions', () => {
    const pension = { ...profile, pensionBps: 500 };
    expect(estimateTakeHome(pension, '2026/27', '1257L')).toMatchObject({ taxableGrossPence: 285000, pensionPence: 15000, payePence: 36050, niPence: 14416, netPence: 234534 });
    expect(estimateTakeHome({ ...pension, pensionMethod: 'net_pay' }, '2026/27', '1257L')).toMatchObject({ taxableGrossPence: 285000, niPence: 15616, netPence: 233334 });
    expect(estimateTakeHome({ ...pension, pensionMethod: 'relief_at_source' }, '2026/27', '1257L')).toMatchObject({ taxableGrossPence: 300000, pensionPence: 12000, payePence: 39050, netPence: 233334 });
    expect(estimateTakeHome({ ...pension, pensionBasis: 'qualifying_earnings' }, '2026/27', '1257L').pensionPence).toBe(12400);
    expect(estimateTakeHome({ ...pension, annualGrossPence: 12000000, pensionBasis: 'qualifying_earnings' }, '2026/27', '1257L').pensionPence).toBe(18345);
  });
  it('applies monthly loan thresholds and rounds each repayment down to whole pounds', () => {
    expect(estimateTakeHome({ ...profile, studentLoan: 'plan_2', postgraduateLoan: true }, '2026/27', '1257L')).toMatchObject({ studentLoanPence: 4900, postgraduatePence: 7500, netPence: 232934 });
    expect(estimateTakeHome({ ...profile, studentLoan: 'plan_1' }, '2026/27', '1257L').studentLoanPence).toBe(6800);
    expect(estimateTakeHome({ ...profile, studentLoan: 'plan_4' }, '2026/27', '1257L').studentLoanPence).toBe(1600);
    expect(estimateTakeHome({ ...profile, studentLoan: 'plan_5' }, '2026/27', '1257L').studentLoanPence).toBe(8200);
    expect(estimateTakeHome({ ...profile, studentLoan: 'plan_2' }, '2026/27', '1257L', 244875).studentLoanPence).toBe(0);
    expect(estimateTakeHome({ ...profile, studentLoan: 'plan_5' }, '2025/26', '1257L')).toMatchObject({ studentLoanPence: null, netPence: null });
  });
  it('handles monthly NI boundaries, exemptions and additional deductions', () => {
    expect(estimateTakeHome(profile, '2026/27', 'NT', 104800).niPence).toBe(0);
    expect(estimateTakeHome(profile, '2026/27', 'NT', 418900).niPence).toBe(25128);
    expect(estimateTakeHome({ ...profile, niCategory: 'C', otherMonthlyPence: 1000 }, '2026/27', '1257L')).toMatchObject({ niPence: 0, netPence: 259950 });
    expect(estimateTakeHome({ ...profile, niCategory: 'B' }, '2026/27', '1257L').niPence).toBe(3611);
    expect(estimateTakeHome({ ...profile, niCategory: 'J' }, '2026/27', '1257L').niPence).toBe(3904);
    expect(estimateTakeHome({ ...profile, otherMonthlyPence: 400000 }, '2026/27', '1257L').netPence).toBe(0);
  });
  it('uses receipt-year rules and identifies future assumptions', () => {
    expect(estimateTakeHome(profile, '2024/25', 'S1257L').payePence).toBe(39644);
    expect(estimateTakeHome(profile, '2025/26', 'S1257L').payePence).toBe(39524);
    expect(estimateTakeHome(profile, '2027/28', '1257L')).toMatchObject({ assumed: true, rulesYear: '2026/27' });
    expect(() => estimateTakeHome(profile, '2023/24', null)).toThrow('2024/25');
    for (const annualGrossPence of [-1, 0, 1.5, 2147483648]) expect(salaryEstimateSchema.safeParse({ annualGrossPence }).success).toBe(false);
  });
  it('prorates calendar months inclusively without assuming the employer uses that method', () => {
    expect(salaryCalendarMonthGross(3600000, '2026-08', '2026-08-10', null)).toBe(212903);
    expect(salaryCalendarMonthGross(3600000, '2028-02', '2028-02-10', '2028-02-20')).toBe(113793);
    expect(salaryCalendarMonthGross(3600000, '2026-08', '2026-09-01', null)).toBe(0);
    expect(salaryCalendarMonthGross(3600001, '2026-09', '2026-08-10', null)).toBe(300000);
  });
  it('keeps estimated payslips outside actual gross/PAYE until individually confirmed', () => {
    const pay = payrollPaymentSchema.parse({ id: 'pay', userId: 'owner', sourceId: 'role', paidOn: '2026-09-30', periodMonth: '2026-09', netPence: 245334, grossPence: 300000, payePence: 39050, taxCode: '1257L', notes: null, amountsEstimated: true });
    expect(payrollYearTotals([pay], '2026-10-04')['2026/27']).toMatchObject({ grossPence: 0, payePence: 0, netPence: 245334, estimatedCount: 1, incomplete: true });
    expect(resolvePayrollIncome({}, [pay], '2026-10-04').salaryGrossPenceByYear['2026/27']).toBeNull();
    expect(resolvePayrollIncome({}, [{ ...pay, amountsEstimated: false }], '2026-10-04').salaryGrossPenceByYear['2026/27']).toBe(300000);
    const { amountsEstimated: _estimated, ...oldPay } = pay;
    expect(payrollPaymentSchema.parse(oldPay).amountsEstimated).toBe(false);
    expect(payrollSourceSchema.parse({ id: 'role', userId: 'owner', name: 'Role', kind: 'job', startedOn: '2026-08-10', endedOn: null, schedule: 'monthly', payDay: 31, usualNetPence: null, usualGrossPence: null, usualPayePence: null, archivedAt: null }).salaryEstimate).toBeNull();
  });
});
