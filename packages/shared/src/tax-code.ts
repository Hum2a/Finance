import { z } from 'zod';

export const TAX_CODE_SOURCE_URL = 'https://www.gov.uk/tax-codes/what-your-tax-code-means';
export const EMERGENCY_TAX_CODE_SOURCE_URL = 'https://www.gov.uk/tax-codes/emergency-tax-codes';

/** Payslip metadata, not a substitute for recorded PAYE or an HMRC code assignment. */
export const payrollTaxCodeSchema = z.string().trim()
  .transform((value) => value.toUpperCase().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(24).regex(/^[A-Z0-9]+(?: [A-Z0-9]+)*$/, 'Use letters, numbers and spaces from your payslip.'));

// Labels describe the code; selecting one does not calculate deductions.
export const PAYROLL_TAX_CODE_OPTIONS = [
  { code: '1257L', description: 'Standard allowance', group: 'Common codes' },
  { code: 'BR', description: 'Basic rate on all pay', group: 'Common codes' },
  { code: '0T', description: 'No personal allowance', group: 'Common codes' },
  { code: 'D0', description: 'Higher rate on all pay', group: 'Common codes' },
  { code: 'D1', description: 'Additional rate on all pay', group: 'Common codes' },
  { code: 'NT', description: 'No tax deducted', group: 'Common codes' },
  { code: '1257L M1', description: 'Monthly emergency basis', group: 'Emergency codes' },
  { code: '1257L W1', description: 'Weekly emergency basis', group: 'Emergency codes' },
  { code: '1257L X', description: 'Emergency basis', group: 'Emergency codes' },
  { code: '1257L NONCUM', description: 'Non-cumulative basis', group: 'Emergency codes' },
  { code: 'C1257L', description: 'Welsh standard allowance', group: 'Welsh codes' },
  { code: 'CBR', description: 'Welsh basic rate', group: 'Welsh codes' },
  { code: 'C0T', description: 'Welsh, no allowance', group: 'Welsh codes' },
  { code: 'CD0', description: 'Welsh higher rate', group: 'Welsh codes' },
  { code: 'CD1', description: 'Welsh additional rate', group: 'Welsh codes' },
  { code: 'S1257L', description: 'Scottish standard allowance', group: 'Scottish codes' },
  { code: 'SBR', description: 'Scottish basic rate', group: 'Scottish codes' },
  { code: 'S0T', description: 'Scottish, no allowance', group: 'Scottish codes' },
  { code: 'SD0', description: 'Scottish intermediate rate', group: 'Scottish codes' },
  { code: 'SD1', description: 'Scottish higher rate', group: 'Scottish codes' },
  { code: 'SD2', description: 'Scottish advanced rate', group: 'Scottish codes' },
  { code: 'SD3', description: 'Scottish top rate', group: 'Scottish codes' },
] as const;
