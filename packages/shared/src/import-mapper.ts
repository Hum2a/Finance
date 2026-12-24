/**
 * Generic CSV/XLSX row import mapper with non-GBP FX conversion to integer pence (PRJ-2093).
 */

export interface ImportColumnMapping {
  readonly date: string;
  readonly description: string;
  readonly amount: string;
  readonly currency?: string | undefined;
  readonly externalId?: string | undefined;
  readonly category?: string | undefined;
  readonly merchant?: string | undefined;
  readonly invertSign?: boolean | undefined;
}

export interface MappedImportRow {
  readonly date: string; // YYYY-MM-DD
  readonly description: string;
  readonly amountPence: number; // integer GBP pence (after FX if non-GBP)
  readonly originalCurrency: string;
  readonly originalAmountMinor: number;
  readonly fxRateUsed: number | null;
  readonly fxApplied: boolean;
  readonly externalId: string | null;
  readonly category: string | null;
  readonly merchant: string | null;
}

export interface ImportMapResult {
  readonly rows: MappedImportRow[];
  readonly errors: { readonly rowIndex: number; readonly reason: string }[];
}

function normaliseDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const uk = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (uk) return `${uk[3]}-${uk[2]}-${uk[1]}`;
  return null;
}

function parseMinorUnits(raw: string): number | null {
  const cleaned = raw.trim().replace(/[£$,\s]/g, '');
  if (!cleaned || !/^-?\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

/**
 * Map raw string rows using `mapping`.
 * `fxRatesToGbp` maps uppercase ISO currency code (e.g. `USD`, `EUR`) to GBP per 1 unit of foreign currency.
 */
export function mapGenericImportRows(
  rawRows: readonly Record<string, string | undefined>[],
  mapping: ImportColumnMapping,
  fxRatesToGbp: Readonly<Record<string, number>> = {},
): ImportMapResult {
  const rows: MappedImportRow[] = [];
  const errors: { rowIndex: number; reason: string }[] = [];

  for (let i = 0; i < rawRows.length; i += 1) {
    const rec = rawRows[i]!;
    const rawDate = rec[mapping.date] ?? '';
    const date = normaliseDate(rawDate);
    if (!date) {
      errors.push({ rowIndex: i, reason: `Invalid date "${rawDate}"` });
      continue;
    }

    const description = (rec[mapping.description] ?? '').trim();
    if (!description) {
      errors.push({ rowIndex: i, reason: 'Missing description' });
      continue;
    }

    const rawAmount = rec[mapping.amount] ?? '';
    let minor = parseMinorUnits(rawAmount);
    if (minor === null) {
      errors.push({ rowIndex: i, reason: `Invalid amount "${rawAmount}"` });
      continue;
    }
    if (mapping.invertSign) minor = -minor;

    const currency = (mapping.currency ? rec[mapping.currency] : undefined)?.trim().toUpperCase() || 'GBP';
    let amountPence = minor;
    let fxRateUsed: number | null = null;
    let fxApplied = false;

    if (currency !== 'GBP') {
      const rate = fxRatesToGbp[currency];
      if (!rate || !Number.isFinite(rate) || rate <= 0) {
        errors.push({ rowIndex: i, reason: `Missing FX rate for currency "${currency}"` });
        continue;
      }
      amountPence = Math.round(minor * rate);
      fxRateUsed = rate;
      fxApplied = true;
    }

    rows.push({
      date,
      description,
      amountPence,
      originalCurrency: currency,
      originalAmountMinor: minor,
      fxRateUsed,
      fxApplied,
      externalId: mapping.externalId ? rec[mapping.externalId]?.trim() || null : null,
      category: mapping.category ? rec[mapping.category]?.trim() || null : null,
      merchant: mapping.merchant ? rec[mapping.merchant]?.trim() || null : null,
    });
  }

  return { rows, errors };
}
