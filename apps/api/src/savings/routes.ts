import {
  accounts,
  balanceSnapshots,
  contributions,
  providers,
  rateHistory,
  upsertBalanceSnapshot,
  latestBalancesForUser,
  userSettings,
  type FinanceAuthDb,
} from '@finance/db';
import {
  limitsForTaxYear,
  accountCreateSchema,
  accountSchema,
  accountOverviewFigures,
  accountUpdateSchema,
  activityBalances,
  activityEntrySchema,
  activityIsaSubscriptions,
  addCalendarDays,
  balanceBulkSchema,
  balanceHistoryQuerySchema,
  contributionCreateSchema,
  summariseLifetimeIsa,
  contributionUpdateSchema,
  countsAsSavings,
  isaAllowanceQuerySchema,
  londonDate,
  pennyChallengeEligible,
  pennyChallengeSchema,
  providerCreateSchema,
  providerUpdateSchema,
  rateHistoryCreateSchema,
  rateHistoryUpdateSchema,
  savingsListQuerySchema,
  summariseIsaAllowance,
  taxYearEndDate,
  ukTaxYear,
} from '@finance/shared';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import { HttpError, actor, defined, parseInput, readJson, requireFreshSession, write } from './http';
import { validateActivityAccount } from './activity-routes';
import {
  accountJson,
  accountWrite,
  asDate,
  contributionJson,
  contributionWrite,
  providerJson,
  rateJson,
  rateWrite,
  snapshotJson,
} from './rows';

