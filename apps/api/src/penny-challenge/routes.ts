import { accounts, contributions } from '@finance/db';
import {
  calendarDateSchema,
  londonDate,
  pennyChallengeConfigSchema,
  ukTaxYear,
} from '@finance/shared';
import { and, eq } from 'drizzle-orm';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { actor, HttpError, parseInput, readJson, write } from '../savings/http';
import { accountJson, contributionJson } from '../savings/rows';
import { catchUpPennyChallenges, configurePennyChallenge } from './service';

const withdrawalInputSchema = z
  .object({
    withdrawnOn: calendarDateSchema,
    amountPence: z.number().int().positive().max(2_147_483_647),
    toAccountId: z.string().min(1).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export function registerPennyChallengeRoutes(app: Hono<ApiEnv>) {
  app.post('/api/penny-challenges/catch-up', async (c) => {
    const { db, userId } = actor(c);
    return c.json(await catchUpPennyChallenges(db, userId, londonDate()), 200, { 'Cache-Control': 'no-store' });
  });
  app.put('/api/accounts/:id/penny-challenge', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(pennyChallengeConfigSchema, await readJson(c));
    const row = await write(() => configurePennyChallenge(db, userId, c.req.param('id'), input, londonDate()));
    return c.json(accountJson(row));
  });
  app.post('/api/accounts/:id/penny-challenge/withdrawals', async (c) => {
    const { db, userId } = actor(c);
    const accountId = c.req.param('id');
    const input = parseInput(withdrawalInputSchema, await readJson(c));
    if (input.withdrawnOn > londonDate()) {
      throw new HttpError(400, 'Record withdrawals only once they happen.');
    }
    const created = await write(() =>
      db.transaction(async (tx) => {
        const [account] = await tx
          .select()
          .from(accounts)
          .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
          .for('update');
        if (!account) throw new HttpError(404, 'Account not found');
        if (account.archivedAt) {
          throw new HttpError(400, 'Restore this account before recording withdrawals.');
        }
        if (input.toAccountId) {
          const [dest] = await tx
            .select({ id: accounts.id })
            .from(accounts)
            .where(and(eq(accounts.userId, userId), eq(accounts.id, input.toAccountId)));
          if (!dest) throw new HttpError(404, 'Destination account not found.');
        }
        const id = crypto.randomUUID();
        const [row] = await tx
          .insert(contributions)
          .values({
            id,
            userId,
            accountId,
            amountPence: -Math.abs(input.amountPence),
            contributedOn: input.withdrawnOn,
            taxYear: ukTaxYear(input.withdrawnOn),
            isIsaSubscription: false,
            note: input.note ?? 'Penny challenge withdrawal',
            kind: 'withdrawal',
            affectsBalance: true,
            isPlanned: false,
            isaTreatment: 'none',
          })
          .returning();
        if (!row) throw new Error('Withdrawal was not saved.');
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'contribution',
          entityId: id,
          detail: { operation: 'penny_challenge_withdrawal', accountId, amountPence: input.amountPence },
        });
        return row;
      })
    );
    return c.json(contributionJson(created), 201);
  });
}
