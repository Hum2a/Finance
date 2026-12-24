import { describe, expect, it } from 'vitest';
import { addCalendarDays, calendarDaysBetween } from './calendar';
import { parsePoundsToPence } from './money';
import { ukTaxYear } from './tax-year';

describe('money/date/tax invariants', () => {
  it('parses decimal pound strings without floating-point drift', () => {
    expect(parsePoundsToPence('19.99')).toBe(1999);
    expect(parsePoundsToPence('0.10')).toBe(10);
    expect(parsePoundsToPence('1000.01')).toBe(100001);
    expect(parsePoundsToPence('1.23')).toBe(123);
  });

  it('handles leap years and DST boundaries on calendar dates', () => {
    expect(addCalendarDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addCalendarDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(addCalendarDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(calendarDaysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(calendarDaysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });

  it('switches UK tax year strictly on 6 April', () => {
    expect(ukTaxYear('2026-04-05')).toBe('2025/26');
    expect(ukTaxYear('2026-04-06')).toBe('2026/27');
    expect(ukTaxYear('2027-04-05')).toBe('2026/27');
    expect(ukTaxYear('2027-04-06')).toBe('2027/28');
  });
});