export function registerSavingsRoutes(app: Hono<ApiEnv>) {
  app.get('/api/providers', async (c) => {
    const { db, userId } = actor(c);
    const rows = await db
      .select()
      .from(providers)
      .where(providerScope(userId, c.req.query('include_archived') === 'true'))
      .orderBy(asc(providers.name));
    return c.json(rows.map(providerJson));
  });

  app.post('/api/providers', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(providerCreateSchema, await readJson(c));
    const [row] = await write(() =>
      db
        .insert(providers)
        .values({ id: crypto.randomUUID(), userId, ...input })
        .returning()
    );
    if (!row) throw new Error('Insert returned no row');
    return c.json(providerJson(row), 201);
  });

  app.get('/api/providers/:id', async (c) => {
    const { db, userId } = actor(c);
    const row = await findProvider(db, userId, c.req.param('id'));
    if (!row) throw new HttpError(404, 'Provider not found');
    return c.json(providerJson(row));
  });

  app.patch('/api/providers/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const patch = parseInput(providerUpdateSchema, await readJson(c));
    const { archivedAt, ...rest } = patch;
    const [row] = await write(() =>
      db
        .update(providers)
        .set({
          ...defined(rest),
          ...(archivedAt !== undefined ? { archivedAt: asDate(archivedAt) } : {}),
        })
        .where(and(eq(providers.id, id), eq(providers.userId, userId)))
        .returning()
    );
    if (!row) throw new HttpError(404, 'Provider not found');
    return c.json(providerJson(row));
  });

  app.delete('/api/providers/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const where = and(eq(providers.id, id), eq(providers.userId, userId));
    if (c.req.query('confirm') !== 'true') {
      const [row] = await db
        .update(providers)
        .set({ archivedAt: new Date() })
        .where(where)
        .returning();
      if (!row) throw new HttpError(404, 'Provider not found');
      await recordAudit(db, {
        userId,
        action: 'delete',
        entity: 'provider',
        entityId: id,
        detail: { mode: 'archive' },
        ip: clientIp(c.req.raw.headers),
      });
      return c.json(providerJson(row));
    }
    requireFreshSession(c, 'permanently deleting a provider');
    const [row] = await write(() =>
      db.transaction(async (tx) => {
        const owned = await tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.userId, userId), eq(accounts.providerId, id)));
        if (owned.length) {
          const linked = await tx
            .select({ id: contributions.id })
            .from(contributions)
            .where(
              and(
                eq(contributions.userId, userId),
                inArray(
                  contributions.accountId,
                  owned.map((account) => account.id)
                ),
                isNotNull(contributions.transferId)
              )
            )
            .limit(1);
          if (linked.length)
            throw new HttpError(
              409,
              'Remove linked transfers before permanently deleting this provider. Archiving preserves the history.'
            );
        }
        return tx.delete(providers).where(where).returning({ id: providers.id });
      })
    );
    if (!row) throw new HttpError(404, 'Provider not found');
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'provider',
      entityId: id,
      detail: { mode: 'purge' },
      ip: clientIp(c.req.raw.headers),
    });
    return c.body(null, 204);
  });

  app.get('/api/accounts/overview', async (c) => {
    const { db, userId } = actor(c);
    const today = londonDate();
    // Matured accounts are excluded from totals; the sheet asks for them to show history.
    const statuses = c.req.query('include') === 'matured' ? (['active', 'matured'] as const) : (['active'] as const);
    const rows = await db
      .select({ account: accounts, provider: providers })
      .from(accounts)
      .innerJoin(providers, eq(accounts.providerId, providers.id))
      .where(
        and(
          eq(accounts.userId, userId),
          eq(providers.userId, userId),
          inArray(accounts.status, [...statuses]),
          isNull(accounts.archivedAt)
        )
      )
      .orderBy(asc(accounts.sortOrder), asc(accounts.name));

    const accountIds = rows.map((row) => row.account.id);
    const latest = await latestBalancesForUser(db, userId, today);
    const snapshots = accountIds.length
      ? await db
          .select()
          .from(balanceSnapshots)
          .where(
            and(
              eq(balanceSnapshots.userId, userId),
              inArray(balanceSnapshots.accountId, accountIds)
            )
          )
      : [];
    const rates = accountIds.length
      ? await db
          .select()
          .from(rateHistory)
          .where(and(eq(rateHistory.userId, userId), inArray(rateHistory.accountId, accountIds)))
      : [];
    const regularIds = rows
      .filter((row) => row.account.type === 'regular_saver')
      .map((row) => row.account.id);
    const month = today.slice(0, 7);
    const monthContributions = regularIds.length
      ? await db
          .select({
            accountId: contributions.accountId,
            contributedOn: contributions.contributedOn,
            kind: contributions.kind,
            amountPence: contributions.amountPence,
            isPlanned: contributions.isPlanned,
          })
          .from(contributions)
          .where(
            and(
              eq(contributions.userId, userId),
              inArray(contributions.accountId, regularIds),
              gte(contributions.contributedOn, `${month}-01`),
              lte(contributions.contributedOn, today)
            )
          )
      : [];

    const movements = accountIds.length
      ? await db
          .select()
          .from(contributions)
          .where(
            and(
              eq(contributions.userId, userId),
              inArray(contributions.accountId, accountIds),
              lte(contributions.contributedOn, today)
            )
          )
      : [];
    const calculated = activityBalances({
      from: today,
      to: today,
      snapshots: latest,
      entries: movements.map(contributionJson),
      accountIds,
    });

    return c.json({
      asOf: today,
      accounts: rows.map((row) => {
        const figures = accountOverviewFigures({
          today,
          type: row.account.type,
          maturesOn: row.account.maturesOn,
          depositDay: row.account.depositDay,
          snapshots: snapshots.filter((item) => item.accountId === row.account.id),
          rates: rates.filter((item) => item.accountId === row.account.id),
          contributionDates: monthContributions
            .filter(
              (item) =>
                item.accountId === row.account.id &&
                !item.isPlanned &&
                item.amountPence > 0 &&
                (item.kind === 'deposit' || item.kind === 'transfer_in')
            )
            .map((item) => item.contributedOn),
        });
        const latestBalancePence = calculated.byAccount[row.account.id]?.[0]?.balancePence ?? null;
        return {
          account: accountJson(row.account),
          provider: providerJson(row.provider),
          ...figures,
          latestBalancePence,
          deltaPence:
            latestBalancePence != null && figures.previousBalancePence != null
              ? latestBalancePence - figures.previousBalancePence
              : null,
        };
      }),
    });
  });

  app.get('/api/accounts', async (c) => {
    const { db, userId } = actor(c);
    const rows = await db
      .select()
      .from(accounts)
      .where(accountScope(userId, c.req.query('include_archived') === 'true'))
      .orderBy(asc(accounts.sortOrder), asc(accounts.name));
    return c.json(rows.map(accountJson));
  });

  app.post('/api/accounts', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(accountCreateSchema, await readJson(c));
    await requireProvider(db, userId, input.providerId);
    const [row] = await write(() =>
      db
        .insert(accounts)
        .values({
          id: crypto.randomUUID(),
          userId,
          ...input,
          archivedAt: asDate(input.archivedAt),
        })
        .returning()
    );
    if (!row) throw new Error('Insert returned no row');
    return c.json(accountJson(row), 201);
  });

  app.get('/api/accounts/:id', async (c) => {
    const { db, userId } = actor(c);
    const row = await findAccount(db, userId, c.req.param('id'));
    if (!row) throw new HttpError(404, 'Account not found');
    return c.json(accountJson(row));
  });

  app.patch('/api/accounts/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const existing = await findAccount(db, userId, id);
    if (!existing) throw new HttpError(404, 'Account not found');
    const patch = parseInput(accountUpdateSchema, await readJson(c));
    const merged = parseInput(accountCreateSchema, {
      ...accountWrite(existing),
      ...defined(patch),
    });
    if (existing.pennyChallenge != null) {
      const challenge = pennyChallengeSchema.parse(existing.pennyChallenge);
      if (challenge.enabled && (!pennyChallengeEligible(merged) || merged.openedOn > challenge.startOn))
        throw new HttpError(409, 'Pause the daily challenge before changing its account eligibility or opening date.');
    }
    if (patch.providerId !== undefined) await requireProvider(db, userId, merged.providerId);
    const [row] = await write(() =>
      db
        .update(accounts)
        .set({ ...merged, archivedAt: asDate(merged.archivedAt) })
        .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
        .returning()
    );
    if (!row) throw new HttpError(404, 'Account not found');
    return c.json(accountJson(row));
  });

  app.delete('/api/accounts/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const where = and(eq(accounts.id, id), eq(accounts.userId, userId));
    if (c.req.query('confirm') !== 'true') {
      const [row] = await db
        .update(accounts)
        .set({ archivedAt: new Date() })
        .where(where)
        .returning();
      if (!row) throw new HttpError(404, 'Account not found');
      await recordAudit(db, {
        userId,
        action: 'delete',
        entity: 'account',
        entityId: id,
        detail: { mode: 'archive' },
        ip: clientIp(c.req.raw.headers),
      });
      return c.json(accountJson(row));
    }
    requireFreshSession(c, 'permanently deleting an account');
    const [row] = await write(() =>
      db.transaction(async (tx) => {
        const linked = await tx
          .select({ id: contributions.id })
          .from(contributions)
          .where(
            and(
              eq(contributions.userId, userId),
              eq(contributions.accountId, id),
              isNotNull(contributions.transferId)
            )
          )
          .limit(1);
        if (linked.length)
          throw new HttpError(
            409,
            'Remove linked transfers before permanently deleting this account. Archiving preserves the history.'
          );
        return tx.delete(accounts).where(where).returning({ id: accounts.id });
      })
    );
    if (!row) throw new HttpError(404, 'Account not found');
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'account',
      entityId: id,
      detail: { mode: 'purge' },
      ip: clientIp(c.req.raw.headers),
    });
    return c.body(null, 204);
  });

  app.post('/api/balances/bulk', async (c) => {
    const { db, userId } = actor(c);
    const items = parseInput(balanceBulkSchema, await readJson(c));
    const accountIds = [...new Set(items.map((item) => item.account_id))];
    const saved = await db.transaction(async (tx) => {
      const owned = await tx
        .select({ id: accounts.id, openedOn: accounts.openedOn, archivedAt: accounts.archivedAt })
        .from(accounts)
        .where(and(eq(accounts.userId, userId), inArray(accounts.id, accountIds)))
        .orderBy(asc(accounts.id)).for('update');
      if (owned.length !== accountIds.length) throw new HttpError(404, 'Account not found');
      const rows: (typeof balanceSnapshots.$inferSelect)[] = [];
      for (const item of items) {
        const account = owned.find((row) => row.id === item.account_id)!;
        if (account.archivedAt)
          throw new HttpError(400, 'Restore this account before changing its activity.');
        if (
          item.recorded_on > londonDate() ||
          item.recorded_on < addCalendarDays(account.openedOn, -1)
        )
          throw new HttpError(
            400,
            'Choose a statement date from the day before opening through today.'
          );
        if (
          !Number.isSafeInteger(item.balance_pence) ||
          Math.abs(item.balance_pence) > 2_147_483_647
        )
          throw new HttpError(400, 'Balance is outside the supported range.');
        const [row] = await upsertBalanceSnapshot(
          tx,
          {
            id: crypto.randomUUID(),
            userId,
            accountId: item.account_id,
            balancePence: item.balance_pence,
            recordedOn: item.recorded_on,
            note: null,
          },
          { keepNote: true }
        ).returning();
        if (!row) throw new Error('Insert returned no row');
        rows.push(row);
      }
      await recordAudit(tx as unknown as FinanceAuthDb, {
        userId,
        action: 'bulk_update',
        detail: {
          count: items.length,
          recordedOn: [...new Set(items.map((item) => item.recorded_on))],
        },
        ip: clientIp(c.req.raw.headers),
      });
      return rows;
    });
    return c.json(saved.map(snapshotJson));
  });

  app.get('/api/balances/history', async (c) => {
    const { db, userId } = actor(c);
    const accountId = c.req.query('account_id');
    const query = parseInput(balanceHistoryQuerySchema, {
      ...(accountId ? { account_id: accountId } : {}),
      from: c.req.query('from'),
      to: c.req.query('to'),
    });
    const owned = await db
      .select({ id: accounts.id, archivedAt: accounts.archivedAt, type: accounts.type })
      .from(accounts)
      .where(eq(accounts.userId, userId));
    if (query.account_id && !owned.some((row) => row.id === query.account_id)) {
      throw new HttpError(404, 'Account not found');
    }
    // Net savings history: pensions and liabilities are reported by /api/net-worth/history.
    const totalAccountIds = owned
      .filter((row) => row.archivedAt == null && countsAsSavings(row.type))
      .map((row) => row.id);
    const ids = [...new Set([...totalAccountIds, ...(query.account_id ? [query.account_id] : [])])];
    const snapshots = ids.length
      ? await db
          .select({
            accountId: balanceSnapshots.accountId,
            recordedOn: balanceSnapshots.recordedOn,
            balancePence: balanceSnapshots.balancePence,
          })
          .from(balanceSnapshots)
          .where(
            and(
              eq(balanceSnapshots.userId, userId),
              inArray(balanceSnapshots.accountId, ids),
              lte(balanceSnapshots.recordedOn, query.to)
            )
          )
      : [];
    const entries = ids.length
      ? await db
          .select()
          .from(contributions)
          .where(
            and(
              eq(contributions.userId, userId),
              inArray(contributions.accountId, ids),
              lte(contributions.contributedOn, query.to)
            )
          )
      : [];
    const calculated = activityBalances({
      from: query.from,
      to: query.to,
      snapshots,
      entries: entries.map(contributionJson),
      accountIds: ids,
    });
    const overall = activityBalances({
      from: query.from,
      to: query.to,
      snapshots,
      entries: entries.map(contributionJson),
      accountIds: totalAccountIds,
    });
    const series = {
      account: query.account_id ? (calculated.byAccount[query.account_id] ?? []) : null,
      total: overall.total,
    };
    const byType: Record<string, typeof series.total> = {};
    const active = owned.filter((row) => row.archivedAt == null && countsAsSavings(row.type));
    for (const type of [...new Set(active.map((row) => row.type))]) {
      const typeIds = active.filter((row) => row.type === type).map((row) => row.id);
      byType[type] = activityBalances({
        from: query.from,
        to: query.to,
        snapshots,
        entries: entries.map(contributionJson),
        accountIds: typeIds,
      }).total;
    }
    return c.json({
      from: query.from,
      to: query.to,
      accountId: query.account_id ?? null,
      ...series,
      byType,
    });
  });

  app.get('/api/rates', async (c) => {
    const { db, userId } = actor(c);
    const query = listQuery(c);
    const rows = await db
      .select()
      .from(rateHistory)
      .where(
        and(
          eq(rateHistory.userId, userId),
          query.account_id ? eq(rateHistory.accountId, query.account_id) : undefined
        )
      )
      .orderBy(desc(rateHistory.effectiveFrom));
    return c.json(rows.map(rateJson));
  });

  app.post('/api/rates', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(rateHistoryCreateSchema, await readJson(c));
    if (!(await findAccount(db, userId, input.accountId)))
      throw new HttpError(404, 'Account not found');
    const [row] = await write(() =>
      db
        .insert(rateHistory)
        .values({ id: crypto.randomUUID(), userId, ...input })
        .returning()
    );
    if (!row) throw new Error('Insert returned no row');
    return c.json(rateJson(row), 201);
  });

  app.get('/api/rates/:id', async (c) => {
    const { db, userId } = actor(c);
    const row = await findRate(db, userId, c.req.param('id'));
    if (!row) throw new HttpError(404, 'Rate not found');
    return c.json(rateJson(row));
  });

  app.patch('/api/rates/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const existing = await findRate(db, userId, id);
    if (!existing) throw new HttpError(404, 'Rate not found');
    const patch = parseInput(rateHistoryUpdateSchema, await readJson(c));
    const merged = parseInput(rateHistoryCreateSchema, {
      ...rateWrite(existing),
      ...defined(patch),
    });
    if (!(await findAccount(db, userId, merged.accountId)))
      throw new HttpError(404, 'Account not found');
    const [row] = await write(() =>
      db
        .update(rateHistory)
        .set(merged)
        .where(and(eq(rateHistory.id, id), eq(rateHistory.userId, userId)))
        .returning()
    );
    if (!row) throw new HttpError(404, 'Rate not found');
    return c.json(rateJson(row));
  });

  app.delete('/api/rates/:id', async (c) => {
    const { db, userId } = actor(c);
    const [row] = await db
      .delete(rateHistory)
      .where(and(eq(rateHistory.id, c.req.param('id')), eq(rateHistory.userId, userId)))
      .returning({ id: rateHistory.id });
    if (!row) throw new HttpError(404, 'Rate not found');
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'rate',
      entityId: row.id,
      detail: { mode: 'purge' },
      ip: clientIp(c.req.raw.headers),
    });
    return c.body(null, 204);
  });

  app.get('/api/contributions', async (c) => {
    const { db, userId } = actor(c);
    const query = listQuery(c);
    const rows = await db
      .select()
      .from(contributions)
      .where(
        and(
          eq(contributions.userId, userId),
          query.account_id ? eq(contributions.accountId, query.account_id) : undefined,
          query.tax_year ? eq(contributions.taxYear, query.tax_year) : undefined
        )
      )
      .orderBy(desc(contributions.contributedOn));
    return c.json(rows.map(contributionJson));
  });

  app.post('/api/contributions', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(activityEntrySchema, await readJson(c));
    if (input.kind === 'card_payment') throw new HttpError(400, 'Record linked repayments in Credit cards.');
    if (input.transferId || input.kind.startsWith('transfer_'))
      throw new HttpError(400, 'Use the linked transfer form.');
    await validateActivityAccount(db, userId, input);
    const [row] = await write(() =>
      db
        .insert(contributions)
        .values({
          id: crypto.randomUUID(),
          userId,
          ...input,
          isIsaSubscription: input.isaTreatment === 'subscription',
        })
        .returning()
    );
    if (!row) throw new Error('Insert returned no row');
    return c.json(contributionJson(row), 201);
  });

  app.get('/api/contributions/:id', async (c) => {
    const { db, userId } = actor(c);
    const row = await findContribution(db, userId, c.req.param('id'));
    if (!row) throw new HttpError(404, 'Contribution not found');
    return c.json(contributionJson(row));
  });

  app.patch('/api/contributions/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const existing = await findContribution(db, userId, id);
    if (!existing) throw new HttpError(404, 'Contribution not found');
    if (existing.transferId)
      throw new HttpError(400, 'Edit both sides using the linked transfer form.');
    const patch = parseInput(contributionUpdateSchema, await readJson(c));
    const draft = { ...contributionWrite(existing), ...defined(patch) };
    if (patch.contributedOn !== undefined && patch.taxYear === undefined) {
      draft.taxYear = ukTaxYear(patch.contributedOn);
    }
    const merged = parseInput(activityEntrySchema, draft);
    if (existing.kind === 'card_payment' || merged.kind === 'card_payment') throw new HttpError(400, 'Edit linked repayments in Credit cards.');
    if (merged.transferId || merged.kind.startsWith('transfer_'))
      throw new HttpError(400, 'Use the linked transfer form.');
    await validateActivityAccount(db, userId, merged, id);
    const [row] = await write(() =>
      db
        .update(contributions)
        .set({ ...merged, isIsaSubscription: merged.isaTreatment === 'subscription' })
        .where(and(eq(contributions.id, id), eq(contributions.userId, userId)))
        .returning()
    );
    if (!row) throw new HttpError(404, 'Contribution not found');
    return c.json(contributionJson(row));
  });

  app.delete('/api/contributions/:id', async (c) => {
    const { db, userId } = actor(c);
    const existing = await findContribution(db, userId, c.req.param('id'));
    if (existing?.kind === 'card_payment') throw new HttpError(400, 'Remove linked repayments in Credit cards.');
    if (existing?.transferId)
      throw new HttpError(400, 'Remove both sides using the linked transfer form.');
    const [row] = await db
      .delete(contributions)
      .where(and(eq(contributions.id, c.req.param('id')), eq(contributions.userId, userId)))
      .returning({ id: contributions.id });
    if (!row) throw new HttpError(404, 'Contribution not found');
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'contribution',
      entityId: row.id,
      detail: { mode: 'purge' },
      ip: clientIp(c.req.raw.headers),
    });
    return c.body(null, 204);
  });

  app.get('/api/isa/allowance', async (c) => {
    const { db, userId } = actor(c);
    const taxYearParam = c.req.query('tax_year');
    const query = parseInput(
      isaAllowanceQuerySchema,
      taxYearParam === undefined ? {} : { tax_year: taxYearParam }
    );
    const taxYear = query.tax_year ?? ukTaxYear(londonDate());
    if (taxYear < '2017/18') throw new HttpError(400, 'ISA limits are available from 2017/18.');
    const [owned, entries, settings] = await Promise.all([
      db.select().from(accounts).where(eq(accounts.userId, userId)),
      db
        .select()
        .from(contributions)
        .where(eq(contributions.userId, userId)),
      db.select().from(userSettings).where(eq(userSettings.userId, userId)),
    ]);
    const today = londonDate();
    const subscriptions = activityIsaSubscriptions(
      owned,
      entries.map(contributionJson),
      taxYear,
      // Viewing a future year supports imported/seeded posted history. For the
      // current year preserve the existing paid-through-today boundary. Plans
      // remain excluded by activityIsaSubscriptions in every year.
      taxYear > ukTaxYear(today) ? taxYearEndDate(taxYear) : today
    );
    const limits = limitsForTaxYear(taxYear, settings[0]?.dateOfBirth ?? null);
    return c.json({
      taxYear,
      assumed: limits.assumed,
      cashLimitAssumesUnder65: limits.cashLimitAssumesUnder65,
      ...summariseIsaAllowance(subscriptions, limits),
      lifetimeBonusPendingPence: summariseLifetimeIsa({ accounts: owned.map((a) => accountSchema.parse(accountJson(a))), entries: entries.map(contributionJson),
        asOf: today, dateOfBirth: settings[0]?.dateOfBirth ?? null }).totalBonusPendingPence,
    });
  });
}

