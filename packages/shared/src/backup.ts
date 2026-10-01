import { z } from 'zod';
import {
  accountSchema,
  balanceSnapshotSchema,
  contributionSchema,
  providerSchema,
  rateHistorySchema,
} from './savings';

export const backupSchema = z.object({
  version: z.literal(1),
  providers: z.array(providerSchema),
  accounts: z.array(accountSchema),
  balanceSnapshots: z.array(balanceSnapshotSchema),
  rateHistory: z.array(rateHistorySchema),
  contributions: z.array(contributionSchema),
});

export type Backup = z.infer<typeof backupSchema>;

export const restoreRequestSchema = z.object({
  confirm: z.literal(true),
  backup: backupSchema,
});

export type RestoreRequest = z.infer<typeof restoreRequestSchema>;
