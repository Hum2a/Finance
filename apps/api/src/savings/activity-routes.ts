import {
  accounts,
  balanceSnapshots,
  contributions,
  providers,
  rateHistory,
  upsertBalanceSnapshot,
  userSettings,
  type FinanceAuthDb,
} from '@finance/db';
import {
  activityBulkSchema,
  activityEntrySchema,
  activityWarnings,
  activityIsaSubscriptions,
  isaTransferWarnings,
  accountSchema,
  addCalendarDays,
  balanceSnapshotCreateSchema,
  booleanParam,
  calendarDateSchema,
  contributionCreateSchema,
  contributionForTransfer,
  hasAnyParam,
  londonDate,
  parseMultiValue,
  transferSchema,
  validateEnumFilter,
  type ActivityEntryInput,
  type TransferInput,
} from '@finance/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { Context } from 'hono';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { HttpError, actor, parseBulkItems, parseInput, readJson, write } from './http';
import { accountJson, contributionJson, providerJson, rateJson, snapshotJson } from './rows';

export async function validateActivityAccount(
  db: Pick<FinanceAuthDb, 'select'>,
  userId: string,
  input: ActivityEntryInput,
  excludeId?: string
) {
  const [row] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.id, input.accountId)));
  if (!row) throw new HttpError(404, 'Account not found');
  if (row.archivedAt)
    throw new HttpError(400, 'Restore this account before changing its activity.');
  const account = accountSchema.parse(accountJson(row));
  const warnings = activityWarnings(account, input, londonDate());
  if (warnings.length) throw new HttpError(400, warnings[0]!);
  if (input.note && input.note.length > 2000)
    throw new HttpError(400, 'Notes must be no longer than 2,000 characters.');
  if (input.isaTreatment === 'flexible_replacement' && !input.isPlanned) {
    const existing = await db
      .select()
      .from(contributions)
      .where(and(eq(contributions.userId, userId), eq(contributions.accountId, input.accountId)));
    const prior = existing
      .filter((entry) => entry.id !== excludeId && entry.contributedOn <= input.contributedOn)
      .map(contributionJson);
    const room =
      activityIsaSubscriptions([account], prior, input.taxYear, input.contributedOn)[0]
        ?.replacementRoomPence ?? 0;
    if (input.amountPence > room)
      throw new HttpError(
        400,
        'This replacement exceeds the withdrawals recorded for this account in this tax year. Record the withdrawal first, or classify new money as a subscription.'
      );
  }
  return account;
}

