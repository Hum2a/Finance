import {
  accounts,
  balanceSnapshots,
  contributions,
  creditBalanceSnapshots,
  creditCards,
  creditEntries,
  creditStatements,
  latestBalancesForUser,
} from '@finance/db';
import {
  accountSchema,
  activityBalances,
  buildUpcomingCashflow,
  hasPermission,
  isBalanceStale,
  londonDate,
  queryRecordFromEntries,
  type UpcomingCashflowAccountInput,
} from '@finance/shared';
import { eq, lte, and } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { billsBackup } from '../bills/routes';
import {
  creditBalanceSnapshotJson,
  creditCardJson,
  creditEntryJson,
  creditStatementJson,
} from '../credit/rows';
import { actor, HttpError } from '../savings/http';
import { accountJson, contributionJson, snapshotJson } from '../savings/rows';

export function registerCashflowRoutes(app: Hono<ApiEnv>) {
  app.get('/api/cashflow/upcoming', async (c) => {
    const apiToken = c.get('apiToken');
    if (apiToken) {
      const missing = (['overview', 'bills', 'accounts', 'credit'] as const).filter(
        (res) => !hasPermission(apiToken.permissions, res, 'read')
      );
      if (missing.length > 0) {
        throw new HttpError(
          403,
          `This token is missing read permission for: ${missing.join(', ')}.`,
          { missing }
        );
      }
    }

    const { db, userId } = actor(c);
    const url = new URL(c.req.url);
    const keys = [...new Set(url.searchParams.keys())];
    const rawQuery = queryRecordFromEntries((k) => c.req.queries(k) ?? [], keys);
    const asOf =
      typeof rawQuery.asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawQuery.asOf)
        ? rawQuery.asOf
        : londonDate();

    const [
      savedBills,
      accountRows,
      latest,
      snapshotRows,
      contribRows,
      cardRows,
      cardEntryRows,
      cardStatementRows,
      cardSnapshotRows,
    ] = await Promise.all([
      billsBackup(db, userId),
      db.select().from(accounts).where(eq(accounts.userId, userId)),
      latestBalancesForUser(db, userId, asOf),
      db
        .select()
        .from(balanceSnapshots)
        .where(eq(balanceSnapshots.userId, userId)),
      db
        .select()
        .from(contributions)
        .where(and(eq(contributions.userId, userId), lte(contributions.contributedOn, asOf))),
      db.select().from(creditCards).where(eq(creditCards.userId, userId)),
      db.select().from(creditEntries).where(eq(creditEntries.userId, userId)),
      db.select().from(creditStatements).where(eq(creditStatements.userId, userId)),
      db.select().from(creditBalanceSnapshots).where(eq(creditBalanceSnapshots.userId, userId)),
    ]);

    const latestByAccount = new Map(latest.map((r) => [r.accountId, r]));
    const parsedAccounts = accountRows.map((row) => accountSchema.parse(accountJson(row)));
    const parsedContribs = contribRows.map(contributionJson);
    const parsedSnapshots = snapshotRows.map(snapshotJson);
    const accountIds = parsedAccounts.map((a) => a.id);

    const calculated =
      accountIds.length > 0
        ? activityBalances({
            from: asOf,
            to: asOf,
            snapshots: parsedSnapshots,
            entries: parsedContribs,
            accountIds,
          })
        : null;

    const cashflowAccounts: UpcomingCashflowAccountInput[] = parsedAccounts.map((account) => {
      const latestRow = latestByAccount.get(account.id);
      const balancePence =
        calculated?.byAccount[account.id]?.[0]?.balancePence ?? latestRow?.balancePence ?? null;
      const balanceRecordedOn = latestRow?.recordedOn ?? null;
      const balanceStale =
        account.status === 'active' && account.archivedAt == null
          ? isBalanceStale(balanceRecordedOn, asOf)
          : false;
      return {
        account,
        balancePence,
        balanceRecordedOn,
        balanceStale,
      };
    });

    const result = buildUpcomingCashflow(
      {
        bills: {
          bills: savedBills.bills,
          revisions: savedBills.billRevisions,
          overrides: savedBills.billOccurrences,
          allocations: savedBills.billAllocations,
          attention: savedBills.billAttention,
        },
        accounts: cashflowAccounts,
        contributions: parsedContribs,
        cards: cardRows.map(creditCardJson),
        cardEntries: cardEntryRows.map(creditEntryJson),
        cardStatements: cardStatementRows.map(creditStatementJson),
        cardSnapshots: cardSnapshotRows.map(creditBalanceSnapshotJson),
      },
      rawQuery,
      asOf
    );

    if (!result.ok) throw new HttpError(400, result.error, result.issues);
    return c.json(result.data);
  });
}
