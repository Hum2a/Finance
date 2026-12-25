import { z } from 'zod';
import { calendarDaysBetween } from './calendar';
import { calendarDateSchema, penceSchema, taxYearSchema } from './savings';

const idSchema = z.string().min(1);

/**
 * Accept either a raw JSON array `[...]` or an envelope object such as
 * `{ items: [...] }` / `{ entries: [...] }`.
 */
export function unwrapBulkBody(body: unknown, keys: readonly string[] = ['items']): unknown[] {
  if (Array.isArray(body)) return body;
  if (body !== null && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    for (const key of keys) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
  }
  const accepted = ['JSON array', ...keys.map((key) => `{ ${key}: [...] }`)].join(' or ');
  throw new TypeError(`Expected ${accepted}.`);
}

function normalizeBalanceBulkItem(raw: unknown): unknown {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  return {
    account_id: obj.account_id ?? obj.accountId,
    balance_pence: obj.balance_pence ?? obj.balancePence,
    recorded_on: obj.recorded_on ?? obj.recordedOn,
    ...(obj.source !== undefined ? { source: obj.source } : {}),
    ...(obj.note !== undefined ? { note: obj.note } : {}),
  };
}

/** Spreadsheet "update everything" body. One row replaces that account's day. */
export const balanceBulkItemSchema = z.preprocess(
  normalizeBalanceBulkItem,
  z.object({
    account_id: idSchema,
    balance_pence: penceSchema,
    recorded_on: calendarDateSchema,
    source: z.enum(['manual', 'emma', 'api']).optional(),
    note: z.string().trim().max(2000).nullable().optional(),
  })
);

export const balanceBulkSchema = z.array(balanceBulkItemSchema).min(1).max(200);

export const accountBalanceSnapshotInputSchema = z.object({
  recordedOn: calendarDateSchema,
  balancePence: penceSchema,
  source: z.enum(['manual', 'emma', 'api']).optional(),
  note: z.string().trim().max(2000).nullable().optional(),
});

export const balanceHistoryQuerySchema = z
  .object({
    account_id: idSchema.optional(),
    from: calendarDateSchema,
    to: calendarDateSchema,
  })
  .refine((value) => value.from <= value.to, {
    path: ['from'],
    message: 'from must be on or before to',
  })
  .refine((value) => calendarDaysBetween(value.from, value.to) <= 3660, {
    path: ['to'],
    message: 'Range is longer than 10 years',
  });

export const isaAllowanceQuerySchema = z.object({
  tax_year: taxYearSchema.optional(),
});

export const savingsListQuerySchema = z.object({
  account_id: idSchema.optional(),
  tax_year: taxYearSchema.optional(),
});

export type BalanceBulkItem = z.infer<typeof balanceBulkItemSchema>;
export type BalanceHistoryQuery = z.infer<typeof balanceHistoryQuerySchema>;
