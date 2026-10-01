import { describe, expect, it } from 'vitest';
import { daysUntilTaxYearEnd, taxYearEndDate, ukTaxYear } from './tax-year';

describe('ukTaxYear', () => {
  it('keeps 5 April in the previous tax year', () => {
    expect(ukTaxYear('2026-04-05')).toBe('2025/26');
    expect(ukTaxYear('2027-04-05')).toBe('2026/27');
  });

  it('starts the new tax year on 6 April', () => {
    expect(ukTaxYear('2026-04-06')).toBe('2026/27');
    expect(ukTaxYear('2027-04-06')).toBe('2027/28');
  });

  it('reads a Date in Europe/London, including the BST offset on 5 April', () => {
    expect(ukTaxYear(new Date('2026-04-05T22:30:00.000Z'))).toBe('2025/26');
    expect(ukTaxYear(new Date('2026-04-05T23:30:00.000Z'))).toBe('2026/27');
  });

  it('labels a century boundary as 1999/00', () => {
    expect(ukTaxYear('1999-04-06')).toBe('1999/00');
  });
});

describe('daysUntilTaxYearEnd', () => {
  it('ends the labelled year on 5 April', () => {
    expect(taxYearEndDate('2026/27')).toBe('2027-04-05');
  });

  it('counts down to 5 April and starts the next year on 6 April', () => {
    expect(daysUntilTaxYearEnd('2026-04-05')).toBe(0);
    expect(daysUntilTaxYearEnd('2026-04-06')).toBe(364);
    expect(daysUntilTaxYearEnd('2026-10-01')).toBe(186);
  });
});
