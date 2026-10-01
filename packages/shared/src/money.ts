/** Parse a pounds string into integer pence. Empty or unreadable input returns null. */
export function parsePoundsToPence(input: string): number | null {
  const trimmed = input
    .trim()
    .replace(/£/g, '')
    .replace(/,/g, '')
    .replace(/\s/g, '')
    .replace(/\.$/, '');
  if (!trimmed) return null;
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  const pounds = Number(match[2]);
  if (!Number.isSafeInteger(pounds)) return null;
  const fraction = match[3] ?? '';
  const pence = fraction.length === 0 ? 0 : fraction.length === 1 ? Number(fraction) * 10 : Number(fraction);
  const signed = (match[1] === '-' ? -1 : 1) * (pounds * 100 + pence);
  return Number.isSafeInteger(signed) ? signed : null;
}

/** Parse a percent such as "5.25" or "5.25%" into basis points. */
export function parsePercentToBps(input: string): number | null {
  const trimmed = input.trim().replace(/%/g, '').replace(/\s/g, '');
  if (!trimmed) return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = (match[2] ?? '').padEnd(2, '0');
  const bps = whole * 100 + (fraction === '' ? 0 : Number(fraction));
  return Number.isSafeInteger(bps) ? bps : null;
}

export function formatPence(pence: number): string {
  const sign = pence < 0 ? '-' : '';
  const abs = Math.abs(pence);
  const pounds = Math.trunc(abs / 100);
  const remainder = abs % 100;
  return `${sign}£${pounds.toLocaleString('en-GB')}.${String(remainder).padStart(2, '0')}`;
}

export function formatBps(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const fraction = String(Math.abs(bps % 100)).padStart(2, '0');
  return `${whole}.${fraction}%`;
}
