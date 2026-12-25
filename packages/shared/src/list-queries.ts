import { z } from 'zod';
import { booleanParam, parseMultiValue } from './bill-queries';
import { normalisePageRequest } from './pagination';

export { booleanParam, parseMultiValue };

export const sortDirSchema = z.enum(['asc', 'desc']);
export type SortDir = z.infer<typeof sortDirSchema>;

export const viewModeSchema = z.enum(['compact', 'full']);

export const listLimitSchema = z.coerce.number().int().min(1).max(500);
export const listOffsetSchema = z.coerce.number().int().min(0).max(100000);

export function hasAnyParam(
  getAll: (key: string) => string[],
  keys: readonly string[],
): boolean {
  return keys.some((k) => getAll(k).length > 0);
}

export function validateEnumFilter<T extends string>(
  param: string,
  raw: string | readonly string[] | undefined,
  allowed: readonly T[],
): { ok: true; values: T[] } | { ok: false; error: string } {
  const values = parseMultiValue(raw);
  const allowedSet = new Set<string>(allowed);
  const invalid = values.filter((v) => !allowedSet.has(v));
  if (invalid.length > 0) {
    return {
      ok: false,
      error: `Invalid ${param} value(s): ${invalid.join(', ')}. Allowed: ${allowed.join(', ')}.`,
    };
  }
  return { ok: true, values: values as T[] };
}

export function validateFieldsParam(
  raw: string | readonly string[] | undefined,
  allowed: readonly string[],
): { ok: true; fields: string[] } | { ok: false; error: string } {
  const fields = parseMultiValue(raw);
  const allowedSet = new Set(allowed);
  const invalid = fields.filter((f) => !allowedSet.has(f));
  if (invalid.length > 0) {
    return {
      ok: false,
      error: `Unknown fields: ${invalid.join(', ')}. Allowed: ${allowed.join(', ')}.`,
    };
  }
  return { ok: true, fields };
}

export function projectFields<T extends Record<string, unknown>>(
  row: T,
  fields: readonly string[],
): Record<string, unknown> {
  if (fields.length === 0) return row;
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f in row) out[f] = row[f];
  }
  return out;
}

/** Nulls always sort last in both ascending and descending directions. */
export function compareNullableNumber(
  a: number | null | undefined,
  b: number | null | undefined,
  dir: SortDir = 'asc',
): number {
  const aNull = a == null || Number.isNaN(a);
  const bNull = b == null || Number.isNaN(b);
  if (aNull && bNull) return 0;
  if (aNull) return 1;
  if (bNull) return -1;
  return dir === 'desc' ? b! - a! : a! - b!;
}

/** Nulls always sort last in both ascending and descending directions. */
export function compareNullableString(
  a: string | null | undefined,
  b: string | null | undefined,
  dir: SortDir = 'asc',
  caseInsensitive = false,
): number {
  const aNull = a == null;
  const bNull = b == null;
  if (aNull && bNull) return 0;
  if (aNull) return 1;
  if (bNull) return -1;
  const cmp = caseInsensitive
    ? a!.localeCompare(b!, 'en', { sensitivity: 'base' })
    : a!.localeCompare(b!);
  return dir === 'desc' ? -cmp : cmp;
}

export function buildListEnvelope<T>(
  allItems: readonly T[],
  req: { limit?: number | undefined; offset?: number | undefined },
): {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
} {
  const { limit, offset } = normalisePageRequest(req, { defaultLimit: 100, maxLimit: 500 });
  const items = allItems.slice(offset, offset + limit);
  const hasMore = offset + items.length < allItems.length;
  return {
    items,
    total: allItems.length,
    limit,
    offset,
    hasMore,
    nextOffset: hasMore ? offset + items.length : null,
  };
}
