import { creditBalanceSnapshots, creditCards, creditEntries, creditStatements } from '@finance/db';
import {
  creditBalanceSnapshotSchema,
  creditCardSchema,
  creditEntrySchema,
  creditStatementSchema,
} from '@finance/shared';
export const creditCardJson = (row: typeof creditCards.$inferSelect) =>
  creditCardSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
    connectionCheckedAt: row.connectionCheckedAt?.toISOString() ?? null,
  });
export const creditEntryJson = (row: typeof creditEntries.$inferSelect) =>
  creditEntrySchema.parse({ ...row, createdAt: row.createdAt.toISOString() });
export const creditStatementJson = (row: typeof creditStatements.$inferSelect) =>
  creditStatementSchema.parse({ ...row, createdAt: row.createdAt.toISOString() });
export const creditBalanceSnapshotJson = (row: typeof creditBalanceSnapshots.$inferSelect) =>
  creditBalanceSnapshotSchema.parse({ ...row, createdAt: row.createdAt.toISOString() });
