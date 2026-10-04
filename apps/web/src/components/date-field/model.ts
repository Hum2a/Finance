/** Calendar arithmetic for the date picker. Days are YYYY-MM-DD strings, never instants. */

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;

export type CalendarDay = { year: number; month: number; day: number };
export type CalendarMonth = { year: number; month: number };

export function parseIsoDate(value: string): CalendarDay | null {
  const match = DATE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function parseIsoMonth(value: string): CalendarMonth | null {
  const match = MONTH.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

export function isoDate(day: CalendarDay): string {
  return `${pad(day.year, 4)}-${pad(day.month)}-${pad(day.day)}`;
}

export function isoMonth(month: CalendarMonth): string {
  return `${pad(month.year, 4)}-${pad(month.month)}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function shiftMonth(month: CalendarMonth, delta: number): CalendarMonth {
  const shifted = new Date(Date.UTC(month.year, month.month - 1 + delta, 1));
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1 };
}

export function addDays(day: CalendarDay, delta: number): CalendarDay {
  const shifted = new Date(Date.UTC(day.year, day.month - 1, day.day + delta));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/** Monday-first weeks. Empty cells are days that belong to the neighbouring month. */
export function monthMatrix(month: CalendarMonth): Array<Array<string | null>> {
  const first = new Date(Date.UTC(month.year, month.month - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const count = daysInMonth(month.year, month.month);
  const cells: Array<string | null> = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: count }, (_, index) =>
      isoDate({ year: month.year, month: month.month, day: index + 1 }),
    ),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<string | null>> = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

export function withinBounds(value: string, min?: string, max?: string): boolean {
  if (min && value < min) return false;
  if (max && value > max) return false;
  return true;
}

export function yearOptions(
  today: string,
  bounds: { min?: string | undefined; max?: string | undefined; value?: string | undefined },
): number[] {
  const todayYear = Number(today.slice(0, 4)) || 2000;
  const years = [bounds.min, bounds.max, bounds.value, today]
    .map((value) => (value ? Number(value.slice(0, 4)) : Number.NaN))
    .filter((year) => Number.isInteger(year));
  const start = Math.min(todayYear - 120, ...years);
  const end = Math.max(todayYear + 40, ...years);
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthFormat = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const dayNameFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthNameFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' });

export function formatIsoDate(value: string): string | null {
  const parsed = parseIsoDate(value);
  if (!parsed) return null;
  return dayFormat.format(utc(parsed));
}

export function formatIsoMonth(value: string): string | null {
  const parsed = parseIsoMonth(value);
  if (!parsed) return null;
  return monthFormat.format(new Date(Date.UTC(parsed.year, parsed.month - 1, 1)));
}

export function dayAccessibleName(value: string): string {
  const parsed = parseIsoDate(value);
  return parsed ? dayNameFormat.format(utc(parsed)) : value;
}

export function monthName(month: number): string {
  return monthNameFormat.format(new Date(Date.UTC(2000, month - 1, 1)));
}

export const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;

function utc(day: CalendarDay): Date {
  return new Date(Date.UTC(day.year, day.month - 1, day.day));
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}
