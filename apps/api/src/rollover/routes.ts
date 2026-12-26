import {
  accounts,
  balanceSnapshots,
  contributions,
  providers,
  rateHistory,
  upsertBalanceSnapshot,
} from '@finance/db';
import {
  accountCreateSchema,
  activityBalances,
  activityEntrySchema,
  addCalendarDays,
  awaitingRollover,
  buildRollover,
  contributionSchema,
  londonDate,
  rolloverRequestSchema,
} from '@finance/shared';
import { and, eq, lte } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import { recordTransfer, validateActivityAccount } from '../savings/activity-routes';
import { HttpError, actor, parseInput, readJson, write } from '../savings/http';
import { accountJson, contributionJson } from '../savings/rows';

export function registerRolloverRoutes(app: Hono<ApiEnv>): void {
  /**
   * Rolls a matured fixed term or regular saver into another account in one
   * transaction: final balance, optional interest, the linked transfer, and
   * the matured status with `rolled_into_account_id`. See `buildRollover`.
   */
  app.post('/api/accounts/:id/rollover', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const input = parseInput(rolloverRequestSchema, await readJson(c));
    const today = londonDate();
    const result = await write(() =>
      db.transaction(async (tx) => {
        const [matured] = await tx
          .select()
          .from(accounts)
          .where(and(eq(accounts.userId, userId), eq(accounts.id, id)));
        if (!matured) throw new HttpError(404, 'Account not found');
        if (!matured.maturesOn || !awaitingRollover({ ...matured, archivedAt: matured.archivedAt?.toISOString() ?? null }, today))
          throw new HttpError(400, 'Only an active fixed term or regular saver that has matured can be rolled over.');
        if (input.movedOn < matured.maturesOn || input.movedOn > today)
          throw new HttpError(400, 'The money must move between the maturity date and today.');

        let destinationId: string;
        if (input.newAccount) {
          const [provider] = await tx
            .select({ id: providers.id })
            .from(providers)
            .where(and(eq(providers.userId, userId), eq(providers.id, input.newAccount.providerId)));
          if (!provider) throw new HttpError(404, 'Provider not found');
          const { aerBps, ...fields } = input.newAccount;
          const account = parseInput(accountCreateSchema, { ...fields, openedOn: input.movedOn });
          destinationId = crypto.randomUUID();
          await tx.insert(accounts).values({
            id: destinationId,
            userId,
            ...account,
            archivedAt: null,
            lastSyncedAt: account.lastSyncedAt ? new Date(account.lastSyncedAt) : null,
            connectionCheckedAt: account.connectionCheckedAt
              ? new Date(account.connectionCheckedAt)
              : null,
          });
          if (aerBps != null)
            await tx
              .insert(rateHistory)
              .values({ id: crypto.randomUUID(), userId, accountId: destinationId, aerBps, effectiveFrom: input.movedOn });
        } else {
          const [destination] = await tx
            .select()
            .from(accounts)
            .where(and(eq(accounts.userId, userId), eq(accounts.id, input.destinationAccountId!)));
          if (!destination) throw new HttpError(404, 'Destination account not found');
          if (destination.id === matured.id || destination.archivedAt || destination.status !== 'active')
            throw new HttpError(400, 'Choose an open account other than the matured one.');
          destinationId = destination.id;
        }

        const principalPence = await balanceBefore(tx, userId, matured.id, matured.maturesOn);
        const plan = buildRollover({
          matured: { id: matured.id, name: matured.name, maturesOn: matured.maturesOn },
          destinationId,
          destinationIsNew: input.newAccount != null,
          principalPence,
          finalBalancePence: input.finalBalancePence,
          movedOn: input.movedOn,
          logInterest: input.logInterest,
          isIsaTransfer: input.isIsaTransfer,
          transferId: crypto.randomUUID(),
        });
        for (const snapshot of plan.snapshots)
          await upsertBalanceSnapshot(tx, { id: crypto.randomUUID(), userId, note: 'Maturity rollover', ...snapshot });
        if (plan.interest) {
          const entry = parseInput(activityEntrySchema, plan.interest);
          await validateActivityAccount(tx, userId, entry);
          await tx.insert(contributions).values({ id: crypto.randomUUID(), userId, ...entry });
        }
        if (plan.transfer) await recordTransfer(tx, userId, plan.transfer, false);
        const [updated] = await tx
          .update(accounts)
          .set(plan.maturedPatch)
          .where(and(eq(accounts.userId, userId), eq(accounts.id, matured.id)))
          .returning();
        await recordAudit(tx, {
          userId,
          action: 'rollover',
          entity: 'account',
          entityId: matured.id,
          detail: { fromAccountId: matured.id, toAccountId: destinationId, amountPence: input.finalBalancePence },
          ip: clientIp(c.req.raw.headers),
        });
        return { matured: accountJson(updated!), destinationAccountId: destinationId };
      }),
    );
    return c.json(result, 201);
  });
}

/** Balance at the end of the day before maturity, from statements and posted movements. */
async function balanceBefore(
  tx: Parameters<typeof recordTransfer>[0],
  userId: string,
  accountId: string,
  maturesOn: string,
): Promise<number | null> {
  const day = addCalendarDays(maturesOn, -1);
  const [snapshots, entries] = await Promise.all([
    tx
      .select()
      .from(balanceSnapshots)
      .where(and(eq(balanceSnapshots.userId, userId), eq(balanceSnapshots.accountId, accountId), lte(balanceSnapshots.recordedOn, day))),
    tx
      .select()
      .from(contributions)
      .where(and(eq(contributions.userId, userId), eq(contributions.accountId, accountId), lte(contributions.contributedOn, day))),
  ]);
  return (
    activityBalances({
      from: day,
      to: day,
      snapshots,
      entries: entries.map((row) => contributionSchema.parse(contributionJson(row))),
      accountIds: [accountId],
    }).byAccount[accountId]?.[0]?.balancePence ?? null
  );
}
