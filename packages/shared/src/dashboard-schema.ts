import { z } from 'zod';
import {
  accountTypeSchema,
  calendarDateSchema,
  penceSchema,
  taxYearSchema,
} from './savings';

const carriedBalanceSchema = z.object({
  date: calendarDateSchema,
  balancePence: penceSchema.nullable(),
});

const allowanceBucketSchema = z.object({
  usedPence: z.number().int(),
  limitPence: z.number().int(),
  remainingPence: z.number().int(),
});

export const balanceHistoryResponseSchema = z.object({
  from: calendarDateSchema,
  to: calendarDateSchema,
  accountId: z.string().nullable(),
  account: z.array(carriedBalanceSchema).nullable(),
  total: z.array(carriedBalanceSchema),
  byType: z.record(accountTypeSchema, z.array(carriedBalanceSchema)),
});

export const isaAllowanceResponseSchema = z.object({
  taxYear: taxYearSchema,
  byType: z.object({
    cash: z.number().int(),
    stocks_shares: z.number().int(),
    lifetime: z.number().int(),
    innovative_finance: z.number().int(),
  }),
  overall: allowanceBucketSchema,
  lifetime: allowanceBucketSchema,
  cash: allowanceBucketSchema.nullable().default(null),
  assumed: z.boolean().default(false),
  cashLimitAssumesUnder65: z.boolean().default(false),
  lifetimeSubscriptionRoomPence: z.number().int(),
  lifetimeBonusPendingPence: z.number().int().nonnegative().default(0),
});

export type CarriedBalancePoint = z.infer<typeof carriedBalanceSchema>;
export type BalanceHistoryResponse = z.infer<
  typeof balanceHistoryResponseSchema
>;
export type IsaAllowanceResponse = z.infer<typeof isaAllowanceResponseSchema>;
