import {
  accounts,
  balanceSnapshots,
  contributions,
  providers,
  rateHistory,
  type FinanceAuthDb,
} from '@finance/db';
import type { Backup } from '@finance/shared';
import { eq } from 'drizzle-orm';
import { HttpError } from '../savings/http';

export function assertBackupGraph(backup: Backup): void {
  const providerIds = uniqueIds(
    backup.providers.map((row) => row.id),
    'provider'
  );
  const accountIds = uniqueIds(
    backup.accounts.map((row) => row.id),
    'account'
  );
  uniqueIds(
    backup.balanceSnapshots.map((row) => row.id),
    'balance'
  );
  uniqueIds(
    backup.rateHistory.map((row) => row.id),
    'rate'
  );
  uniqueIds(
    backup.contributions.map((row) => row.id),
    'contribution'
  );
  const days = new Set<string>();
  for (const account of backup.accounts) {
    if (!providerIds.has(account.providerId))
      throw new HttpError(400, 'Account provider is missing');
  }
  for (const snapshot of backup.balanceSnapshots) {
    if (!accountIds.has(snapshot.accountId)) throw new HttpError(400, 'Balance account is missing');
    const key = `${snapshot.accountId}:${snapshot.recordedOn}`;
    if (days.has(key)) throw new HttpError(400, 'Duplicate balance day');
    days.add(key);
  }
  for (const rate of backup.rateHistory) {
    if (!accountIds.has(rate.accountId)) throw new HttpError(400, 'Rate account is missing');
  }
  for (const contribution of backup.contributions) {
    if (!accountIds.has(contribution.accountId))
      throw new HttpError(400, 'Contribution account is missing');
  }
  const transfers = new Map<string, Backup['contributions']>();
  for (const entry of backup.contributions) {
    if (entry.transferId)
      transfers.set(entry.transferId, [...(transfers.get(entry.transferId) ?? []), entry]);
  }
  for (const pair of transfers.values()) {
    const sent = pair.find((entry) => entry.amountPence < 0);
    const received = pair.find((entry) => entry.amountPence > 0);
    if (
      pair.length !== 2 ||
      !sent ||
      !received ||
      sent.accountId === received.accountId ||
      sent.amountPence + received.amountPence !== 0 ||
      sent.contributedOn > received.contributedOn ||
      sent.isPlanned !== received.isPlanned ||
      !sent.affectsBalance ||
      !received.affectsBalance
    )
      throw new HttpError(
        400,
        'A linked transfer must contain matching outgoing and incoming payments.'
      );
  }
}

function uniqueIds(ids: string[], label: string): Set<string> {
  const set = new Set(ids);
  if (set.size !== ids.length) throw new HttpError(400, `Duplicate ${label} id`);
  return set;
}

function at(value: string | null): Date | null {
  return value == null ? null : new Date(value);
}

/** Replaces the signed-in user's savings rows. Auth tables are left alone. */
export async function replaceUserData(
  db: FinanceAuthDb,
  userId: string,
  backup: Backup
): Promise<void> {
  assertBackupGraph(backup);
  await db.transaction(async (tx) => {
    await tx.delete(contributions).where(eq(contributions.userId, userId));
    await tx.delete(rateHistory).where(eq(rateHistory.userId, userId));
    await tx.delete(balanceSnapshots).where(eq(balanceSnapshots.userId, userId));
    await tx.delete(accounts).where(eq(accounts.userId, userId));
    await tx.delete(providers).where(eq(providers.userId, userId));
    if (backup.providers.length > 0) {
      await tx.insert(providers).values(
        backup.providers.map((row) => ({
          id: row.id,
          userId,
          name: row.name,
          colour: row.colour,
          notes: row.notes,
          archivedAt: at(row.archivedAt),
        }))
      );
    }
    if (backup.accounts.length > 0) {
      await tx.insert(accounts).values(
        backup.accounts.map((row) => ({
          id: row.id,
          userId,
          providerId: row.providerId,
          name: row.name,
          type: row.type,
          isIsa: row.isIsa,
          isaType: row.isaType,
          isFlexibleIsa: row.isFlexibleIsa,
          openedOn: row.openedOn,
          maturesOn: row.maturesOn,
          noticeDays: row.noticeDays,
          monthlyLimitPence: row.monthlyLimitPence,
          depositDay: row.depositDay,
          status: row.status,
          source: row.source,
          externalId: row.externalId,
          sortOrder: row.sortOrder,
          notes: row.notes,
          createdAt: new Date(row.createdAt),
          archivedAt: at(row.archivedAt),
        }))
      );
    }
    if (backup.balanceSnapshots.length > 0) {
      await tx.insert(balanceSnapshots).values(
        backup.balanceSnapshots.map((row) => ({
          id: row.id,
          userId,
          accountId: row.accountId,
          balancePence: row.balancePence,
          recordedOn: row.recordedOn,
          note: row.note,
          createdAt: new Date(row.createdAt),
        }))
      );
    }
    if (backup.rateHistory.length > 0) {
      await tx.insert(rateHistory).values(
        backup.rateHistory.map((row) => ({
          id: row.id,
          userId,
          accountId: row.accountId,
          aerBps: row.aerBps,
          effectiveFrom: row.effectiveFrom,
          isBonus: row.isBonus,
          bonusEndsOn: row.bonusEndsOn,
        }))
      );
    }
    if (backup.contributions.length > 0) {
      await tx.insert(contributions).values(
        backup.contributions.map((row) => ({
          id: row.id,
          userId,
          accountId: row.accountId,
          amountPence: row.amountPence,
          contributedOn: row.contributedOn,
          taxYear: row.taxYear,
          isIsaSubscription: row.isIsaSubscription,
          note: row.note,
          kind: row.kind,
          affectsBalance: row.affectsBalance,
          isPlanned: row.isPlanned,
          transferId: row.transferId,
          isaTreatment: row.isaTreatment,
        }))
      );
    }
  });
}
