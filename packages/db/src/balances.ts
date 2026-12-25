import { and, desc, eq, lte } from 'drizzle-orm';
import type { TablesRelationalConfig } from 'drizzle-orm/relations';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { balanceSnapshots } from './schema/savings';

type Database<
  TQueryResult extends PgQueryResultHKT,
  TFullSchema extends Record<string, unknown>,
  TSchema extends TablesRelationalConfig,
> = PgDatabase<TQueryResult, TFullSchema, TSchema>;

function requireUserId(userId: string) {
  if (userId.trim() === '') {
    throw new Error('userId is required');
  }
}

/**
 * Latest snapshot per account for one user.
 * Distinct on account_id, newest recorded_on first. The user id is required.
 */
export function latestBalancesForUser<
  TQueryResult extends PgQueryResultHKT,
  TFullSchema extends Record<string, unknown>,
  TSchema extends TablesRelationalConfig,
>(db: Pick<Database<TQueryResult, TFullSchema, TSchema>, 'selectDistinctOn'>, userId: string, asOf?: string) {
  requireUserId(userId);

  return db
    .selectDistinctOn([balanceSnapshots.accountId])
    .from(balanceSnapshots)
    .where(and(eq(balanceSnapshots.userId, userId), asOf ? lte(balanceSnapshots.recordedOn, asOf) : undefined))
    .orderBy(
      balanceSnapshots.accountId,
      desc(balanceSnapshots.recordedOn),
      desc(balanceSnapshots.createdAt),
    );
}

export type BalanceSnapshotWrite = {
  id: string;
  userId: string;
  accountId: string;
  balancePence: number;
  recordedOn: string;
  source?: 'manual' | 'emma' | 'api';
  note: string | null;
};

/**
 * Insert a snapshot, or replace the existing row for that account and calendar day.
 * Uniqueness is (account_id, recorded_on).
 */
export function upsertBalanceSnapshot<
  TQueryResult extends PgQueryResultHKT,
  TFullSchema extends Record<string, unknown>,
  TSchema extends TablesRelationalConfig,
>(
  db: Database<TQueryResult, TFullSchema, TSchema>,
  values: BalanceSnapshotWrite,
  options?: { keepNote?: boolean },
) {
  requireUserId(values.userId);

  return db
    .insert(balanceSnapshots)
    .values({ ...values, source: values.source ?? 'manual' })
    .onConflictDoUpdate({
      target: [balanceSnapshots.accountId, balanceSnapshots.recordedOn],
      set: {
        userId: values.userId,
        balancePence: values.balancePence,
        ...(values.source !== undefined ? { source: values.source } : {}),
        ...(options?.keepNote ? {} : { note: values.note }),
      },
    });
}