function listQuery(c: { req: { query: (name: string) => string | undefined } }) {
  const accountId = c.req.query('account_id');
  const taxYear = c.req.query('tax_year');
  return parseInput(savingsListQuerySchema, {
    ...(accountId ? { account_id: accountId } : {}),
    ...(taxYear ? { tax_year: taxYear } : {}),
  });
}

function providerScope(userId: string, includeArchived: boolean) {
  return includeArchived
    ? eq(providers.userId, userId)
    : and(eq(providers.userId, userId), isNull(providers.archivedAt));
}

function accountScope(userId: string, includeArchived: boolean) {
  return includeArchived
    ? eq(accounts.userId, userId)
    : and(eq(accounts.userId, userId), isNull(accounts.archivedAt));
}

async function findProvider(db: FinanceAuthDb, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(providers)
    .where(and(eq(providers.id, id), eq(providers.userId, userId)))
    .limit(1);
  return row ?? null;
}

async function requireProvider(db: FinanceAuthDb, userId: string, id: string) {
  const row = await findProvider(db, userId, id);
  if (!row) throw new HttpError(404, 'Provider not found');
  if (row.archivedAt) throw new HttpError(400, 'Provider is archived');
  return row;
}

async function findAccount(db: FinanceAuthDb, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
    .limit(1);
  return row ?? null;
}

async function findRate(db: FinanceAuthDb, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(rateHistory)
    .where(and(eq(rateHistory.id, id), eq(rateHistory.userId, userId)))
    .limit(1);
  return row ?? null;
}

async function findContribution(db: FinanceAuthDb, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(contributions)
    .where(and(eq(contributions.id, id), eq(contributions.userId, userId)))
    .limit(1);
  return row ?? null;
}
