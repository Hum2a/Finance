/** Calendar-day arithmetic on YYYY-MM-DD strings. These are not instants. */

export function addCalendarDays(iso: string, days: number): string {
  const [year, month, day] = parts(iso);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return formatUtc(date);
}

export function calendarDaysBetween(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = parts(from);
  const [toYear, toMonth, toDay] = parts(to);
  const start = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const end = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.round((end - start) / 86_400_000);
}

export function eachCalendarDate(from: string, to: string): string[] {
  if (from > to) return [];
  const dates: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    dates.push(cursor);
    cursor = addCalendarDays(cursor, 1);
  }
  return dates;
}

export function daysInCalendarMonth(iso: string): number {
  const [year, month] = parts(iso);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Add calendar months, clamping the day to the end of a shorter month. */
export function addCalendarMonths(iso: string, months: number): string {
  const [year, month, day] = parts(iso);
  const zeroBased = month - 1 + months;
  const nextYear = year + Math.floor(zeroBased / 12);
  const nextMonth = (((zeroBased % 12) + 12) % 12) + 1;
  const dim = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const nextDay = Math.min(day, dim);
  const date = new Date(Date.UTC(nextYear, nextMonth - 1, nextDay));
  return formatUtc(date);
}

function parts(iso: string): [number, number, number] {
  const [year, month, day] = iso.split('-');
  return [Number(year), Number(month), Number(day)];
}

function formatUtc(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
