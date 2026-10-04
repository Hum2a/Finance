export const inputPounds = (value: number | null | undefined) => value == null ? '' : `${Math.trunc(value / 100)}.${String(value % 100).padStart(2, '0')}`;
export function monthLabel(value: string) {
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'Europe/London' }).format(new Date(`${value}-15T12:00:00Z`));
}
