import { describe, expect, it } from 'vitest';
import { addCalendarMonths } from './calendar';

describe('addCalendarMonths', () => {
  it('clamps a 31st onto a short month and restores it the month after', () => {
    expect(addCalendarMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addCalendarMonths('2026-01-31', 2)).toBe('2026-03-31');
  });

  it('uses 29 February in a leap year', () => {
    expect(addCalendarMonths('2024-01-31', 1)).toBe('2024-02-29');
  });

  it('crosses a year boundary', () => {
    expect(addCalendarMonths('2026-11-15', 3)).toBe('2027-02-15');
  });

  it('moves backwards and clamps', () => {
    expect(addCalendarMonths('2026-03-31', -1)).toBe('2026-02-28');
  });
});
