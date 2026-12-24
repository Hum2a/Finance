/**
 * Live subscribable ICS calendar feed generator for bills and financial deadlines (PRJ-2098).
 */
import { formatPence } from './money';

export interface CalendarFeedEvent {
  readonly uid: string;
  readonly date: string; // YYYY-MM-DD (Europe/London)
  readonly summary: string;
  readonly description?: string | undefined;
  readonly amountPence?: number | undefined;
  readonly kind: 'bill' | 'card_due' | 'tax_deadline' | 'maturity' | 'reminder';
}

function escapeIcsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function toIcsDate(dateStr: string): string {
  return dateStr.replace(/-/g, '');
}

/**
 * Render an RFC 5545 VCALENDAR feed using all-day VALUE=DATE events for Europe/London dates.
 */
export function buildSubscribableIcsFeed(
  events: readonly CalendarFeedEvent[],
  options: {
    readonly calendarName?: string | undefined;
    readonly generatedAtIso?: string | undefined;
    readonly refreshIntervalHours?: number | undefined;
  } = {},
): string {
  const calendarName = options.calendarName ?? 'Finance Bills & Deadlines';
  const dtstamp = (options.generatedAtIso ?? new Date().toISOString())
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
  const refreshHours = Math.max(1, Math.min(24, Math.floor(options.refreshIntervalHours ?? 6)));

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hum2a Finance//Live Feed//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    'X-WR-TIMEZONE:Europe/London',
    `REFRESH-INTERVAL;VALUE=DURATION:PT${refreshHours}H`,
    `X-PUBLISHED-TTL:PT${refreshHours}H`,
  ];

  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date) || a.uid.localeCompare(b.uid));
  for (const ev of sorted) {
    const title = ev.amountPence !== undefined ? `${ev.summary} (${formatPence(ev.amountPence)})` : ev.summary;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcsText(ev.uid)}@finance.humza.website`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${toIcsDate(ev.date)}`,
      `SUMMARY:${escapeIcsText(title)}`,
      `CATEGORIES:${ev.kind.toUpperCase()}`,
    );
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
