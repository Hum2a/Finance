import { accounts, balanceSnapshots, contributions, creditBalanceSnapshots, creditCards, creditEntries, creditStatements } from '@finance/db';
import {
  accountCategory,
  activityBalances,
  balanceHistoryQuerySchema,
  combineNetWorth,
  creditBalanceSeries,
  eachCalendarDate,
} from '@finance/shared';
import { and, eq, isNull, lte } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { creditBalanceSnapshotJson, creditCardJson, creditEntryJson, creditStatementJson } from '../credit/rows';
import { actor, parseInput } from '../savings/http';
import { contributionJson } from '../savings/rows';

export function registerNetWorthRoutes(app: Hono<ApiEnv>): void {
  /**
   * Daily net worth: cash, investments and pensions, less liability accounts
   * (stored as positive amounts owed) and credit-card debt.
   */
  app.get('/api/net-worth/history', async (c) => {
    const { db, userId } = actor(c);
    const query = parseInput(balanceHistoryQuerySchema, { from: c.req.query('from'), to: c.req.query('to') });
    const [accountRows, snapshots, entries, cards, cardEntries, statements, cardSnapshots] = await Promise.all([
      db.select().from(accounts).where(and(eq(accounts.userId, userId), isNull(accounts.archivedAt))),
      db
        .select()
        .from(balanceSnapshots)
        .where(and(eq(balanceSnapshots.userId, userId), lte(balanceSnapshots.recordedOn, query.to))),
      db
        .select()
        .from(contributions)
        .where(and(eq(contributions.userId, userId), lte(contributions.contributedOn, query.to))),
      db.select().from(creditCards).where(and(eq(creditCards.userId, userId), isNull(creditCards.archivedAt))),
      db.select().from(creditEntries).where(eq(creditEntries.userId, userId)),
      db.select().from(creditStatements).where(eq(creditStatements.userId, userId)),
      db.select().from(creditBalanceSnapshots).where(eq(creditBalanceSnapshots.userId, userId)),
    ]);
    const movements = entries.map(contributionJson);
    const series = (ids: string[]) =>
      activityBalances({ from: query.from, to: query.to, snapshots, entries: movements, accountIds: ids }).total.map(
        (point) => point.balancePence,
      );
    const assetIds = accountRows.filter((row) => accountCategory(row) !== 'liability').map((row) => row.id);
    const liabilityIds = accountRows.filter((row) => accountCategory(row) === 'liability').map((row) => row.id);
    const parsedEntries = cardEntries.map(creditEntryJson);
    const parsedStatements = statements.map(creditStatementJson);
    const parsedCardSnapshots = cardSnapshots.map(creditBalanceSnapshotJson);
    const cardSeries = cards
      .map(creditCardJson)
      .map((card) => creditBalanceSeries(card, parsedEntries, parsedStatements, query.from, query.to, parsedCardSnapshots));
    return c.json({
      from: query.from,
      to: query.to,
      points: combineNetWorth(eachCalendarDate(query.from, query.to), series(assetIds), [series(liabilityIds), ...cardSeries]),
    });
  });
}
