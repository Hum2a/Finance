import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayAccessibleName,
  formatIsoDate,
  formatIsoMonth,
  monthMatrix,
  parseIsoDate,
  shiftMonth,
  withinBounds,
  yearOptions,
} from './model';

describe('date field calendar', () => {
  it('rejects impossible dates and keeps real ones', () => {
    expect(parseIsoDate('2026-02-29')).toBeNull();
    expect(parseIsoDate('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseIsoDate('04/10/2026')).toBeNull();
  });

  it('starts weeks on Monday', () => {
    const weeks = monthMatrix({ year: 2026, month: 10 });
    expect(weeks[0]?.[0]).toBeNull();
    expect(weeks[0]?.[3]).toBe('2026-10-01');
    expect(weeks.at(-1)?.at(-1)).toBeNull();
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });

  it('shifts months and days across year boundaries in UTC', () => {
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(addDays({ year: 2026, month: 12, day: 31 }, 1)).toEqual({ year: 2027, month: 1, day: 1 });
  });

  it('formats London-facing labels without moving the calendar day', () => {
    expect(formatIsoDate('2026-10-04')).toBe('4 Oct 2026');
    expect(formatIsoMonth('2026-10')).toBe('October 2026');
    expect(dayAccessibleName('2026-10-04')).toBe('Sunday, 4 October 2026');
  });

  it('compares bounds as calendar strings and covers distant years', () => {
    expect(withinBounds('2026-10-04', '2026-10-04', '2026-10-04')).toBe(true);
    expect(withinBounds('2026-10-05', undefined, '2026-10-04')).toBe(false);
    const years = yearOptions('2026-10-04', { value: '1963-04-05' });
    expect(years[0]).toBeLessThanOrEqual(1963);
    expect(years.at(-1)).toBeGreaterThanOrEqual(2066);
  });
});
