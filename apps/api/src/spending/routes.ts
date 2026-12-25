import {
  accounts,
  billAllocations,
  budgets,
  categories,
  categoryRules,
  contributions,
  creditCards,
  creditEntries,
  importPresets,
  imports,
  transactions,
  type FinanceAuthDb,
} from '@finance/db';
import {
  DEFAULT_CATEGORIES,
  booleanParam,
  budgetInputSchema,
  budgetSchema,
  categoryInputSchema,
  categoryRuleInputSchema,
  categoryRuleSchema,
  categorySchema,
  duplicateKey,
  hasAnyParam,
  importPresetInputSchema,
  importPresetSchema,
  importRecordSchema,
  importRequestSchema,
  importResponseSchema,
  parseMultiValue,
  projectFields,
  sortDirSchema,
  transactionBulkRequestSchema,
  transactionBulkResponseSchema,
  transactionSchema,
  transactionUpdateSchema,
  validateFieldsParam,
  viewModeSchema,
} from '@finance/shared';
import { and, asc, desc, eq, gt, gte, ilike, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import { toCsv } from '../export/csv';
import { HttpError, actor, defined, parseInput, readJson, write } from '../savings/http';

type Store = Pick<FinanceAuthDb, 'select' | 'insert' | 'update' | 'delete'>;

export const categoryJson = (row: typeof categories.$inferSelect) => categorySchema.parse(row);
export const ruleJson = (row: typeof categoryRules.$inferSelect) => categoryRuleSchema.parse(row);
export const transactionJson = (row: typeof transactions.$inferSelect) =>
  transactionSchema.parse({
    id: row.id,
    userId: row.userId,
    accountId: row.accountId,
    postedOn: row.postedOn,
    amountPence: row.amountPence,
    description: row.description,
    merchant: row.merchant,
    categoryId: row.categoryId,
    source: row.source,
    externalRef: row.externalRef,
    importId: row.importId,
    contributionId: row.contributionId,
    notes: row.notes,
    pending: row.pending,
  });
export const importJson = (row: typeof imports.$inferSelect) =>
  importRecordSchema.parse({ ...row, createdAt: row.createdAt.toISOString() });
export const budgetJson = (row: typeof budgets.$inferSelect) => budgetSchema.parse(row);
export const presetJson = (row: typeof importPresets.$inferSelect) => importPresetSchema.parse(row);

export const TRANSACTION_COLUMNS = [
  'id',
  'userId',
  'accountId',
  'postedOn',
  'amountPence',
  'description',
  'merchant',
  'categoryId',
  'source',
  'externalRef',
  'importId',
  'contributionId',
  'notes',
] as const;

const transactionQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  limit: z.coerce.number().int().min(1).max(5000).default(5000),
  cursorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), cursorId: z.string().min(1).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  account: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  q: z.string().trim().max(100).optional(),
});

/** First visit creates the editable default categories. */
export async function ensureCategories(db: Store, userId: string) {
  const rows = await db.select().from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name));
  if (rows.length > 0) return rows;
  await db
    .insert(categories)
    .values(DEFAULT_CATEGORIES.map((category) => ({ id: crypto.randomUUID(), userId, ...category, parentId: null })))
    .onConflictDoNothing();
  return db.select().from(categories).where(eq(categories.userId, userId)).orderBy(asc(categories.name));
}

