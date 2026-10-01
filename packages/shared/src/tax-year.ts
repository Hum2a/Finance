import { calendarDaysBetween } from './calendar';
import { APP_TIMEZONE } from './constants';

/** UK tax year label, for example `2026/27`. The year starts on 6 April. */
const TAX_YEAR_START_MONTH = 4;
const TAX_YEAR_START_DAY = 6;

type CalendarDate = {
  year: number;
  month: number;
  day: number;
};

function londonCalendarDate(input: Date | string): CalendarDate {
  if (typeof input === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
    if (!match) {
      throw new Error('Expected a YYYY-MM-DD date');
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!isRealCalendarDate(year, month, day)) {
      throw new Error('Expected a YYYY-MM-DD date');
    }
    return { year, month, day };
  }

  if (Number.isNaN(input.getTime())) {
    throw new Error('Invalid date');
  }

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(input);
  const year = Number(partValue(parts, 'year'));
  const month = Number(partValue(parts, 'month'));
  const day = Number(partValue(parts, 'day'));
  return { year, month, day };
}

function partValue(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  const value = parts.find((part) => part.type === type)?.value;
  if (!value) {
    throw new Error(`Missing ${type} from ${APP_TIMEZONE} date`);
  }
  return value;
}

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * Tax year containing `input`. A date string is already a calendar day.
 * A `Date` is read in Europe/London, so late UTC on 5 April can already be 6 April in London.
 */
/** Today's calendar date in Europe/London, as YYYY-MM-DD. */
export function londonDate(input: Date = new Date()): string {
  const { year, month, day } = londonCalendarDate(input);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Last day of a UK tax year. `2026/27` ends on 5 April 2027. */
export function taxYearEndDate(taxYear: string): string {
  const startYear = Number(taxYear.slice(0, 4));
  return `${startYear + 1}-04-05`;
}

/** Calendar days from `today` until 5 April, the end of the tax year that contains `today`. */
export function daysUntilTaxYearEnd(today: string): number {
  return calendarDaysBetween(today, taxYearEndDate(ukTaxYear(today)));
}

export function ukTaxYear(input: Date | string): string {
  const { year, month, day } = londonCalendarDate(input);
  const startYear =
    month > TAX_YEAR_START_MONTH || (month === TAX_YEAR_START_MONTH && day >= TAX_YEAR_START_DAY)
      ? year
      : year - 1;
  const end = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}/${end}`;
}
