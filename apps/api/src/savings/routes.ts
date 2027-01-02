import {
  accounts,
  balanceSnapshots,
  contributions,
  creditCards,
  providers,
  rateHistory,
  upsertBalanceSnapshot,
  latestBalancesForUser,
  userSettings,
  type FinanceAuthDb,
} from '@finance/db';
import {
  limitsForTaxYear,
  accountBalanceSnapshotInputSchema,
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
  booleanParam,
  buildListEnvelope,
  calendarDateSchema,
  compareNullableNumber,
  compareNullableString,
  connectionStatusSchema,
  contributionCreateSchema,
  summariseLifetimeIsa,
  contributionUpdateSchema,
  countsAsSavings,
  hasAnyParam,
  isBalanceStale,
  isConnectionStale,
  isaAllowanceQuerySchema,
  listLimitSchema,
  listOffsetSchema,
  londonDate,
  parseMultiValue,
  pennyChallengeEligible,
  pennyChallengeSchema,
  projectFields,
  providerCreateSchema,
  providerUpdateSchema,
  rateHistoryCreateSchema,
  rateHistoryUpdateSchema,
  savingsListQuerySchema,
  sortDirSchema,
  summariseIsaAllowance,
  syncSourceSchema,
  taxYearEndDate,
  ukTaxYear,
  validateEnumFilter,
  validateFieldsParam,
  viewModeSchema,
} from '@finance/shared';
import { z } from 'zod';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import { HttpError, actor, defined, parseBulkItems, parseInput, readJson, requireFreshSession, write } from './http';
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

    const hasOverviewFilters = hasAnyParam((k) => c.req.queries(k) ?? [], [
      'type',
      'providerId',
      'q',
      'staleOnly',
      'view',
      'fields',
      'sortBy',
      'sortDir',
    ]);
    const overviewAccounts = rows.map((row) => {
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
        connectionStale: isConnectionStale(row.account.connectionStatus),
        deltaPence:
          latestBalancePence != null && figures.previousBalancePence != null
            ? latestBalancePence - figures.previousBalancePence
            : null,
      };
    });

    if (!hasOverviewFilters) {
      return c.json({
        asOf: today,
        accounts: overviewAccounts,
      });
    }

    const types = new Set(parseMultiValue(c.req.queries('type')));
    const providerIds = new Set(parseMultiValue(c.req.queries('providerId')));
    const search = c.req.query('q')?.trim().toLowerCase() ?? '';
    const staleOnly =
      c.req.query('staleOnly') !== undefined
        ? parseInput(booleanParam, c.req.query('staleOnly'))
        : false;
    const view = parseInput(viewModeSchema.default('full'), c.req.query('view'));
    const sortBy = parseInput(
      z.enum(['sortOrder', 'name', 'balancePence', 'staleness']).default('sortOrder'),
      c.req.query('sortBy')
    );
    const sortDir = parseInput(sortDirSchema.default('asc'), c.req.query('sortDir'));
    const OVERVIEW_COMPACT_FIELDS = [
      'id',
      'name',
      'providerName',
      'type',
      'latestBalancePence',
      'stale',
    ] as const;
    const fieldsRes = validateFieldsParam(
      c.req.queries('fields'),
      view === 'compact'
        ? OVERVIEW_COMPACT_FIELDS
        : [...OVERVIEW_COMPACT_FIELDS, 'status', 'latestRecordedOn', 'deltaPence']
    );
    if (!fieldsRes.ok) {
      throw new HttpError(400, 'Invalid input', { formErrors: [fieldsRes.error], fieldErrors: {} });
    }

    const filtered = overviewAccounts
      .map((item) => ({
        ...item,
        stale: isBalanceStale(item.latestRecordedOn, today),
      }))
      .filter((item) => {
      if (types.size > 0 && !types.has(item.account.type)) return false;
      if (providerIds.size > 0 && !providerIds.has(item.account.providerId)) return false;
      if (search && !item.account.name.toLowerCase().includes(search)) return false;
      if (staleOnly && !item.stale) return false;
      return true;
    });
    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'sortOrder':
          cmp = compareNullableNumber(a.account.sortOrder, b.account.sortOrder, sortDir);
          break;
        case 'name':
          cmp = compareNullableString(a.account.name, b.account.name, sortDir, true);
          break;
        case 'balancePence':
          cmp = compareNullableNumber(a.latestBalancePence, b.latestBalancePence, sortDir);
          break;
        case 'staleness':
          cmp = compareNullableNumber(a.stale ? 1 : 0, b.stale ? 1 : 0, sortDir);
          break;
      }
      return cmp || a.account.id.localeCompare(b.account.id);
    });
    const outAccounts =
      view === 'compact' || fieldsRes.fields.length > 0
        ? filtered.map((item) => {
            const compact = {
              id: item.account.id,
              name: item.account.name,
              providerName: item.provider.name,
              type: item.account.type,
              latestBalancePence: item.latestBalancePence,
              stale: item.stale,
              ...(view === 'compact'
                ? {}
                : {
                    status: item.account.status,
                    latestRecordedOn: item.latestRecordedOn,
                    deltaPence: item.deltaPence,
                  }),
            };
            return projectFields(compact as Record<string, unknown>, fieldsRes.fields);
          })
        : filtered;

    const totalBalancePence = filtered.reduce((s, x) => s + (x.latestBalancePence ?? 0), 0);
    return c.json({
      asOf: today,
      accounts: outAccounts,
      filteredTotals: {
        count: filtered.length,
        balancePence: totalBalancePence,
        staleCount: filtered.filter((x) => x.stale).length,
      },
    });
  });

  const ACCOUNT_COMPACT_FIELDS = [
    'id',
    'name',
    'providerName',
    'type',
    'status',
    'latestBalancePence',
    'balanceRecordedOn',
    'depositDay',
    'monthlyLimitPence',
    'maturesOn',
    'archived',
  ] as const;

  app.get('/api/accounts', async (c) => {
    const { db, userId } = actor(c);
    const hasNew = hasAnyParam((k) => c.req.queries(k) ?? [], [
      'type',
      'status',
      'providerId',
      'isIsa',
      'q',
      'includeBalance',
      'view',
      'fields',
      'sortBy',
      'sortDir',
      'limit',
      'offset',
      'envelope',
    ]);
    const rows = await db
      .select()
      .from(accounts)
      .where(accountScope(userId, c.req.query('include_archived') === 'true'))
      .orderBy(asc(accounts.sortOrder), asc(accounts.name));
    if (!hasNew) {
      return c.json(rows.map(accountJson));
    }

    const types = new Set(parseMultiValue(c.req.queries('type')));
    const statuses = new Set(parseMultiValue(c.req.queries('status')));
    const providerIds = new Set(parseMultiValue(c.req.queries('providerId')));
    const isIsa =
      c.req.query('isIsa') !== undefined
        ? parseInput(booleanParam, c.req.query('isIsa'))
        : undefined;
    const search = c.req.query('q')?.trim().toLowerCase() ?? '';
    const includeBalance =
      c.req.query('includeBalance') !== undefined
        ? parseInput(booleanParam, c.req.query('includeBalance'))
        : false;
    const view = parseInput(viewModeSchema.default('full'), c.req.query('view'));
    const sortBy = parseInput(
      z.enum(['sortOrder', 'name', 'type', 'balancePence', 'maturesOn', 'openedOn']).default('sortOrder'),
      c.req.query('sortBy')
    );
    const sortDir = parseInput(sortDirSchema.default('asc'), c.req.query('sortDir'));
    const useEnvelope = hasAnyParam((k) => c.req.queries(k) ?? [], [
      'limit',
      'offset',
      'sortBy',
      'sortDir',
      'view',
      'fields',
      'envelope',
    ]);
    const limit = parseInput(listLimitSchema.default(100), c.req.query('limit'));
    const offset = parseInput(listOffsetSchema.default(0), c.req.query('offset'));
    const fieldsRes = validateFieldsParam(
      c.req.queries('fields'),
      view === 'compact'
        ? ACCOUNT_COMPACT_FIELDS
        : [
            ...ACCOUNT_COMPACT_FIELDS,
            'providerId',
            'isIsa',
            'isaType',
            'openedOn',
            'endsOn',
            'monthlyPaymentPence',
            'sortOrder',
            'archivedAt',
          ]
    );
    if (!fieldsRes.ok) throw new HttpError(400, 'Invalid input', { formErrors: [fieldsRes.error], fieldErrors: {} });

    const today = londonDate();
    const needBalances = includeBalance || view === 'compact' || sortBy === 'balancePence';
    const [latest, providerRows] = await Promise.all([
      needBalances ? latestBalancesForUser(db, userId, today) : Promise.resolve([]),
      view === 'compact'
        ? db.select({ id: providers.id, name: providers.name }).from(providers).where(eq(providers.userId, userId))
        : Promise.resolve([]),
    ]);
    const latestByAccount = new Map(latest.map((r) => [r.accountId, r]));
    const providerNameById = new Map(providerRows.map((p) => [p.id, p.name]));

    const mapped = rows
      .filter((row) => {
        if (types.size > 0 && !types.has(row.type)) return false;
        if (statuses.size > 0 && !statuses.has(row.status)) return false;
        if (providerIds.size > 0 && !providerIds.has(row.providerId)) return false;
        if (isIsa !== undefined && row.isIsa !== isIsa) return false;
        if (search && !row.name.toLowerCase().includes(search)) return false;
        return true;
      })
      .map((row) => {
        const json = accountJson(row);
        const bal = latestByAccount.get(row.id);
        const latestBalancePence = bal?.balancePence ?? null;
        const balanceRecordedOn = bal?.recordedOn ?? null;
        if (view === 'compact') {
          return {
            _sortOrder: row.sortOrder,
            _openedOn: row.openedOn,
            row: {
              id: row.id,
              name: row.name,
              providerName: providerNameById.get(row.providerId) ?? null,
              type: row.type,
              status: row.status,
              latestBalancePence,
              balanceRecordedOn,
              depositDay: row.depositDay,
              monthlyLimitPence: row.monthlyLimitPence,
              maturesOn: row.maturesOn,
              archived: row.archivedAt != null,
            } as Record<string, unknown>,
            balancePence: latestBalancePence,
            maturesOn: row.maturesOn,
            name: row.name,
            type: row.type,
            id: row.id,
          };
        }
        return {
          _sortOrder: row.sortOrder,
          _openedOn: row.openedOn,
          row: {
            ...json,
            ...(needBalances ? { latestBalancePence, balanceRecordedOn } : {}),
          } as Record<string, unknown>,
          balancePence: latestBalancePence,
          maturesOn: row.maturesOn,
          name: row.name,
          type: row.type,
          id: row.id,
        };
      });

    mapped.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'sortOrder':
          cmp = compareNullableNumber(a._sortOrder, b._sortOrder, sortDir);
          break;
        case 'name':
          cmp = compareNullableString(a.name, b.name, sortDir, true);
          break;
        case 'type':
          cmp = compareNullableString(a.type, b.type, sortDir);
          break;
        case 'balancePence':
          cmp = compareNullableNumber(a.balancePence, b.balancePence, sortDir);
          break;
        case 'maturesOn':
          cmp = compareNullableString(a.maturesOn, b.maturesOn, sortDir);
          break;
        case 'openedOn':
          cmp = compareNullableString(a._openedOn, b._openedOn, sortDir);
          break;
      }
      return cmp || a.id.localeCompare(b.id);
    });

    if (!useEnvelope) {
      return c.json(mapped.map((m) => m.row));
    }
    const paged = buildListEnvelope(mapped, { limit, offset });
    return c.json({
      ...paged,
      items: paged.items.map((m) => projectFields(m.row, fieldsRes.fields)),
    });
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
          lastSyncedAt: asDate(input.lastSyncedAt ?? null),
          connectionCheckedAt: asDate(input.connectionCheckedAt ?? null),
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
        .set({
          ...merged,
          archivedAt: asDate(merged.archivedAt),
          lastSyncedAt: asDate(merged.lastSyncedAt ?? null),
          connectionCheckedAt: asDate(merged.connectionCheckedAt ?? null),
        })
        .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
        .returning()
    );
    if (!row) throw new HttpError(404, 'Account not found');
    return c.json(accountJson(row));
  });

  app.post('/api/sync/status/bulk', async (c) => {
    const { db, userId } = actor(c);
    const items = parseInput(
      z
        .array(
          z
            .object({
              kind: z.enum(['account', 'card']),
              id: z.string().min(1).optional(),
              externalAccountId: z.string().trim().min(1).max(200).optional(),
              syncSource: syncSourceSchema.nullable().optional(),
              lastSyncedAt: z.string().datetime().nullable().optional(),
              connectionStatus: connectionStatusSchema,
              connectionCheckedAt: z.string().datetime().nullable().optional(),
            })
            .refine((item) => Boolean(item.id || item.externalAccountId), {
              message: 'Provide either id or externalAccountId.',
            })
        )
        .min(1)
        .max(200),
      parseBulkItems(await readJson(c), ['items'])
    );
    const now = new Date();
    const results = await write(() =>
      db.transaction(async (tx) => {
        const out: Array<{
          kind: 'account' | 'card';
          id: string | null;
          externalAccountId: string | null;
          updated: boolean;
          connectionStatus: string;
        }> = [];
        for (const item of items) {
          const checkedAt = item.connectionCheckedAt ? new Date(item.connectionCheckedAt) : now;
          const patch = {
            connectionStatus: item.connectionStatus,
            connectionCheckedAt: checkedAt,
            ...(item.syncSource !== undefined ? { syncSource: item.syncSource } : {}),
            ...(item.lastSyncedAt !== undefined
              ? { lastSyncedAt: item.lastSyncedAt ? new Date(item.lastSyncedAt) : null }
              : {}),
            ...(item.externalAccountId !== undefined
              ? item.kind === 'account'
                ? { externalId: item.externalAccountId }
                : { externalAccountId: item.externalAccountId }
              : {}),
          };
          if (item.kind === 'account') {
            const whereClause = item.id
              ? and(eq(accounts.userId, userId), eq(accounts.id, item.id))
              : and(eq(accounts.userId, userId), eq(accounts.externalId, item.externalAccountId!));
            const [row] = await tx.update(accounts).set(patch).where(whereClause).returning({ id: accounts.id });
            out.push({
              kind: 'account',
              id: row?.id ?? item.id ?? null,
              externalAccountId: item.externalAccountId ?? null,
              updated: Boolean(row),
              connectionStatus: item.connectionStatus,
            });
          } else {
            const whereClause = item.id
              ? and(eq(creditCards.userId, userId), eq(creditCards.id, item.id))
              : and(
                  eq(creditCards.userId, userId),
                  eq(creditCards.externalAccountId, item.externalAccountId!)
                );
            const [row] = await tx
              .update(creditCards)
              .set(patch)
              .where(whereClause)
              .returning({ id: creditCards.id });
            out.push({
              kind: 'card',
              id: row?.id ?? item.id ?? null,
              externalAccountId: item.externalAccountId ?? null,
              updated: Boolean(row),
              connectionStatus: item.connectionStatus,
            });
          }
        }
        await recordAudit(tx as unknown as FinanceAuthDb, {
          userId,
          action: 'bulk_update',
          detail: { operation: 'sync_status_bulk', count: items.length },
          ip: clientIp(c.req.raw.headers),
        });
        return out;
      })
    );
    return c.json({
      results,
      summary: {
        updated: results.filter((r) => r.updated).length,
        notFound: results.filter((r) => !r.updated).length,
      },
    });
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
    const items = parseInput(
      balanceBulkSchema,
      parseBulkItems(await readJson(c), ['items'])
    );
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
            ...(item.source !== undefined ? { source: item.source } : {}),
            note: item.note ?? null,
          },
          { keepNote: item.note === undefined }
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

  app.post('/api/accounts/:id/balance', async (c) => {
    const { db, userId } = actor(c);
    const accountId = c.req.param('id');
    const input = parseInput(accountBalanceSnapshotInputSchema, await readJson(c));
    const result = await db.transaction(async (tx) => {
      const [account] = await tx
        .select({ id: accounts.id, openedOn: accounts.openedOn, archivedAt: accounts.archivedAt })
        .from(accounts)
        .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
        .for('update');
      if (!account) throw new HttpError(404, 'Account not found');
      if (account.archivedAt)
        throw new HttpError(400, 'Restore this account before changing its activity.');
      if (
        input.recordedOn > londonDate() ||
        input.recordedOn < addCalendarDays(account.openedOn, -1)
      )
        throw new HttpError(
          400,
          'Choose a statement date from the day before opening through today.'
        );
      if (
        !Number.isSafeInteger(input.balancePence) ||
        Math.abs(input.balancePence) > 2_147_483_647
      )
        throw new HttpError(400, 'Balance is outside the supported range.');
      const [previous] = await tx
        .select({ balancePence: balanceSnapshots.balancePence })
        .from(balanceSnapshots)
        .where(
          and(
            eq(balanceSnapshots.userId, userId),
            eq(balanceSnapshots.accountId, accountId),
            eq(balanceSnapshots.recordedOn, input.recordedOn)
          )
        );
      const [row] = await upsertBalanceSnapshot(
        tx,
        {
          id: crypto.randomUUID(),
          userId,
          accountId,
          balancePence: input.balancePence,
          recordedOn: input.recordedOn,
          ...(input.source !== undefined ? { source: input.source } : {}),
          note: input.note ?? null,
        },
        { keepNote: input.note === undefined }
      ).returning();
      if (!row) throw new Error('Insert returned no row');
      await recordAudit(tx as unknown as FinanceAuthDb, {
        userId,
        action: 'bulk_update',
        entity: 'balance_snapshot',
        entityId: row.id,
        detail: {
          operation: previous ? 'update' : 'create',
          accountId,
          recordedOn: input.recordedOn,
          balancePence: input.balancePence,
        },
        ip: clientIp(c.req.raw.headers),
      });
      return {
        ...snapshotJson(row),
        previousBalancePence: previous?.balancePence ?? null,
        created: !previous,
      };
    });
    return c.json(result, result.created ? 201 : 200);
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

  const CONTRIBUTION_COMPACT_FIELDS = [
    'id',
    'accountId',
    'contributedOn',
    'kind',
    'amountPence',
    'isPlanned',
    'taxYear',
    'notes',
  ] as const;

  app.get('/api/contributions', async (c) => {
    const { db, userId } = actor(c);
    const query = listQuery(c);
    const hasNew = hasAnyParam((k) => c.req.queries(k) ?? [], [
      'from',
      'to',
      'kind',
      'planned',
      'sortBy',
      'sortDir',
      'limit',
      'offset',
      'view',
      'fields',
      'envelope',
    ]);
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
    if (!hasNew) {
      return c.json(rows.map(contributionJson));
    }
    const from = c.req.query('from') ? parseInput(calendarDateSchema, c.req.query('from')) : undefined;
    const to = c.req.query('to') ? parseInput(calendarDateSchema, c.req.query('to')) : undefined;
    const kinds = new Set(parseMultiValue(c.req.queries('kind')));
    const planned =
      c.req.query('planned') !== undefined
        ? parseInput(booleanParam, c.req.query('planned'))
        : undefined;
    const sortBy = parseInput(
      z.enum(['contributedOn', 'amountPence']).default('contributedOn'),
      c.req.query('sortBy')
    );
    const sortDir = parseInput(sortDirSchema.default('desc'), c.req.query('sortDir'));
    const view = parseInput(viewModeSchema.default('full'), c.req.query('view'));
    const limit = parseInput(listLimitSchema.default(100), c.req.query('limit'));
    const offset = parseInput(listOffsetSchema.default(0), c.req.query('offset'));
    const fieldsRes = validateFieldsParam(c.req.queries('fields'), CONTRIBUTION_COMPACT_FIELDS);
    if (!fieldsRes.ok) throw new HttpError(400, 'Invalid input', { formErrors: [fieldsRes.error], fieldErrors: {} });

    const filtered = rows.map(contributionJson).filter((r) => {
      if (from && r.contributedOn < from) return false;
      if (to && r.contributedOn > to) return false;
      if (kinds.size > 0 && !kinds.has(r.kind)) return false;
      if (planned !== undefined && r.isPlanned !== planned) return false;
      return true;
    });
    filtered.sort((a, b) => {
      const cmp =
        sortBy === 'amountPence'
          ? compareNullableNumber(a.amountPence, b.amountPence, sortDir)
          : compareNullableString(a.contributedOn, b.contributedOn, sortDir);
      return cmp || a.id.localeCompare(b.id);
    });
    const useEnvelope = hasAnyParam((k) => c.req.queries(k) ?? [], [
      'limit',
      'offset',
      'sortBy',
      'sortDir',
      'view',
      'fields',
      'envelope',
    ]);
    if (!useEnvelope) return c.json(filtered);
    const paged = buildListEnvelope(filtered, { limit, offset });
    return c.json({
      ...paged,
      items: paged.items.map((item) =>
        projectFields(
          item as unknown as Record<string, unknown>,
          fieldsRes.fields.length > 0
            ? fieldsRes.fields
            : view === 'compact'
            ? CONTRIBUTION_COMPACT_FIELDS
            : []
        )
      ),
    });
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
