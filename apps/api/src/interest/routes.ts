import { accounts, balanceSnapshots, contributions, providers, rateHistory, transactions } from '@finance/db';
import { countsAsSavings, importedInterestEntries, interestEarned, interestReportSchema, londonDate, type Contribution } from '@finance/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { actor } from '../savings/http';

export function registerInterestRoutes(app: Hono<ApiEnv>): void {
  /** Interest logged versus interest the recorded rates and balances imply. */
  app.get('/api/interest', async (c) => {
    const { db, userId } = actor(c);
    const [accountRows, providerRows, snapshotRows, entryRows, rateRows, transactionRows] = await Promise.all([
      db
        .select()
        .from(accounts)
        .where(and(eq(accounts.userId, userId), isNull(accounts.archivedAt))),
      db.select().from(providers).where(eq(providers.userId, userId)),
      db.select().from(balanceSnapshots).where(eq(balanceSnapshots.userId, userId)),
      db.select().from(contributions).where(eq(contributions.userId, userId)),
      db.select().from(rateHistory).where(eq(rateHistory.userId, userId)),
      db.select().from(transactions).where(eq(transactions.userId, userId)),
    ]);
    const providerById = new Map(providerRows.map((row) => [row.id, row]));
    const report = interestEarned({
      today: londonDate(),
      accounts: accountRows.filter((row) => countsAsSavings(row)).map((row) => {
        const provider = providerById.get(row.providerId);
        return {
          id: row.id,
          name: row.name,
          providerId: row.providerId,
          providerName: provider?.name ?? 'Unknown provider',
          providerColour: provider?.colour ?? null,
          type: row.type,
          openedOn: row.openedOn,
          maturesOn: row.maturesOn,
          interestPayment: row.interestPayment === 'at_maturity' ? 'maturity' : row.interestPayment,
        };
      }),
      snapshots: snapshotRows,
      entries: [
        ...entryRows.map((row) => ({
          accountId: row.accountId,
          contributedOn: row.contributedOn,
          amountPence: row.amountPence,
          affectsBalance: row.affectsBalance,
          isPlanned: row.isPlanned,
          kind: row.kind as Contribution['kind'],
        })),
        // Interest imported as a transaction (e.g. Emma) counts too, once.
        ...importedInterestEntries(transactionRows, entryRows),
      ],
      rates: rateRows,
    });
    return c.json(interestReportSchema.parse(report));
  });
}
