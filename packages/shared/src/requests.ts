import { z } from 'zod';
import { calendarDaysBetween } from './calendar';
import { calendarDateSchema, penceSchema, taxYearSchema } from './savings';

const idSchema = z.string().min(1);

/** Spreadsheet "update everything" body. One row replaces that account's day. */
export const balanceBulkItemSchema = z.object({
  account_id: idSchema,
  balance_pence: penceSchema,
  recorded_on: calendarDateSchema,
});

export const balanceBulkSchema = z.array(balanceBulkItemSchema).min(1).max(200);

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
