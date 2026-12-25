import {
  accounts,
  billAllocations,
  budgets,
  categories,
  categoryRules,
  contributions,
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
