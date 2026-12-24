/**
 * Streaming CSV formatting, chunking, and export size-limit guards (PRJ-2136).
 */

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  // Mitigate spreadsheet formula injection when exported to Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatCsvRow(cells: readonly (string | number | boolean | null | undefined)[]): string {
  return cells.map(escapeCsvCell).join(',') + '\r\n';
}

export function evaluateExportSizeLimit(
  rowCount: number,
  estimatedBytes: number,
  limits: { readonly maxRows?: number | undefined; readonly maxBytes?: number | undefined } = {},
): { readonly allowed: boolean; readonly reason: string | null } {
  const maxRows = limits.maxRows ?? 100_000;
  const maxBytes = limits.maxBytes ?? 50 * 1024 * 1024;
  if (rowCount > maxRows) {
    return { allowed: false, reason: `Export exceeds row limit (${rowCount} > ${maxRows})` };
  }
  if (estimatedBytes > maxBytes) {
    return { allowed: false, reason: `Export exceeds byte limit (${estimatedBytes} > ${maxBytes})` };
  }
  return { allowed: true, reason: null };
}

export function chunkItems<T>(items: readonly T[], chunkSize: number): T[][] {
  const size = Math.max(1, Math.floor(chunkSize));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}