export function registerActivityRoutes(app: Hono<ApiEnv>) {
  const ACTIVITY_SECTIONS = ['accounts', 'providers', 'entries', 'snapshots', 'rates'] as const;
  app.get('/api/activity', async (c) => {
    const { db, userId } = actor(c);
    const hasNew = hasAnyParam((k) => c.req.queries(k) ?? [], [
      'from',
      'to',
      'accountId',
      'sections',
      'kind',
      'planned',
    ]);
    const [owned, banks, entries, snapshots, rates, settings] = await Promise.all([
      db.select().from(accounts).where(eq(accounts.userId, userId)).orderBy(asc(accounts.name)),
      db.select().from(providers).where(eq(providers.userId, userId)),
      db
        .select()
        .from(contributions)
        .where(eq(contributions.userId, userId))
        .orderBy(desc(contributions.contributedOn), asc(contributions.id)),
      db
        .select()
        .from(balanceSnapshots)
        .where(eq(balanceSnapshots.userId, userId))
        .orderBy(desc(balanceSnapshots.recordedOn)),
      db
        .select()
        .from(rateHistory)
        .where(eq(rateHistory.userId, userId))
        .orderBy(desc(rateHistory.effectiveFrom)),
      db.select().from(userSettings).where(eq(userSettings.userId, userId)),
    ]);
    if (!hasNew) {
      return c.json({
        asOf: londonDate(),
        dateOfBirth: settings[0]?.dateOfBirth ?? null,
        accounts: owned.map(accountJson),
        providers: banks.map(providerJson),
        entries: entries.map(contributionJson),
        snapshots: snapshots.map(snapshotJson),
        rates: rates.map(rateJson),
      });
    }
    const from = c.req.query('from') ? parseInput(calendarDateSchema, c.req.query('from')) : undefined;
    const to = c.req.query('to') ? parseInput(calendarDateSchema, c.req.query('to')) : undefined;
    const accountIds = new Set(parseMultiValue(c.req.queries('accountId')));
    const kinds = new Set(parseMultiValue(c.req.queries('kind')));
    const planned =
      c.req.query('planned') !== undefined
        ? parseInput(booleanParam, c.req.query('planned'))
        : undefined;
    const sectionRes = validateEnumFilter('sections', c.req.queries('sections'), ACTIVITY_SECTIONS);
    if (!sectionRes.ok) throw new HttpError(400, 'Invalid input', { formErrors: [sectionRes.error], fieldErrors: {} });
    const sections = sectionRes.values.length > 0 ? sectionRes.values : [...ACTIVITY_SECTIONS];
    const out: Record<string, unknown> = { asOf: londonDate() };
    for (const s of sections) {
      if (s === 'accounts') {
        out.accounts = owned
          .map(accountJson)
          .filter((a) => accountIds.size === 0 || accountIds.has(a.id));
      } else if (s === 'providers') {
        out.providers = banks.map(providerJson);
      } else if (s === 'entries') {
        out.entries = entries.map(contributionJson).filter((e) => {
          if (accountIds.size > 0 && !accountIds.has(e.accountId)) return false;
          if (from && e.contributedOn < from) return false;
          if (to && e.contributedOn > to) return false;
          if (kinds.size > 0 && !kinds.has(e.kind)) return false;
          if (planned !== undefined && e.isPlanned !== planned) return false;
          return true;
        });
      } else if (s === 'snapshots') {
        out.snapshots = snapshots.map(snapshotJson).filter((sn) => {
          if (accountIds.size > 0 && !accountIds.has(sn.accountId)) return false;
          if (from && sn.recordedOn < from) return false;
          if (to && sn.recordedOn > to) return false;
          return true;
        });
      } else if (s === 'rates') {
        out.rates = rates.map(rateJson).filter((r) => {
          if (accountIds.size > 0 && !accountIds.has(r.accountId)) return false;
          if (from && r.effectiveFrom < from) return false;
          if (to && r.effectiveFrom > to) return false;
          return true;
        });
      }
    }
    return c.json(out);
  });

  app.post('/api/contributions/bulk', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(activityBulkSchema, {
      entries: parseBulkItems(await readJson(c), ['entries', 'items']),
    });
    if (new Set(input.entries.map((item) => item.id)).size !== input.entries.length)
      throw new HttpError(400, 'Duplicate entry identifiers.');
    const result = await write(() =>
      db.transaction(async (tx) => {
        const saved = [];
        for (const item of input.entries) {
          if (item.entry.kind === 'card_payment') throw new HttpError(400, 'Record linked card repayments in Credit cards.');
          if (item.entry.transferId || item.entry.kind.startsWith('transfer_'))
            throw new HttpError(400, 'Record linked transfers with the transfer form.');
          await validateActivityAccount(tx, userId, item.entry, item.id);
          const values = {
            ...item.entry,
            isIsaSubscription: item.entry.isaTreatment === 'subscription',
          };
          const [inserted] = await tx
            .insert(contributions)
            .values({ id: item.id, userId, ...values })
            .onConflictDoNothing()
            .returning();
          if (inserted) saved.push(contributionJson(inserted));
          else {
            const [existing] = await tx
              .select()
              .from(contributions)
              .where(and(eq(contributions.id, item.id), eq(contributions.userId, userId)));
            if (!existing || !sameEntry(existing, values))
              throw new HttpError(409, 'This entry identifier has already been used.');
            saved.push(contributionJson(existing));
          }
        }
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'contribution',
          detail: { count: saved.length },
        });
        return saved;
      })
    );
    return c.json(result, 201);
  });

  const saveTransfer = async (c: Context<ApiEnv>) => {
    const { db, userId } = actor(c);
    const input = parseInput(transferSchema, await readJson(c));
    if (c.req.method === 'PATCH' && input.id !== c.req.param('id'))
      throw new HttpError(400, 'Transfer identifier cannot be changed.');
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const saved = await recordTransfer(tx, userId, input, c.req.method === 'PATCH');
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'transfer',
          entityId: input.id,
          detail: { count: 2 },
        });
        return saved;
      })
    );
    return c.json(saved, c.req.method === 'PATCH' ? 200 : 201);
  };
  app.post('/api/transfers', saveTransfer);
  app.patch('/api/transfers/:id', saveTransfer);

  app.post('/api/checkpoints', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(balanceSnapshotCreateSchema, await readJson(c));
    const [account] = await db
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, userId)));
    if (!account) throw new HttpError(404, 'Account not found');
    if (account.archivedAt)
      throw new HttpError(400, 'Restore this account before changing its activity.');
    if (input.recordedOn > londonDate() || input.recordedOn < addCalendarDays(account.openedOn, -1))
      throw new HttpError(
        400,
        'Choose a statement date from the day before opening through today.'
      );
    if (!Number.isSafeInteger(input.balancePence) || Math.abs(input.balancePence) > 2_147_483_647)
      throw new HttpError(400, 'Balance is outside the supported range.');
    const saved = await db.transaction(async (tx) => {
      // Serialize statements with daily saver catch-up so confirmed balances always win.
      const [locked] = await tx.select().from(accounts)
        .where(and(eq(accounts.id, input.accountId), eq(accounts.userId, userId))).for('update');
      if (!locked) throw new HttpError(404, 'Account not found');
      if (locked.archivedAt) throw new HttpError(400, 'Restore this account before changing its activity.');
      const [row] = await upsertBalanceSnapshot(tx, {
        id: crypto.randomUUID(),
        userId,
        ...input,
      }).returning();
      if (!row) throw new Error('Insert returned no row');
      await recordAudit(tx, {
        userId,
        action: 'bulk_update',
        entity: 'balance',
        entityId: row.id,
        detail: { recordedOn: input.recordedOn },
      });
      return row;
    });
    return c.json(snapshotJson(saved));
  });
  app.delete('/api/checkpoints/:id', async (c) => {
    const { db, userId } = actor(c);
    await db.transaction(async (tx) => {
      const [deleted] = await tx
        .delete(balanceSnapshots)
        .where(and(eq(balanceSnapshots.userId, userId), eq(balanceSnapshots.id, c.req.param('id'))))
        .returning();
      if (!deleted) throw new HttpError(404, 'Statement balance not found');
      await recordAudit(tx, {
        userId,
        action: 'delete',
        entity: 'balance',
        entityId: deleted.id,
        detail: { recordedOn: deleted.recordedOn },
      });
    });
    return c.body(null, 204);
  });

  app.delete('/api/transfers/:id', async (c) => {
    const { db, userId } = actor(c);
    await db.transaction(async (tx) => {
      const deleted = await tx
        .delete(contributions)
        .where(
          and(eq(contributions.userId, userId), eq(contributions.transferId, c.req.param('id')))
        )
        .returning();
      if (!deleted.length) throw new HttpError(404, 'Transfer not found');
      await recordAudit(tx, {
        userId,
        action: 'delete',
        entity: 'transfer',
        entityId: c.req.param('id'),
        detail: { count: deleted.length },
      });
    });
    return c.body(null, 204);
  });
}