export function registerSpendingRoutes(app: Hono<ApiEnv>): void {
  app.get('/api/categories', async (c) => {
    const { db, userId } = actor(c);
    return c.json((await ensureCategories(db, userId)).map(categoryJson));
  });

  app.post('/api/categories', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(categoryInputSchema, await readJson(c));
    if (input.parentId) await ownedCategory(db, userId, input.parentId);
    const [row] = await write(() =>
      db.insert(categories).values({ id: crypto.randomUUID(), userId, ...input }).returning(),
    );
    return c.json(categoryJson(row!), 201);
  });

  app.patch('/api/categories/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const input = parseInput(categoryInputSchema.partial(), await readJson(c));
    if (input.kind && input.kind !== 'spending') {
      const linked = await db.select({ id: billAllocations.id }).from(billAllocations).innerJoin(transactions, and(eq(transactions.id, billAllocations.transactionId), eq(transactions.userId, userId))).where(and(eq(billAllocations.userId, userId), eq(transactions.categoryId, id)));
      if (linked.length) throw new HttpError(409, 'Unlink bill receipts before changing this category’s financial kind.');
    }
    if (input.parentId) {
      if (input.parentId === id) throw new HttpError(400, 'A category cannot be its own parent.');
      await ownedCategory(db, userId, input.parentId);
    }
    const [row] = await write(() =>
      db
        .update(categories)
        .set(defined(input))
        .where(and(eq(categories.userId, userId), eq(categories.id, id)))
        .returning(),
    );
    if (!row) throw new HttpError(404, 'Category not found');
    return c.json(categoryJson(row));
  });

  app.delete('/api/categories/:id', async (c) => {
    const { db, userId } = actor(c);
    const [row] = await db
      .delete(categories)
      .where(and(eq(categories.userId, userId), eq(categories.id, c.req.param('id'))))
      .returning();
    if (!row) throw new HttpError(404, 'Category not found');
    await recordAudit(db, { userId, action: 'delete', entity: 'category', entityId: row.id, detail: { name: row.name }, ip: clientIp(c.req.raw.headers) });
    return c.json({ deleted: true });
  });

  app.get('/api/category-rules', async (c) => {
    const { db, userId } = actor(c);
    const rows = await db.select().from(categoryRules).where(eq(categoryRules.userId, userId)).orderBy(asc(categoryRules.priority));
    return c.json(rows.map(ruleJson));
  });

  app.post('/api/category-rules', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(categoryRuleInputSchema, await readJson(c));
    await ownedCategory(db, userId, input.categoryId);
    const [row] = await db.insert(categoryRules).values({ id: crypto.randomUUID(), userId, ...input }).returning();
    return c.json(ruleJson(row!), 201);
  });

  app.delete('/api/category-rules/:id', async (c) => {
    const { db, userId } = actor(c);
    const [row] = await db
      .delete(categoryRules)
      .where(and(eq(categoryRules.userId, userId), eq(categoryRules.id, c.req.param('id'))))
      .returning();
    if (!row) throw new HttpError(404, 'Rule not found');
    return c.json({ deleted: true });
  });

  const TX_COMPACT_FIELDS = [
    'id',
    'accountId',
    'postedOn',
    'amountPence',
    'merchant',
    'description',
    'categoryId',
  ] as const;

  app.get('/api/transactions', async (c) => {
    const { db, userId } = actor(c);
    const query = parseInput(transactionQuerySchema, c.req.query());
    const hasNew = hasAnyParam((k) => c.req.queries(k) ?? [], [
      'sortBy',
      'sortDir',
      'direction',
      'minAmountPence',
      'maxAmountPence',
      'source',
      'view',
      'fields',
      'envelope',
    ]);
    const accountIds = parseMultiValue(c.req.queries('account'));
    const filters = [eq(transactions.userId, userId)];
    if (query.cursorDate && query.cursorId) filters.push(or(lt(transactions.postedOn, query.cursorDate), and(eq(transactions.postedOn, query.cursorDate), gt(transactions.id, query.cursorId)))!);
    if (query.from) filters.push(gte(transactions.postedOn, query.from));
    if (query.to) filters.push(lte(transactions.postedOn, query.to));
    if (accountIds.length === 1) filters.push(eq(transactions.accountId, accountIds[0]!));
    else if (accountIds.length > 1) filters.push(inArray(transactions.accountId, accountIds));
    if (query.category === 'none') filters.push(isNull(transactions.categoryId));
    else if (query.category) filters.push(eq(transactions.categoryId, query.category));
    if (query.q) {
      const like = `%${query.q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
      filters.push(or(ilike(transactions.description, like), ilike(transactions.merchant, like))!);
    }

    if (!hasNew) {
      const rows = await db
        .select()
        .from(transactions)
        .where(and(...filters))
        .orderBy(desc(transactions.postedOn), asc(transactions.id))
        .limit(query.limit).offset(query.offset);
      return c.json(rows.map(transactionJson));
    }

    const sortBy = parseInput(
      z.enum(['postedOn', 'amountPence', 'merchant', 'description']).default('postedOn'),
      c.req.query('sortBy')
    );
    if ((query.cursorDate || query.cursorId) && sortBy !== 'postedOn') {
      throw new HttpError(400, 'Invalid input', {
        formErrors: ['Cursor pagination is only supported when sortBy is postedOn.'],
        fieldErrors: {},
      });
    }
    const sortDir = parseInput(sortDirSchema.default('desc'), c.req.query('sortDir'));
    const direction = parseInput(z.enum(['in', 'out']).optional(), c.req.query('direction'));
    if (direction === 'in') filters.push(gt(transactions.amountPence, 0));
    if (direction === 'out') filters.push(lt(transactions.amountPence, 0));
    const minAmountPence =
      c.req.query('minAmountPence') !== undefined
        ? parseInput(z.coerce.number().int(), c.req.query('minAmountPence'))
        : undefined;
    const maxAmountPence =
      c.req.query('maxAmountPence') !== undefined
        ? parseInput(z.coerce.number().int(), c.req.query('maxAmountPence'))
        : undefined;
    if (minAmountPence !== undefined) filters.push(gte(transactions.amountPence, minAmountPence));
    if (maxAmountPence !== undefined) filters.push(lte(transactions.amountPence, maxAmountPence));
    const source = c.req.query('source')?.trim();
    if (source) filters.push(eq(transactions.source, source));

    const view = parseInput(viewModeSchema.default('full'), c.req.query('view'));
    const envelope =
      c.req.query('envelope') !== undefined
        ? parseInput(booleanParam, c.req.query('envelope'))
        : false;
    const fieldsRes = validateFieldsParam(
      c.req.queries('fields'),
      view === 'compact'
        ? TX_COMPACT_FIELDS
        : [...TX_COMPACT_FIELDS, 'currency', 'source', 'reference', 'contributionId', 'createdAt']
    );
    if (!fieldsRes.ok) {
      throw new HttpError(400, 'Invalid input', { formErrors: [fieldsRes.error], fieldErrors: {} });
    }

    const orderExpr =
      sortBy === 'amountPence'
        ? sortDir === 'asc'
          ? asc(transactions.amountPence)
          : desc(transactions.amountPence)
        : sortBy === 'merchant'
        ? sortDir === 'asc'
          ? sql`${transactions.merchant} ASC NULLS LAST`
          : sql`${transactions.merchant} DESC NULLS LAST`
        : sortBy === 'description'
        ? sortDir === 'asc'
          ? asc(transactions.description)
          : desc(transactions.description)
        : sortDir === 'asc'
        ? asc(transactions.postedOn)
        : desc(transactions.postedOn);

    const effectiveLimit = envelope && c.req.query('limit') === undefined ? 100 : query.limit;
    const [rows, countRows] = await Promise.all([
      db
        .select()
        .from(transactions)
        .where(and(...filters))
        .orderBy(orderExpr, asc(transactions.id))
        .limit(effectiveLimit)
        .offset(query.offset),
      envelope
        ? db
            .select({ count: sql<number>`count(*)::int` })
            .from(transactions)
            .where(and(...filters))
        : Promise.resolve([]),
    ]);

    const selectedFields =
      fieldsRes.fields.length > 0
        ? fieldsRes.fields
        : view === 'compact'
        ? TX_COMPACT_FIELDS
        : [];
    const items = rows.map((r) => {
      const json = transactionJson(r) as unknown as Record<string, unknown>;
      const projected = projectFields(json, selectedFields);
      if (view === 'compact' && fieldsRes.fields.length === 0) {
        return { ...projected, date: r.postedOn };
      }
      return projected;
    });
    if (!envelope) {
      return c.json(items);
    }
    const total = countRows[0]?.count ?? items.length;
    const hasMore = query.offset + items.length < total;
    return c.json({
      items,
      total,
      limit: effectiveLimit,
      offset: query.offset,
      hasMore,
      nextOffset: hasMore ? query.offset + items.length : null,
    });
  });

  app.patch('/api/transactions/:id', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(transactionUpdateSchema, await readJson(c));
    if (input.categoryId) await ownedCategory(db, userId, input.categoryId);
    if (input.contributionId) {
      const [linked] = await db
        .select({ id: contributions.id })
        .from(contributions)
        .where(and(eq(contributions.userId, userId), eq(contributions.id, input.contributionId)));
      if (!linked) throw new HttpError(404, 'Savings movement not found');
    }
    const row = await write(() => db.transaction(async (tx) => {
      const [existing] = await tx.select().from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.id, c.req.param('id')))).for('update');
      if (!existing) throw new HttpError(404, 'Transaction not found');
      const links = await tx.select().from(billAllocations).where(and(eq(billAllocations.userId, userId), eq(billAllocations.transactionId, existing.id)));
      const category = input.categoryId ? await ownedCategory(tx, userId, input.categoryId) : null;
      if (links.length && (input.contributionId || category?.kind === 'transfer' || category?.kind === 'income' && links.some((a) => a.kind === 'payment')))
        throw new HttpError(409, 'Unlink this receipt from Bills before treating it as a transfer, savings movement or income.');
      const [saved] = await tx.update(transactions).set(defined(input)).where(and(eq(transactions.userId, userId), eq(transactions.id, existing.id))).returning();
      return saved!;
    }));
    return c.json(transactionJson(row));
  });

  app.delete('/api/transactions/:id', async (c) => {
    const { db, userId } = actor(c);
    const [row] = await db
      .delete(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.id, c.req.param('id'))))
      .returning();
    if (!row) throw new HttpError(404, 'Transaction not found');
    await recordAudit(db, { userId, action: 'delete', entity: 'transaction', entityId: row.id, detail: { postedOn: row.postedOn }, ip: clientIp(c.req.raw.headers) });
    return c.json({ deleted: true });
  });

  /**
   * Structured JSON upsert spanning bank accounts (`transactions`) and credit
   * cards (`credit_entries`). Accepts either `{ source, dryRun, items }` or a
   * raw array `[...]`. Deduplicates and updates changed rows by `externalId`.
   */
  app.post('/api/transactions/bulk', async (c) => {
    const { db, userId } = actor(c);
    const raw = await readJson(c);
    const normalized = Array.isArray(raw) ? { items: raw } : raw;
    const input = parseInput(transactionBulkRequestSchema, normalized);
    const results: Array<{
      index: number;
      externalId: string | null;
      action: 'inserted' | 'updated' | 'unchanged' | 'duplicate' | 'rejected';
      id?: string;
      target?: 'account' | 'card';
      error?: string;
    }> = [];
    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    let duplicates = 0;
    let rejected = 0;

    const response = await write(() =>
      db.transaction(async (tx) => {
        const ownedAccounts = new Set(
          (
            await tx
              .select({ id: accounts.id })
              .from(accounts)
              .where(and(eq(accounts.userId, userId), isNull(accounts.archivedAt)))
          ).map((row) => row.id)
        );
        const ownedCards = new Set(
          (
            await tx
              .select({ id: creditCards.id })
              .from(creditCards)
              .where(and(eq(creditCards.userId, userId), isNull(creditCards.archivedAt)))
          ).map((row) => row.id)
        );
        const ownedCategories = new Set(
          (await tx.select({ id: categories.id }).from(categories).where(eq(categories.userId, userId))).map(
            (row) => row.id
          )
        );

        let importId: string | null = null;
        if (!input.dryRun) {
          importId = crypto.randomUUID();
          await tx.insert(imports).values({
            id: importId,
            userId,
            filename: input.filename ?? `json:${input.source}`,
            source: input.source,
            rowCount: input.items.length,
            importedCount: 0,
          });
        }

        const accountRefs = [
          ...new Set(
            input.items
              .filter((item) => item.accountId && item.externalId)
              .map((item) => item.externalId!)
          ),
        ];
        const cardRefs = [
          ...new Set(
            input.items
              .filter((item) => item.creditCardId && item.externalId)
              .map((item) => item.externalId!)
          ),
        ];
        const existingTxByRef = new Map<string, typeof transactions.$inferSelect>();
        if (accountRefs.length > 0) {
          const rows = await tx
            .select()
            .from(transactions)
            .where(
              and(
                eq(transactions.userId, userId),
                eq(transactions.source, input.source),
                inArray(transactions.externalRef, accountRefs)
              )
            );
          for (const row of rows) {
            if (row.externalRef) existingTxByRef.set(row.externalRef, row);
          }
        }
        const existingCardByRef = new Map<string, typeof creditEntries.$inferSelect>();
        if (cardRefs.length > 0) {
          const rows = await tx
            .select()
            .from(creditEntries)
            .where(and(eq(creditEntries.userId, userId), inArray(creditEntries.externalRef, cardRefs)));
          for (const row of rows) {
            if (row.externalRef) existingCardByRef.set(row.externalRef, row);
          }
        }

        for (let index = 0; index < input.items.length; index += 1) {
          const item = input.items[index]!;
          const externalId = item.externalId ?? null;

          if (item.accountId) {
            if (!ownedAccounts.has(item.accountId)) {
              rejected += 1;
              results.push({
                index,
                externalId,
                action: 'rejected',
                target: 'account',
                error: 'Account not found or archived.',
              });
              continue;
            }
            const nextCategoryId =
              item.categoryId && ownedCategories.has(item.categoryId) ? item.categoryId : null;
            const nextMerchant = item.merchant ?? null;
            const nextNotes = item.notes ?? null;
            const nextPending = item.pending ?? false;

            const existing = externalId ? existingTxByRef.get(externalId) : undefined;
            if (existing) {
              const resolvedCategory =
                input.overwriteCategory || existing.categoryId === null
                  ? nextCategoryId ?? existing.categoryId
                  : existing.categoryId;
              const changed =
                existing.postedOn !== item.postedOn ||
                existing.amountPence !== item.amountPence ||
                existing.description !== item.description ||
                existing.merchant !== nextMerchant ||
                existing.pending !== nextPending ||
                existing.notes !== nextNotes ||
                existing.categoryId !== resolvedCategory;
              if (!changed) {
                unchanged += 1;
                results.push({
                  index,
                  externalId,
                  action: 'unchanged',
                  id: existing.id,
                  target: 'account',
                });
                continue;
              }
              if (!input.dryRun) {
                await tx
                  .update(transactions)
                  .set({
                    postedOn: item.postedOn,
                    amountPence: item.amountPence,
                    description: item.description,
                    merchant: nextMerchant,
                    categoryId: resolvedCategory,
                    pending: nextPending,
                    notes: nextNotes,
                  })
                  .where(and(eq(transactions.userId, userId), eq(transactions.id, existing.id)));
              }
              updated += 1;
              results.push({
                index,
                externalId,
                action: 'updated',
                id: existing.id,
                target: 'account',
              });
              continue;
            }

            if (!externalId) {
              const [dup] = await tx
                .select({ id: transactions.id })
                .from(transactions)
                .where(
                  and(
                    eq(transactions.userId, userId),
                    eq(transactions.accountId, item.accountId),
                    eq(transactions.postedOn, item.postedOn),
                    eq(transactions.amountPence, item.amountPence),
                    eq(transactions.description, item.description)
                  )
                )
                .limit(1);
              if (dup) {
                duplicates += 1;
                results.push({
                  index,
                  externalId: null,
                  action: 'duplicate',
                  id: dup.id,
                  target: 'account',
                });
                continue;
              }
            }

            const newId = crypto.randomUUID();
            if (!input.dryRun) {
              await tx.insert(transactions).values({
                id: newId,
                userId,
                accountId: item.accountId,
                postedOn: item.postedOn,
                amountPence: item.amountPence,
                description: item.description,
                merchant: nextMerchant,
                categoryId: nextCategoryId,
                source: input.source,
                externalRef: externalId,
                importId,
                notes: nextNotes,
                pending: nextPending,
              });
            }
            inserted += 1;
            results.push({
              index,
              externalId,
              action: 'inserted',
              id: newId,
              target: 'account',
            });
            continue;
          }

          if (item.creditCardId) {
            if (!ownedCards.has(item.creditCardId)) {
              rejected += 1;
              results.push({
                index,
                externalId,
                action: 'rejected',
                target: 'card',
                error: 'Credit card not found or archived.',
              });
              continue;
            }
            if (item.amountPence === 0) {
              rejected += 1;
              results.push({
                index,
                externalId,
                action: 'rejected',
                target: 'card',
                error: 'Card entry amount cannot be zero.',
              });
              continue;
            }
            // In credit_entries, purchases are positive. For Emma JSON payloads, negative
            // amounts are spending and convert to positive purchases; positive amounts stay
            // as positive purchases (matching credit_entries convention).
            const cardAmountPence =
              input.source === 'emma' && item.amountPence < 0
                ? -item.amountPence
                : item.amountPence;
            const kind = cardAmountPence > 0 ? 'purchase' : 'refund';
            const status = item.pending ? 'pending' : 'posted';
            const nextMerchant = item.merchant ?? item.description;
            const nextNote = item.notes ?? null;

            const existing = externalId ? existingCardByRef.get(externalId) : undefined;
            if (existing) {
              const changed =
                existing.postedOn !== item.postedOn ||
                existing.amountPence !== cardAmountPence ||
                existing.kind !== kind ||
                existing.status !== status ||
                existing.merchant !== nextMerchant ||
                existing.note !== nextNote;
              if (!changed) {
                unchanged += 1;
                results.push({
                  index,
                  externalId,
                  action: 'unchanged',
                  id: existing.id,
                  target: 'card',
                });
                continue;
              }
              if (!input.dryRun) {
                await tx
                  .update(creditEntries)
                  .set({
                    postedOn: item.postedOn,
                    amountPence: cardAmountPence,
                    kind,
                    status,
                    merchant: nextMerchant,
                    note: nextNote,
                  })
                  .where(and(eq(creditEntries.userId, userId), eq(creditEntries.id, existing.id)));
              }
              updated += 1;
              results.push({
                index,
                externalId,
                action: 'updated',
                id: existing.id,
                target: 'card',
              });
              continue;
            }

            const newId = crypto.randomUUID();
            if (!input.dryRun) {
              await tx.insert(creditEntries).values({
                id: newId,
                userId,
                cardId: item.creditCardId,
                kind,
                amountPence: cardAmountPence,
                postedOn: item.postedOn,
                status,
                merchant: nextMerchant,
                note: nextNote,
                externalRef: externalId,
              });
            }
            inserted += 1;
            results.push({
              index,
              externalId,
              action: 'inserted',
              id: newId,
              target: 'card',
            });
          }
        }

        if (!input.dryRun && importId) {
          await tx
            .update(imports)
            .set({ importedCount: inserted + updated })
            .where(and(eq(imports.userId, userId), eq(imports.id, importId)));
          await recordAudit(tx, {
            userId,
            action: 'bulk_update',
            entity: 'import',
            entityId: importId,
            detail: { source: input.source, inserted, updated, unchanged, duplicates, rejected },
            ip: clientIp(c.req.raw.headers),
          });
        }

        return {
          dryRun: input.dryRun,
          importId,
          summary: {
            received: input.items.length,
            inserted,
            updated,
            unchanged,
            duplicates,
            rejected,
          },
          results,
        };
      })
    );
    return c.json(transactionBulkResponseSchema.parse(response), input.dryRun ? 200 : 201);
  });

  /**
   * One batch of validated rows. Rows with a reference are idempotent per
   * source. Rows without one are skipped as duplicates of an existing row with
   * the same account, date, amount and description unless `force` is set
   * after review. Never touches savings contributions.
   */
  app.post('/api/imports', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(importRequestSchema, await readJson(c));
    const result = await write(() =>
      db.transaction(async (tx) => {
        const [account] = await tx
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.userId, userId), eq(accounts.id, input.accountId), isNull(accounts.archivedAt)));
        if (!account) throw new HttpError(404, 'Account not found');
        let importId = input.importId;
        if (importId) {
          const [existing] = await tx.select().from(imports).where(and(eq(imports.userId, userId), eq(imports.id, importId)));
          if (!existing) throw new HttpError(404, 'Import not found');
        } else {
          importId = crypto.randomUUID();
          await tx.insert(imports).values({
            id: importId,
            userId,
            filename: input.filename,
            source: input.source,
            rowCount: input.rowCount,
          });
        }
        const owned = new Set(
          (await tx.select({ id: categories.id }).from(categories).where(eq(categories.userId, userId))).map((row) => row.id),
        );
        const dates = input.rows.map((row) => row.postedOn).sort();
        const existing = dates.length
          ? await tx
              .select()
              .from(transactions)
              .where(
                and(
                  eq(transactions.userId, userId),
                  eq(transactions.accountId, input.accountId),
                  gte(transactions.postedOn, dates[0]!),
                  lte(transactions.postedOn, dates.at(-1)!),
                ),
              )
          : [];
        const keys = new Set(existing.map((row) => duplicateKey(row)));
        let imported = 0;
        let duplicates = 0;
        for (const row of input.rows) {
          const key = duplicateKey({ ...row, accountId: input.accountId });
          if (!row.externalRef && keys.has(key) && !row.force) {
            duplicates += 1;
            continue;
          }
          const [inserted] = await tx
            .insert(transactions)
            .values({
              id: crypto.randomUUID(),
              userId,
              accountId: input.accountId,
              postedOn: row.postedOn,
              amountPence: row.amountPence,
              description: row.description,
              merchant: row.merchant,
              categoryId: row.categoryId && owned.has(row.categoryId) ? row.categoryId : null,
              source: input.source,
              externalRef: row.externalRef,
              importId,
            })
            .onConflictDoNothing()
            .returning({ id: transactions.id });
          if (inserted) {
            imported += 1;
            keys.add(key);
          } else duplicates += 1;
        }
        await tx
          .update(imports)
          .set({ importedCount: sql`${imports.importedCount} + ${imported}` })
          .where(and(eq(imports.userId, userId), eq(imports.id, importId)));
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'import',
          entityId: importId,
          detail: { imported, duplicates },
          ip: clientIp(c.req.raw.headers),
        });
        return { importId, imported, duplicates };
      }),
    );
    return c.json(importResponseSchema.parse(result), 201);
  });

  app.get('/api/imports', async (c) => {
    const { db, userId } = actor(c);
    const rows = await db.select().from(imports).where(eq(imports.userId, userId)).orderBy(desc(imports.createdAt)).limit(100);
    return c.json(rows.map(importJson));
  });

  app.post('/api/budgets/copy', async (c) => {
    const { db, userId } = actor(c);
    const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
    const input = parseInput(z.object({ from: month, to: month }).strict(), await readJson(c));
    if (input.from === input.to) throw new HttpError(400, 'Choose different months.');
    await write(() => db.transaction(async (tx) => {
      const rows = await tx.select().from(budgets).where(and(eq(budgets.userId, userId), eq(budgets.month, input.from)));
      if (rows.length) await tx.insert(budgets).values(rows.map((r) => ({ id: crypto.randomUUID(), userId, categoryId: r.categoryId, month: input.to, amountPence: r.amountPence }))).onConflictDoNothing();
      await recordAudit(tx, { userId, action: 'bulk_update', entity: 'budget_copy', detail: { count: rows.length } });
    })); return c.json({ saved: true });
  });
  app.get('/api/budgets', async (c) => {
    const { db, userId } = actor(c);
    const month = c.req.query('month');
    const rows = await db
      .select()
      .from(budgets)
      .where(month ? and(eq(budgets.userId, userId), eq(budgets.month, month)) : eq(budgets.userId, userId));
    return c.json(rows.map(budgetJson));
  });

  app.put('/api/budgets', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(budgetInputSchema, await readJson(c));
    await ownedCategory(db, userId, input.categoryId);
    const [row] = await db
      .insert(budgets)
      .values({ id: crypto.randomUUID(), userId, ...input })
      .onConflictDoUpdate({ target: [budgets.userId, budgets.categoryId, budgets.month], set: { amountPence: input.amountPence } })
      .returning();
    return c.json(budgetJson(row!));
  });

  app.delete('/api/budgets/:id', async (c) => {
    const { db, userId } = actor(c);
    const [row] = await db
      .delete(budgets)
      .where(and(eq(budgets.userId, userId), eq(budgets.id, c.req.param('id'))))
      .returning();
    if (!row) throw new HttpError(404, 'Budget not found');
    return c.json({ deleted: true });
  });

  app.get('/api/import-presets', async (c) => {
    const { db, userId } = actor(c);
    const rows = await db.select().from(importPresets).where(eq(importPresets.userId, userId)).orderBy(asc(importPresets.name));
    return c.json(rows.map(presetJson));
  });

  app.post('/api/import-presets', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(importPresetInputSchema, await readJson(c));
    const [row] = await db
      .insert(importPresets)
      .values({ id: crypto.randomUUID(), userId, ...input })
      .onConflictDoUpdate({ target: [importPresets.userId, importPresets.name], set: { source: input.source, mapping: input.mapping } })
      .returning();
    return c.json(presetJson(row!), 201);
  });

  /** Streams every transaction as CSV, a page at a time, so large histories never sit in memory. */
  app.get('/api/export/transactions.csv', (c) => {
    const { db, userId } = actor(c);
    c.set('keepDbOpen', true);
    const encoder = new TextEncoder();
    const pageSize = 1_000;
    let offset = 0;
    let header = true;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const rows = await db
          .select()
          .from(transactions)
          .where(eq(transactions.userId, userId))
          .orderBy(asc(transactions.postedOn), asc(transactions.id))
          .limit(pageSize)
          .offset(offset);
        offset += rows.length;
        const text = toCsv(TRANSACTION_COLUMNS, rows.map(transactionJson));
        controller.enqueue(encoder.encode(header ? text : text.slice(text.indexOf('\n') + 1)));
        header = false;
        if (rows.length < pageSize) controller.close();
      },
    });
    return c.body(stream, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="transactions.csv"',
    });
  });
}

async function ownedCategory(db: Store, userId: string, id: string) {
  const [row] = await db.select({ id: categories.id, kind: categories.kind }).from(categories).where(and(eq(categories.userId, userId), eq(categories.id, id)));
  if (!row) throw new HttpError(404, 'Category not found');
  return row;
}

export async function ownedCategoryIds(db: Store, userId: string, ids: readonly string[]) {
  if (ids.length === 0) return new Set<string>();
  const rows = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.userId, userId), inArray(categories.id, [...ids])));
  return new Set(rows.map((row) => row.id));
}
