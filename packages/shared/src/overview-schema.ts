import { z } from 'zod';
import { basisPointsSchema, calendarDateSchema, penceSchema, accountSchema, providerSchema } from './savings';

export const depositStatusSchema = z.enum(['deposited', 'not_yet', 'missed']);

export const accountOverviewRowSchema = z.object({
  account: accountSchema,
  provider: providerSchema,
  latestBalancePence: penceSchema.nullable(),
  latestRecordedOn: calendarDateSchema.nullable(),
  previousBalancePence: penceSchema.nullable(),
  previousRecordedOn: calendarDateSchema.nullable(),
  deltaPence: penceSchema.nullable(),
  aerBps: basisPointsSchema.nullable(),
  daysToMaturity: z.number().int().nullable(),
  regularSaverDeposit: depositStatusSchema.nullable(),
});

export const overviewResponseSchema = z.object({
  asOf: calendarDateSchema,
  accounts: z.array(accountOverviewRowSchema),
});

export type AccountOverviewRow = z.infer<typeof accountOverviewRowSchema>;
export type OverviewResponse = z.infer<typeof overviewResponseSchema>;