function sameEntry(row: typeof contributions.$inferSelect, input: ActivityEntryInput) {
  const saved = contributionCreateSchema.parse(contributionJson(row));
  return Object.entries(input).every(([key, value]) => saved[key as keyof typeof saved] === value);
}

/**
 * Writes both sides of a linked transfer inside the caller's transaction.
 * `replace` swaps an existing transfer with the same id (an edit).
 * Shared by the transfers endpoint and the maturity rollover.
 */
export async function recordTransfer(
  tx: Parameters<Parameters<FinanceAuthDb['transaction']>[0]>[0],
  userId: string,
  input: TransferInput,
  replace: boolean
) {
  const owned = await tx
    .select()
    .from(accounts)
    .where(
      and(
        eq(accounts.userId, userId),
        inArray(accounts.id, [input.fromAccountId, input.toAccountId])
      )
    );
  const source = owned.find((row) => row.id === input.fromAccountId);
  const destination = owned.find((row) => row.id === input.toAccountId);
  if (!source || !destination) throw new HttpError(404, 'Account not found');
  const [settings] = await tx.select().from(userSettings).where(eq(userSettings.userId, userId));
  const transferWarnings = isaTransferWarnings(input, owned, settings?.dateOfBirth ?? null);
  if (transferWarnings.length) throw new HttpError(400, transferWarnings[0]!);
  if (replace) {
    const existing = await tx
      .select()
      .from(contributions)
      .where(and(eq(contributions.userId, userId), eq(contributions.transferId, input.id)));
    if (existing.length !== 2) throw new HttpError(404, 'Transfer not found');
    await tx
      .delete(contributions)
      .where(and(eq(contributions.userId, userId), eq(contributions.transferId, input.id)));
  }
  if (
    input.isIsaTransfer &&
    (!source.isIsa ||
      !destination.isIsa ||
      source.isaType === 'lifetime' ||
      destination.isaType === 'lifetime')
  )
    throw new HttpError(
      400,
      'This form supports formal transfers between non-Lifetime ISAs. Record Lifetime ISA movements individually using provider-confirmed treatment.'
    );
  const outgoing = contributionForTransfer(input, source.id, false, false, source);
  const entries = [
    outgoing,
    contributionForTransfer(
      input,
      destination.id,
      true,
      destination.isIsa && !input.isIsaTransfer
    ),
  ];
  const saved = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = parseInput(activityEntrySchema, entries[i]);
    await validateActivityAccount(tx, userId, entry);
    const id = `${input.id}:${i}`;
    const [inserted] = await tx
      .insert(contributions)
      .values({ id, userId, ...entry })
      .onConflictDoNothing()
      .returning();
    const [existing] = inserted
      ? [inserted]
      : await tx
          .select()
          .from(contributions)
          .where(and(eq(contributions.id, id), eq(contributions.userId, userId)));
    if (!existing || !sameEntry(existing, entry))
      throw new HttpError(
        409,
        'This transfer has already been recorded with different details.'
      );
    saved.push(contributionJson(existing));
  }
  return saved;
}
