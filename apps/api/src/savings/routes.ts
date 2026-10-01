import {
  accounts,
  balanceSnapshots,
  contributions,
  providers,
  rateHistory,
  upsertBalanceSnapshot,
  type FinanceAuthDb,
} from '@finance/db';
import {
  ISA_ALLOWANCE_PENCE,
  accountCreateSchema,
  accountOverviewFigures,
  accountUpdateSchema,
  balanceBulkSchema,
  balanceHistoryQuerySchema,
  carryForwardBalances,
  contributionCreateSchema,
  contributionUpdateSchema,
  daysInCalendarMonth,
  isaAllowanceQuerySchema,
  londonDate,
  providerCreateSchema,
  providerUpdateSchema,
  rateHistoryCreateSchema,
  rateHistoryUpdateSchema,
  savingsListQuerySchema,
  summariseIsaAllowance,
  ukTaxYear,
} from '@finance/shared';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import { HttpError, actor, defined, parseInput, readJson, write } from './http';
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
        .returning(),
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
        .returning(),
    );
    if (!row) throw new HttpError(404, 'Provider not found');
    return c.json(providerJson(row));
  });

  app.delete('/api/providers/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const where = and(eq(providers.id, id), eq(providers.userId, userId));
    if (c.req.query('confirm') !== 'true') {
      const [row] = await db.update(providers).set({ archivedAt: new Date() }).where(where).returning();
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
    const [row] = await write(() => db.delete(providers).where(where).returning({ id: providers.id }));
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
    const rows = await db
      .select({ account: accounts, provider: providers })
      .from(accounts)
      .innerJoin(providers, eq(accounts.providerId, providers.id))
      .where(
        and(
          eq(accounts.userId, userId),
          eq(providers.userId, userId),
          eq(accounts.status, 'active'),
          isNull(accounts.archivedAt),
        ),
      )
      .orderBy(asc(accounts.sortOrder), asc(accounts.name));

    const accountIds = rows.map((row) => row.account.id);
    const snapshots = accountIds.length
      ? await db
          .select()
          .from(balanceSnapshots)
          .where(and(eq(balanceSnapshots.userId, userId), inArray(balanceSnapshots.accountId, accountIds)))
      : [];
    const rates = accountIds.length
      ? await db
          .select()
          .from(rateHistory)
          .where(and(eq(rateHistory.userId, userId), inArray(rateHistory.accountId, accountIds)))
      : [];
    const regularIds = rows.filter((row) => row.account.type === 'regular_saver').map((row) => row.account.id);
    const month = today.slice(0, 7);
    const monthEnd = `${month}-${String(daysInCalendarMonth(today)).padStart(2, '0')}`;
    const monthContributions = regularIds.length
      ? await db
          .select({
            accountId: contributions.accountId,
            contributedOn: contributions.contributedOn,
          })
          .from(contributions)
          .where(
            and(
              eq(contributions.userId, userId),
              inArray(contributions.accountId, regularIds),
              gte(contributions.contributedOn, `${month}-01`),
              lte(contributions.contributedOn, monthEnd),
            ),
          )
      : [];

    return c.json({
      asOf: today,
      accounts: rows.map((row) => ({
        account: accountJson(row.account),
        provider: providerJson(row.provider),
        ...accountOverviewFigures({
          today,
          type: row.account.type,
          maturesOn: row.account.maturesOn,
          depositDay: row.account.depositDay,
          snapshots: snapshots
            .filter((item) => item.accountId === row.account.id)
            .map((item) => ({ recordedOn: item.recordedOn, balancePence: item.balancePence })),
          rates: rates
            .filter((item) => item.accountId === row.account.id)
            .map((item) => ({
              aerBps: item.aerBps,
              effectiveFrom: item.effectiveFrom,
              isBonus: item.isBonus,
              bonusEndsOn: item.bonusEndsOn,
            })),
          contributionDates: monthContributions
            .filter((item) => item.accountId === row.account.id)
            .map((item) => item.contributedOn),
        }),
      })),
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
        .returning(),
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
    const merged = parseInput(accountCreateSchema, { ...accountWrite(existing), ...defined(patch) });
    if (patch.providerId !== undefined) await requireProvider(db, userId, merged.providerId);
    const [row] = await write(() =>
      db
        .update(accounts)
        .set({ ...merged, archivedAt: asDate(merged.archivedAt) })
        .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
        .returning(),
    );
    if (!row) throw new HttpError(404, 'Account not found');
    return c.json(accountJson(row));
  });

  app.delete('/api/accounts/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const where = and(eq(accounts.id, id), eq(accounts.userId, userId));
    if (c.req.query('confirm') !== 'true') {
      const [row] = await db.update(accounts).set({ archivedAt: new Date() }).where(where).returning();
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
    const [row] = await write(() => db.delete(accounts).where(where).returning({ id: accounts.id }));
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
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.userId, userId), inArray(accounts.id, accountIds)));
      if (owned.length !== accountIds.length) throw new HttpError(404, 'Account not found');
      const rows: (typeof balanceSnapshots.$inferSelect)[] = [];
      for (const item of items) {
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
          { keepNote: true },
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
    const totalAccountIds = owned.filter((row) => row.archivedAt == null).map((row) => row.id);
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
              lte(balanceSnapshots.recordedOn, query.to),
            ),
          )
      : [];
    const series = carryForwardBalances({
      from: query.from,
      to: query.to,
      snapshots,
      totalAccountIds,
      ...(query.account_id ? { accountId: query.account_id } : {}),
    });
    const byType: Record<string, typeof series.total> = {};
    const active = owned.filter((row) => row.archivedAt == null);
    for (const type of [...new Set(active.map((row) => row.type))]) {
      const typeIds = active.filter((row) => row.type === type).map((row) => row.id);
      byType[type] = carryForwardBalances({
        from: query.from,
        to: query.to,
        snapshots,
        totalAccountIds: typeIds,
      }).total;
    }
    return c.json({ from: query.from, to: query.to, accountId: query.account_id ?? null, ...series, byType });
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
          query.account_id ? eq(rateHistory.accountId, query.account_id) : undefined,
        ),
      )
      .orderBy(desc(rateHistory.effectiveFrom));
    return c.json(rows.map(rateJson));
  });

  app.post('/api/rates', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(rateHistoryCreateSchema, await readJson(c));
    if (!(await findAccount(db, userId, input.accountId))) throw new HttpError(404, 'Account not found');
    const [row] = await write(() =>
      db
        .insert(rateHistory)
        .values({ id: crypto.randomUUID(), userId, ...input })
        .returning(),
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
    const merged = parseInput(rateHistoryCreateSchema, { ...rateWrite(existing), ...defined(patch) });
    if (!(await findAccount(db, userId, merged.accountId))) throw new HttpError(404, 'Account not found');
    const [row] = await write(() =>
      db
        .update(rateHistory)
        .set(merged)
        .where(and(eq(rateHistory.id, id), eq(rateHistory.userId, userId)))
        .returning(),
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
          query.tax_year ? eq(contributions.taxYear, query.tax_year) : undefined,
        ),
      )
      .orderBy(desc(contributions.contributedOn));
    return c.json(rows.map(contributionJson));
  });

  app.post('/api/contributions', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(contributionCreateSchema, await readJson(c));
    if (!(await findAccount(db, userId, input.accountId))) throw new HttpError(404, 'Account not found');
    const [row] = await write(() =>
      db
        .insert(contributions)
        .values({ id: crypto.randomUUID(), userId, ...input })
        .returning(),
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
    const patch = parseInput(contributionUpdateSchema, await readJson(c));
    const draft = { ...contributionWrite(existing), ...defined(patch) };
    if (patch.contributedOn !== undefined && patch.taxYear === undefined) {
      draft.taxYear = ukTaxYear(patch.contributedOn);
    }
    const merged = parseInput(contributionCreateSchema, draft);
    if (!(await findAccount(db, userId, merged.accountId))) throw new HttpError(404, 'Account not found');
    const [row] = await write(() =>
      db
        .update(contributions)
        .set(merged)
        .where(and(eq(contributions.id, id), eq(contributions.userId, userId)))
        .returning(),
    );
    if (!row) throw new HttpError(404, 'Contribution not found');
    return c.json(contributionJson(row));
  });

  app.delete('/api/contributions/:id', async (c) => {
    const { db, userId } = actor(c);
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
      taxYearParam === undefined ? {} : { tax_year: taxYearParam },
    );
    const taxYear = query.tax_year ?? ukTaxYear(londonDate());
    const rows = await db
      .select({ isaType: accounts.isaType, amountPence: contributions.amountPence })
      .from(contributions)
      .innerJoin(accounts, eq(contributions.accountId, accounts.id))
      .where(
        and(
          eq(contributions.userId, userId),
          eq(accounts.userId, userId),
          eq(contributions.taxYear, taxYear),
          eq(contributions.isIsaSubscription, true),
          eq(accounts.isIsa, true),
          isNotNull(accounts.isaType),
        ),
      );
    const subscriptions = rows.flatMap((row) =>
      row.isaType ? [{ isaType: row.isaType, amountPence: row.amountPence }] : [],
    );
    return c.json({
      taxYear,
      ...summariseIsaAllowance(subscriptions, {
        overallPence: ISA_ALLOWANCE_PENCE.overall,
        lifetimePence: ISA_ALLOWANCE_PENCE.lifetime,
      }),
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
  return includeArchived ? eq(providers.userId, userId) : and(eq(providers.userId, userId), isNull(providers.archivedAt));
}

function accountScope(userId: string, includeArchived: boolean) {
  return includeArchived ? eq(accounts.userId, userId) : and(eq(accounts.userId, userId), isNull(accounts.archivedAt));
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
