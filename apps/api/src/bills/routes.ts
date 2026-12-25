import {
  accounts,
  balanceSnapshots,
  bills,
  billRevisions,
  billOccurrencesTable,
  billAllocations,
  billAttention,
  categories,
  creditBalanceSnapshots,
  creditCards,
  creditEntries,
  creditStatements,
  goals,
  transactions,
  type FinanceAuthDb,
} from '@finance/db';
import {
  addCalendarDays,
  addCalendarMonths,
  billAllocationSchema,
  billAttentionSchema,
  billConfigSchema,
  billDetailQuerySchema,
  billInputSchema,
  billListQuerySchema,
  billMatches,
  billOccurrences,
  billOccurrencesQuerySchema,
  billOverrideSchema,
  billSchema,
  billRevisionSchema,
  billReminderSettingsSchema,
  billManageInputSchema,
  billQuickInputSchema,
  billCollectionDayInputSchema,
  billWorkspaceSectionValues,
  buildBillDetailResponse,
  buildBillListResponse,
  buildBillOccurrencesResponse,
  calendarDaysBetween,
  parseMultiValue,
  queryRecordFromEntries,
  quickBillConfig,
  billCollectionDay,
  billFromTemplate,
  billCareSchema,
  billsWorkspaceSchema,
  calendarDateSchema,
  creditBalance,
  creditEntryInputSchema,
  londonDate,
  type BillConfig,
  type Bill,
  type BillGraphData,
  type BillSourceNameMap,
  type BillsWorkspace,
} from '@finance/shared';
import { and, asc, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { actor, HttpError, parseBulkItems, parseInput, readJson, write } from '../savings/http';
import {
  creditBalanceSnapshotJson,
  creditCardJson,
  creditEntryJson,
  creditStatementJson,
} from '../credit/rows';

type Store = Pick<FinanceAuthDb, 'select' | 'insert' | 'update' | 'delete'>;
export async function billsBackup(
  db: Pick<FinanceAuthDb, 'select'>,
  userId: string
) {
  const billRows = await db.select().from(bills).where(eq(bills.userId, userId));
  const revisions = await db.select().from(billRevisions).where(eq(billRevisions.userId, userId));
  const overrides = await db
    .select()
    .from(billOccurrencesTable)
    .where(eq(billOccurrencesTable.userId, userId));
  const allocations = await db
    .select()
    .from(billAllocations)
    .where(eq(billAllocations.userId, userId));
  const attention = await db.select().from(billAttention).where(eq(billAttention.userId, userId));
  return {
    bills: billSchema.array().parse(billRows),
    billRevisions: billRevisionSchema.array().parse(revisions),
    billOccurrences: billOverrideSchema.array().parse(overrides),
    billAllocations: billAllocationSchema.array().parse(allocations),
    billAttention: billAttentionSchema.array().parse(attention),
  };
}
export async function loadBillSourceNames(
  db: Pick<FinanceAuthDb, 'select'>,
  userId: string
): Promise<BillSourceNameMap> {
  const [accountRows, cardRows] = await Promise.all([
    db
      .select({ id: accounts.id, name: accounts.name })
      .from(accounts)
      .where(eq(accounts.userId, userId)),
    db
      .select({ id: creditCards.id, name: creditCards.name, issuer: creditCards.issuer })
      .from(creditCards)
      .where(eq(creditCards.userId, userId)),
  ]);
  return {
    accounts: new Map(accountRows.map((a) => [a.id, a.name])),
    cards: new Map(cardRows.map((c) => [c.id, c.name || c.issuer])),
  };
}
function savedToBillGraph(saved: Awaited<ReturnType<typeof billsBackup>>): BillGraphData {
  return {
    bills: saved.bills,
    revisions: saved.billRevisions,
    overrides: saved.billOccurrences,
    allocations: saved.billAllocations,
    attention: saved.billAttention,
  };
}
function readStrictQuery(c: { req: { url: string; queries: (k: string) => string[] | undefined } }) {
  const url = new URL(c.req.url);
  const keys = [...new Set(url.searchParams.keys())];
  return queryRecordFromEntries((k) => c.req.queries(k) ?? [], keys);
}
export async function loadBills(
  db: Store,
  userId: string,
  from = addCalendarDays(londonDate(), -400)
) {
  const saved = await billsBackup(db, userId),
    asOf = londonDate();
  const [cash, card, categoryRows] = await Promise.all([
    db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          gte(transactions.postedOn, from),
          lte(transactions.postedOn, asOf)
        )
      )
      .orderBy(desc(transactions.postedOn), asc(transactions.id))
      .limit(10001),
    db
      .select()
      .from(creditEntries)
      .where(
        and(
          eq(creditEntries.userId, userId),
          gte(creditEntries.postedOn, from),
          lte(creditEntries.postedOn, asOf),
          eq(creditEntries.status, 'posted')
        )
      )
      .orderBy(desc(creditEntries.postedOn), asc(creditEntries.id))
      .limit(10001),
    db.select().from(categories).where(eq(categories.userId, userId)),
  ]);
  // Receipt history remains available even outside the bounded discovery window.
  const cashIds = saved.billAllocations.flatMap((a) =>
    a.transactionId ? [a.transactionId] : []
  );
  const cardIds = saved.billAllocations.flatMap((a) =>
    a.creditEntryId ? [a.creditEntryId] : []
  );
  const [linkedCash, linkedCard] = await Promise.all([
    cashIds.length
      ? db
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              inArray(transactions.id, cashIds),
              lte(transactions.postedOn, asOf)
            )
          )
      : Promise.resolve([]),
    cardIds.length
      ? db
          .select()
          .from(creditEntries)
          .where(
            and(
              eq(creditEntries.userId, userId),
              inArray(creditEntries.id, cardIds),
              lte(creditEntries.postedOn, asOf),
              eq(creditEntries.status, 'posted')
            )
          )
      : Promise.resolve([]),
  ]);
  const cashEvidence = [
    ...new Map(
      [...cash.slice(0, 10000), ...linkedCash].map((r) => [r.id, r])
    ).values(),
  ];
  const cardEvidence = [
    ...new Map(
      [...card.slice(0, 10000), ...linkedCard].map((r) => [r.id, r])
    ).values(),
  ];
  return billsWorkspaceSchema.parse({
    asOf,
    bills: saved.bills,
    revisions: saved.billRevisions,
    overrides: saved.billOccurrences,
    allocations: saved.billAllocations,
    attention: saved.billAttention,
    evidenceTruncated: cash.length > 10000 || card.length > 10000,
    evidence: [
      ...cashEvidence.map((r) => ({
        id: r.id,
        kind: 'account',
        sourceId: r.accountId,
        postedOn: r.postedOn,
        amountPence: -r.amountPence,
        merchant: r.merchant ?? r.description,
        categoryId: r.categoryId,
        provenance: r.source === 'manual' ? 'manual' : 'imported',
        eligible:
          !r.contributionId &&
          (!r.categoryId ||
            categoryRows.find((c) => c.id === r.categoryId)?.kind ===
              'spending'),
      })),
      ...cardEvidence
        .filter((r) =>
          ['purchase', 'refund', 'fee', 'interest'].includes(r.kind)
        )
        .map((r) => ({
          id: r.id,
          kind: 'card',
          sourceId: r.cardId,
          postedOn: r.postedOn,
          amountPence: r.amountPence,
          merchant: r.merchant ?? r.kind,
          categoryId:
            categoryRows.find((c) => c.name === r.category)?.id ?? null,
          provenance: 'card',
          eligible: ['purchase', 'refund', 'fee'].includes(r.kind),
        })),
    ],
  });
}
// Batch confirmation links existing receipts only; it never creates a charge.
async function linkReceipts(
  db: Store,
  userId: string,
  selections: {
    occurrenceId: string;
    evidenceId: string;
    kind: 'account' | 'card';
  }[]
) {
  // Lock all parent commitments in one order before materializing a receipt batch.
  const revisionIds = selections.map((s) =>
    s.occurrenceId.slice(0, s.occurrenceId.lastIndexOf(':'))
  );
  const parents = await db
    .select({ billId: billRevisions.billId })
    .from(billRevisions)
    .where(
      and(
        eq(billRevisions.userId, userId),
        inArray(billRevisions.id, revisionIds)
      )
    );
  for (const id of [...new Set(parents.map((r) => r.billId))].sort())
    await db
      .select()
      .from(bills)
      .where(and(eq(bills.userId, userId), eq(bills.id, id)))
      .for('update');
  for (const item of selections) {
    const row = await occurrence(db, userId, item.occurrenceId);
    await db
      .select()
      .from(billOccurrencesTable)
      .where(
        and(
          eq(billOccurrencesTable.userId, userId),
          eq(billOccurrencesTable.id, row.id)
        )
      )
      .for('update');
    const source = item.kind === 'account' ? transactions : creditEntries;
    await db
      .select()
      .from(source)
      .where(and(eq(source.userId, userId), eq(source.id, item.evidenceId)))
      .for('update');
    const data = await loadBills(db, userId, addCalendarDays(row.dueOn, -31));
    const current = billOccurrences(data, row.dueOn, row.dueOn, data.asOf).find(
      (r) => r.id === row.id
    )!;
    const bill = data.bills.find((b) => b.id === row.billId)!;
    const receipt = data.evidence.find(
      (e) => e.id === item.evidenceId && e.kind === item.kind
    );
    if (
      data.allocations.some(
        (a) =>
          a.occurrenceId === row.id &&
          (item.kind === 'account' ? a.transactionId : a.creditEntryId) ===
            item.evidenceId
      )
    )
      continue;
    const match = billMatches(
      current,
      bill,
      receipt ? [receipt] : [],
      data.allocations
    )[0];
    if (
      !match?.exactAmount ||
      current.config.variable ||
      match.availablePence !== receipt!.amountPence ||
      current.paidPence ||
      ['paid', 'waived', 'skipped'].includes(current.status)
    )
      throw new HttpError(
        409,
        'A selected match changed or needs individual review. Refresh the Review inbox.'
      );
    await db.insert(billAllocations).values({
      id: crypto.randomUUID(),
      userId,
      occurrenceId: row.id,
      transactionId: item.kind === 'account' ? item.evidenceId : null,
      creditEntryId: item.kind === 'card' ? item.evidenceId : null,
      amountPence: receipt!.amountPence,
      kind: 'payment',
    });
    await recordAudit(db, {
      userId,
      action: 'bulk_update',
      entity: 'bill_payment',
      entityId: row.id,
      detail: { amountPence: receipt!.amountPence },
    });
  }
}
async function validateConfig(db: Store, userId: string, config: BillConfig) {
  if (config.categoryId) {
    const [row] = await db
      .select()
      .from(categories)
      .where(
        and(eq(categories.userId, userId), eq(categories.id, config.categoryId))
      );
    if (!row || row.kind !== 'spending')
      throw new HttpError(400, 'Choose a spending category.');
  }
  if (config.source?.kind === 'account') {
    const [row] = await db
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.userId, userId),
          eq(accounts.id, config.source.id),
          isNull(accounts.archivedAt)
        )
      );
    if (
      !row ||
      row.status !== 'active' ||
      row.isIsa ||
      (row.type !== 'current_account' && row.type !== 'easy_access')
    )
      throw new HttpError(
        400,
        'Choose an active non-ISA current or easy-access account.'
      );
  }
  if (config.source?.kind === 'card') {
    const [row] = await db
      .select()
      .from(creditCards)
      .where(
        and(
          eq(creditCards.userId, userId),
          eq(creditCards.id, config.source.id),
          isNull(creditCards.archivedAt)
        )
      );
    if (!row || row.status !== 'active')
      throw new HttpError(400, 'Choose an active card.');
  }
  if (config.reserveAccountId) {
    const [row] = await db
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.userId, userId),
          eq(accounts.id, config.reserveAccountId)
        )
      );
    if (!row || row.isIsa)
      throw new HttpError(400, 'Choose a non-ISA reserve account.');
  }
  if (config.goalId) {
    const [row] = await db
      .select()
      .from(goals)
      .where(and(eq(goals.userId, userId), eq(goals.id, config.goalId)));
    if (!row) throw new HttpError(404, 'Goal not found.');
  }
}
async function occurrence(db: Store, userId: string, occurrenceId: string) {
  const split = occurrenceId.lastIndexOf(':'),
    revisionId = occurrenceId.slice(0, split),
    ordinal = Number(occurrenceId.slice(split + 1));
  if (
    split < 1 ||
    !Number.isSafeInteger(ordinal) ||
    ordinal < 0 ||
    ordinal > 3_000_000
  )
    throw new HttpError(400, 'Invalid occurrence.');
  const [revision] = await db
    .select()
    .from(billRevisions)
    .where(
      and(eq(billRevisions.userId, userId), eq(billRevisions.id, revisionId))
    );
  if (!revision) throw new HttpError(404, 'Bill not found.');
  // Serialize materialization/receipt writes with bill-wide schedule edits.
  await db
    .select()
    .from(bills)
    .where(and(eq(bills.userId, userId), eq(bills.id, revision.billId)))
    .for('update');
  const saved = await billsBackup(db, userId);
  const data = billsWorkspaceSchema.parse({
    asOf: londonDate(),
    bills: saved.bills,
    revisions: saved.billRevisions,
    overrides: saved.billOccurrences,
    allocations: saved.billAllocations,
    attention: saved.billAttention,
    evidence: [],
    evidenceTruncated: false,
  });
  // Locate the ordinal directly, then verify it is still an applicable obligation.
  const c = billConfigSchema.parse(revision.config);
  let date =
    c.frequency === 'dates'
      ? [...c.dates].sort((a, b) => a.dueOn.localeCompare(b.dueOn))[ordinal]
          ?.dueOn
      : c.frequency === 'days' || c.frequency === 'weeks'
      ? addCalendarDays(
          c.anchorOn,
          ordinal * c.interval * (c.frequency === 'weeks' ? 7 : 1)
        )
      : c.anchorOn;
  if (c.frequency === 'months' || c.frequency === 'years') {
    const { addCalendarMonths, daysInCalendarMonth } = await import(
      '@finance/shared'
    );
    date = addCalendarMonths(
      c.anchorOn,
      ordinal * c.interval * (c.frequency === 'years' ? 12 : 1)
    );
    if (c.monthEnd) date = `${date.slice(0, 7)}-${daysInCalendarMonth(date)}`;
    else if (c.collectionDay)
      date = `${date.slice(0, 7)}-${String(
        Math.min(c.collectionDay, daysInCalendarMonth(date))
      ).padStart(2, '0')}`;
  }
  if (!date || date > addCalendarDays(londonDate(), 740) || date < '1900-01-01')
    throw new HttpError(400, 'Invalid occurrence date.');
  const override = saved.billOccurrences.find((r) => r.id === occurrenceId);
  const selected = billOccurrences(
    data,
    override?.dueOn ?? date,
    override?.dueOn ?? date,
    londonDate()
  ).find((r) => r.id === occurrenceId);
  if (!selected)
    throw new HttpError(
      409,
      'This occurrence changed. Refresh the bills page.'
    );
  const row = billOverrideSchema.parse({
    id: occurrenceId,
    userId,
    billId: revision.billId,
    revisionId,
    ordinal,
    originalOn: date,
    dueOn: selected.dueOn,
    amountPence: selected.amountPence,
    disposition: 'normal',
    settled: false,
    note: null,
    ...override,
  });
  await db.insert(billOccurrencesTable).values(row).onConflictDoNothing();
  return row;
}
async function lockedBill(
  db: Store,
  userId: string,
  id: string,
  version: number
) {
  const [bill] = await db
    .select()
    .from(bills)
    .where(and(eq(bills.userId, userId), eq(bills.id, id)))
    .for('update');
  if (!bill) throw new HttpError(404, 'Bill not found.');
  if (bill.version !== version)
    throw new HttpError(409, 'This bill changed. Refresh before saving.');
  return billSchema.parse(bill);
}
async function latestConfig(db: Store, userId: string, billId: string) {
  const [revision] = await db
    .select()
    .from(billRevisions)
    .where(
      and(eq(billRevisions.userId, userId), eq(billRevisions.billId, billId))
    )
    .orderBy(desc(billRevisions.effectiveFrom))
    .limit(1);
  if (!revision) throw new HttpError(404, 'Bill schedule not found.');
  return billConfigSchema.parse(revision.config);
}
async function newBillRevision(
  db: Store,
  userId: string,
  bill: Bill,
  effectiveFrom: string,
  config: BillConfig
) {
  if (bill.archivedAt || config.template)
    throw new HttpError(409, 'Choose an active commitment.');
  const revisions = await db
    .select()
    .from(billRevisions)
    .where(
      and(eq(billRevisions.userId, userId), eq(billRevisions.billId, bill.id))
    );
  const saved = await db
    .select()
    .from(billOccurrencesTable)
    .where(
      and(
        eq(billOccurrencesTable.userId, userId),
        eq(billOccurrencesTable.billId, bill.id),
        gte(billOccurrencesTable.originalOn, effectiveFrom)
      )
    );
  if (
    effectiveFrom < londonDate() ||
    revisions.some((r) => r.effectiveFrom >= effectiveFrom) ||
    saved.length
  )
    throw new HttpError(
      409,
      'Choose a date after existing revisions and saved future collections.'
    );
  await validateConfig(db, userId, config);
  await db.insert(billRevisions).values({
    id: crypto.randomUUID(),
    userId,
    billId: bill.id,
    effectiveFrom,
    config,
  });
  await db
    .update(bills)
    .set({ version: bill.version + 1 })
    .where(and(eq(bills.userId, userId), eq(bills.id, bill.id)));
  await recordAudit(db, {
    userId,
    action: 'bulk_update',
    entity: 'bill',
    entityId: bill.id,
    detail: { count: 1 },
  });
}
export function registerBillRoutes(app: Hono<ApiEnv>) {
  app.post('/api/bills/collection-days', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(billCollectionDayInputSchema, await readJson(c));
    await write(() =>
      db.transaction(async (tx) => {
        for (const item of [...input.items].sort((a, b) =>
          a.id.localeCompare(b.id)
        )) {
          const bill = await lockedBill(tx, userId, item.id, item.version);
          const config = await latestConfig(tx, userId, bill.id);
          if (
            config.template ||
            config.frequency !== 'months' ||
            config.cancellation === 'confirmed'
          )
            throw new HttpError(400, 'Select active monthly commitments.');
          await newBillRevision(
            tx,
            userId,
            bill,
            input.effectiveFrom,
            billCollectionDay(config, input.day)
          );
        }
      })
    );
    return c.json({ saved: true });
  });
  app.put('/api/bills/:id/manage', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(billManageInputSchema, await readJson(c));
    if (
      [
        input.care.requestedOn,
        input.care.confirmedOn,
        input.care.reviewedOn,
      ].some((d) => d && d > londonDate())
    )
      throw new HttpError(
        400,
        'Record requests, confirmations and reviews only after they happen.'
      );
    await write(() =>
      db.transaction(async (tx) => {
        const bill = await lockedBill(
          tx,
          userId,
          c.req.param('id'),
          input.version
        );
        if (
          bill.archivedAt ||
          (await latestConfig(tx, userId, bill.id)).template
        )
          throw new HttpError(409, 'Choose an active commitment.');
        const revisions = await tx
          .select()
          .from(billRevisions)
          .where(
            and(
              eq(billRevisions.userId, userId),
              eq(billRevisions.billId, bill.id)
            )
          );
        // Bill-wide management status, not a new price/schedule revision. Materialized receipts survive.
        for (const revision of revisions) {
          const config = parseInput(billConfigSchema, {
            ...revision.config,
            care: input.care,
            cancellation: input.cancellation,
            cancellationOn: input.cancellationOn,
          });
          await tx
            .update(billRevisions)
            .set({ config })
            .where(
              and(
                eq(billRevisions.userId, userId),
                eq(billRevisions.id, revision.id)
              )
            );
        }
        await tx
          .update(bills)
          .set({ version: bill.version + 1 })
          .where(and(eq(bills.userId, userId), eq(bills.id, bill.id)));
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill_management',
          entityId: bill.id,
          detail: { count: 1 },
        });
      })
    );
    return c.json({ saved: true });
  });
  app.post('/api/bills/:id/quick', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(billQuickInputSchema, await readJson(c));
    await write(() =>
      db.transaction(async (tx) => {
        const bill = await lockedBill(
          tx,
          userId,
          c.req.param('id'),
          input.version
        );
        const config = await latestConfig(tx, userId, bill.id);
        if (bill.archivedAt || config.template)
          throw new HttpError(409, 'Choose an active commitment.');
        if (input.action === 'skip') {
          if (!input.occurrenceId)
            throw new HttpError(400, 'Choose the next collection.');
          const row = await occurrence(tx, userId, input.occurrenceId);
          if (row.billId !== bill.id || row.dueOn < londonDate())
            throw new HttpError(
              400,
              'Choose an upcoming collection for this bill.'
            );
          const payments = await tx
            .select()
            .from(billAllocations)
            .where(
              and(
                eq(billAllocations.userId, userId),
                eq(billAllocations.occurrenceId, row.id),
                eq(billAllocations.kind, 'payment')
              )
            );
          if (payments.length || row.settled)
            throw new HttpError(
              409,
              'A collection with receipts cannot be skipped. Correct it in history.'
            );
          await tx
            .update(billOccurrencesTable)
            .set({ disposition: 'skipped' })
            .where(
              and(
                eq(billOccurrencesTable.userId, userId),
                eq(billOccurrencesTable.id, row.id)
              )
            );
          await tx
            .update(bills)
            .set({ version: bill.version + 1 })
            .where(and(eq(bills.userId, userId), eq(bills.id, bill.id)));
          await recordAudit(tx, {
            userId,
            action: 'bulk_update',
            entity: 'bill_occurrence',
            entityId: row.id,
            detail: { count: 1 },
          });
        } else {
          let next: BillConfig;
          try {
            next = quickBillConfig(config, input);
          } catch (e) {
            throw new HttpError(
              400,
              e instanceof Error ? e.message : 'Check the quick action.'
            );
          }
          await newBillRevision(tx, userId, bill, input.effectiveFrom, next);
          if (
            config.care.reviewOn &&
            config.care.reviewOn <= londonDate() &&
            config.care.reviewEveryMonths
          ) {
            const care = billCareSchema.parse({
              ...config.care,
              reviewedOn: londonDate(),
              reviewOn: addCalendarMonths(
                londonDate(),
                config.care.reviewEveryMonths
              ),
            });
            const revisions = await tx
              .select()
              .from(billRevisions)
              .where(
                and(
                  eq(billRevisions.userId, userId),
                  eq(billRevisions.billId, bill.id)
                )
              );
            for (const revision of revisions)
              await tx
                .update(billRevisions)
                .set({
                  config: billConfigSchema.parse({ ...revision.config, care }),
                })
                .where(
                  and(
                    eq(billRevisions.userId, userId),
                    eq(billRevisions.id, revision.id)
                  )
                );
          }
        }
      })
    );
    return c.json({ saved: true });
  });
  app.post('/api/bills/:id/template', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(
        z
          .object({
            version: z.number().int().positive(),
            name: billInputSchema.shape.name,
          })
          .strict(),
        await readJson(c)
      );
    const id = crypto.randomUUID();
    await write(() =>
      db.transaction(async (tx) => {
        const source = await lockedBill(
          tx,
          userId,
          c.req.param('id'),
          input.version
        );
        const config = billFromTemplate(
          await latestConfig(tx, userId, source.id),
          londonDate(),
          true
        );
        await validateConfig(tx, userId, config);
        await tx
          .insert(bills)
          .values({ id, userId, name: input.name, type: source.type });
        await tx.insert(billRevisions).values({
          id: crypto.randomUUID(),
          userId,
          billId: id,
          effectiveFrom: londonDate(),
          config,
        });
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill_template',
          entityId: id,
          detail: { count: 1 },
        });
      })
    );
    return c.json({ id }, 201);
  });
  app.put('/api/bills/:id/template', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(
        z
          .object({
            ...billInputSchema.shape,
            version: z.number().int().positive(),
          })
          .strict(),
        await readJson(c)
      );
    await write(() =>
      db.transaction(async (tx) => {
        const bill = await lockedBill(
          tx,
          userId,
          c.req.param('id'),
          input.version
        );
        if (
          bill.archivedAt ||
          !(await latestConfig(tx, userId, bill.id)).template ||
          !input.config.template
        )
          throw new HttpError(400, 'Choose an active saved template.');
        await validateConfig(tx, userId, input.config);
        await tx
          .update(bills)
          .set({
            name: input.name,
            type: input.type,
            version: bill.version + 1,
          })
          .where(and(eq(bills.userId, userId), eq(bills.id, bill.id)));
        await tx
          .update(billRevisions)
          .set({ config: input.config })
          .where(
            and(
              eq(billRevisions.userId, userId),
              eq(billRevisions.billId, bill.id)
            )
          );
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill_template',
          entityId: bill.id,
          detail: { count: 1 },
        });
      })
    );
    return c.json({ saved: true });
  });
  app.post('/api/bills/matches', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(
      z
        .object({
          selections: z
            .array(
              z
                .object({
                  occurrenceId: z.string().min(1).max(200),
                  evidenceId: z.string().min(1).max(200),
                  kind: z.enum(['account', 'card']),
                })
                .strict()
            )
            .min(1)
            .max(100),
        })
        .strict(),
      await readJson(c)
    );
    await write(() =>
      db.transaction((tx) => linkReceipts(tx, userId, input.selections))
    );
    return c.json({ saved: true });
  });
  app.post('/api/bills/reconcile', async (c) => {
    const { db, userId } = actor(c);
    const linked = await write(() =>
      db.transaction(async (tx) => {
        const data = await loadBills(tx, userId),
          today = londonDate();
        if (data.evidenceTruncated) return 0;
        const rows = billOccurrences(
          data,
          addCalendarDays(today, -31),
          addCalendarDays(today, 31),
          today
        ).filter((r) => !['paid', 'waived', 'skipped'].includes(r.status));
        const matches = rows.map((row) => ({
          row,
          matches: billMatches(
            row,
            data.bills.find((b) => b.id === row.billId)!,
            data.evidence,
            data.allocations
          ),
        }));
        const selections = matches
          .flatMap(({ row, matches: found }) => {
            const one = found[0];
            if (
              !row.config.autoMatch ||
              !row.config.source ||
              row.config.variable ||
              row.amountPence == null ||
              row.paidPence ||
              found.length !== 1 ||
              !one?.exactAmount ||
              one.availablePence !== one.evidence.amountPence ||
              matches.filter((m) =>
                m.matches.some(
                  (e) =>
                    e.evidence.id === one.evidence.id &&
                    e.evidence.kind === one.evidence.kind
                )
              ).length !== 1
            )
              return [];
            return [
              {
                occurrenceId: row.id,
                evidenceId: one.evidence.id,
                kind: one.evidence.kind,
              },
            ];
          })
          .slice(0, 100);
        await linkReceipts(tx, userId, selections);
        return selections.length;
      })
    );
    return c.json({ saved: true, linked });
  });
  app.post('/api/bills/bulk', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(
      z
        .object({
          items: z
            .array(
              z
                .object({
                  id: z.string().min(1),
                  version: z.number().int().positive(),
                })
                .strict()
            )
            .min(1)
            .max(100),
          effectiveFrom: calendarDateSchema,
          patch: z
            .object({
              categoryId: z.string().nullable().optional(),
              source: z
                .object({ kind: z.enum(['account', 'card']), id: z.string() })
                .nullable()
                .optional(),
              essential: z.boolean().optional(),
              pauseFrom: calendarDateSchema.nullable().optional(),
              pauseUntil: calendarDateSchema.nullable().optional(),
            })
            .strict(),
          archived: z.boolean().optional(),
        })
        .strict(),
      await readJson(c)
    );
    if (new Set(input.items.map((i) => i.id)).size !== input.items.length)
      throw new HttpError(400, 'Select each bill once.');
    await write(() =>
      db.transaction(async (tx) => {
        for (const item of [...input.items].sort((a, b) =>
          a.id.localeCompare(b.id)
        )) {
          const [bill] = await tx
            .select()
            .from(bills)
            .where(and(eq(bills.userId, userId), eq(bills.id, item.id)))
            .for('update');
          if (!bill || bill.version !== item.version)
            throw new HttpError(
              409,
              'A selected bill changed. Refresh before applying this batch.'
            );
          if (input.archived !== undefined)
            await tx
              .update(bills)
              .set({
                archivedAt: input.archived ? new Date().toISOString() : null,
                version: bill.version + 1,
              })
              .where(and(eq(bills.userId, userId), eq(bills.id, bill.id)));
          else {
            const [last] = await tx
              .select()
              .from(billRevisions)
              .where(
                and(
                  eq(billRevisions.userId, userId),
                  eq(billRevisions.billId, bill.id)
                )
              )
              .orderBy(desc(billRevisions.effectiveFrom))
              .limit(1);
            if (last && billConfigSchema.parse(last.config).template)
              throw new HttpError(
                400,
                'Edit templates separately from commitment schedules.'
              );
            const overrides = await tx
              .select()
              .from(billOccurrencesTable)
              .where(
                and(
                  eq(billOccurrencesTable.userId, userId),
                  eq(billOccurrencesTable.billId, bill.id),
                  gte(billOccurrencesTable.originalOn, input.effectiveFrom)
                )
              );
            if (
              !last ||
              last.effectiveFrom >= input.effectiveFrom ||
              overrides.length
            )
              throw new HttpError(
                409,
                'Choose a date after every selected bill’s last revision and saved future occurrences.'
              );
            const config = billConfigSchema.parse({
              ...last.config,
              ...input.patch,
            });
            await validateConfig(tx, userId, config);
            await tx.insert(billRevisions).values({
              id: crypto.randomUUID(),
              userId,
              billId: bill.id,
              effectiveFrom: input.effectiveFrom,
              config,
            });
            await tx
              .update(bills)
              .set({ version: bill.version + 1 })
              .where(and(eq(bills.userId, userId), eq(bills.id, bill.id)));
          }
        }
        await recordAudit(tx, {
          userId,
          action:
            input.archived === true
              ? 'delete'
              : input.archived === false
              ? 'restore'
              : 'bulk_update',
          entity: 'bills',
          detail: {
            ids: input.items.map((i) => i.id),
            count: input.items.length,
          },
        });
      })
    );
    return c.json({ saved: true });
  });
  app.get('/api/bills/occurrences', async (c) => {
    const { db, userId } = actor(c);
    const raw = readStrictQuery(c);
    const [saved, names] = await Promise.all([
      billsBackup(db, userId),
      loadBillSourceNames(db, userId),
    ]);
    const result = buildBillOccurrencesResponse(savedToBillGraph(saved), raw, names);
    if (!result.ok) throw new HttpError(400, result.error, result.issues);
    return c.json(result.data);
  });
  app.get('/api/bills/occurrences/duplicates', async (c) => {
    const { db, userId } = actor(c);
    const from = c.req.query('from') ?? addCalendarDays(londonDate(), -90);
    const to = c.req.query('to') ?? addCalendarDays(londonDate(), 90);
    parseInput(calendarDateSchema, from);
    parseInput(calendarDateSchema, to);
    const windowDaysRaw = c.req.query('windowDays');
    const windowDays = windowDaysRaw !== undefined ? Number(windowDaysRaw) : 1;
    if (!Number.isInteger(windowDays) || windowDays < 0 || windowDays > 14)
      throw new HttpError(400, 'windowDays must be an integer between 0 and 14.');
    const saved = await billsBackup(db, userId);
    const generated = billOccurrences(savedToBillGraph(saved), from, to, londonDate());
    const byBill = new Map<string, typeof generated>();
    for (const row of generated) {
      const list = byBill.get(row.billId) ?? [];
      list.push(row);
      byBill.set(row.billId, list);
    }
    const allocCount = new Map<string, number>();
    for (const a of saved.billAllocations) {
      allocCount.set(a.occurrenceId, (allocCount.get(a.occurrenceId) ?? 0) + 1);
    }
    const billNames = new Map(saved.bills.map((b) => [b.id, b.name]));
    const groups: Array<{
      billId: string;
      billName: string;
      occurrences: Array<{
        id: string;
        revisionId: string;
        dueOn: string;
        amountPence: number | null;
        status: string;
        allocationCount: number;
      }>;
    }> = [];
    for (const [billId, rows] of byBill.entries()) {
      const sorted = [...rows].sort(
        (a, b) => a.dueOn.localeCompare(b.dueOn) || a.id.localeCompare(b.id)
      );
      let cluster: typeof sorted = [];
      const flush = () => {
        if (cluster.length >= 2 && new Set(cluster.map((r) => r.revisionId)).size > 1) {
          groups.push({
            billId,
            billName: billNames.get(billId) ?? billId,
            occurrences: cluster.map((r) => ({
              id: r.id,
              revisionId: r.revisionId,
              dueOn: r.dueOn,
              amountPence: r.amountPence,
              status: r.status,
              allocationCount: allocCount.get(r.id) ?? 0,
            })),
          });
        }
        cluster = [];
      };
      for (const row of sorted) {
        if (cluster.length === 0) {
          cluster.push(row);
          continue;
        }
        const prev = cluster.at(-1)!;
        if (Math.abs(calendarDaysBetween(prev.dueOn, row.dueOn)) <= windowDays) {
          cluster.push(row);
        } else {
          flush();
          cluster.push(row);
        }
      }
      flush();
    }
    return c.json({ from, to, windowDays, count: groups.length, groups });
  });
  app.post('/api/bills/occurrences/duplicates/resolve', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(
      z
        .object({
          keepId: z.string().min(1),
          removeIds: z.array(z.string().min(1)).min(1).max(50),
          dryRun: z.boolean().default(false),
        })
        .strict(),
      await readJson(c)
    );
    const removeIds = [...new Set(input.removeIds)];
    if (removeIds.includes(input.keepId))
      throw new HttpError(400, 'keepId cannot also be in removeIds.');
    const outcome = await write(() =>
      db.transaction(async (tx) => {
        const keepRow = await occurrence(tx, userId, input.keepId);
        const removedRows = [];
        for (const remId of removeIds) {
          const row = await occurrence(tx, userId, remId);
          if (row.billId !== keepRow.billId)
            throw new HttpError(400, 'All occurrences must belong to the same bill.');
          removedRows.push(row);
        }
        const movedAllocations = await tx
          .select({ id: billAllocations.id, occurrenceId: billAllocations.occurrenceId })
          .from(billAllocations)
          .where(and(eq(billAllocations.userId, userId), inArray(billAllocations.occurrenceId, removeIds)));
        if (!input.dryRun) {
          if (movedAllocations.length > 0) {
            await tx
              .update(billAllocations)
              .set({ occurrenceId: keepRow.id })
              .where(
                and(
                  eq(billAllocations.userId, userId),
                  inArray(
                    billAllocations.id,
                    movedAllocations.map((a) => a.id)
                  )
                )
              );
          }
          await tx
            .update(billOccurrencesTable)
            .set({ disposition: 'superseded', settled: false })
            .where(
              and(eq(billOccurrencesTable.userId, userId), inArray(billOccurrencesTable.id, removeIds))
            );
          await recordAudit(tx, {
            userId,
            action: 'bulk_update',
            entity: 'bill_occurrence',
            entityId: keepRow.id,
            detail: { operation: 'resolve_duplicates', removeIds, movedAllocations: movedAllocations.length },
          });
        }
        return {
          dryRun: input.dryRun,
          keepId: keepRow.id,
          removedIds: removeIds,
          movedAllocationIds: movedAllocations.map((a) => a.id),
        };
      })
    );
    return c.json(outcome);
  });
  app.post('/api/bills/occurrences/pay/bulk', async (c) => {
    const { db, userId } = actor(c);
    const raw = await readJson(c);
    const isArray = Array.isArray(raw);
    const envelope = isArray
      ? { items: raw }
      : raw !== null && typeof raw === 'object'
      ? (raw as Record<string, unknown>)
      : { items: parseBulkItems(raw, ['items']) };
    const bulkInput = parseInput(
      z
        .object({
          dryRun: z.boolean().default(false),
          atomic: z.boolean().default(false),
          reconcileOnly: z.boolean().optional(),
          items: z
            .array(
              z
                .object({
                  occurrenceId: z.string().min(1),
                  action: z.enum(['pay', 'skip', 'unskip', 'waive']).default('pay'),
                  note: z.string().max(1000).nullable().optional(),
                  requestId: z.string().uuid().optional(),
                  kind: z.enum(['payment', 'refund', 'reimbursement']).default('payment'),
                  amountPence: z.number().int().positive().max(2147483647).optional(),
                  paidOn: calendarDateSchema.optional(),
                  source: z
                    .object({
                      kind: z.enum(['account', 'card']),
                      id: z.string().min(1),
                    })
                    .optional(),
                  evidenceId: z.string().min(1).nullable().optional(),
                  fullSettlement: z.boolean().default(true),
                  reconcileOnly: z.boolean().optional(),
                  skipLedgerEntry: z.boolean().optional(),
                })
                .strict()
            )
            .min(1)
            .max(200),
        })
        .strict(),
      envelope
    );

    const runOne = async (
      tx: Store,
      item: (typeof bulkInput.items)[number]
    ): Promise<{
      occurrenceId: string;
      ok: boolean;
      status: number;
      error?: string;
      ledgerEntryCreated?: boolean;
      reason?: string;
      balanceBeforePence?: number | null;
      balanceAfterPence?: number | null;
    }> => {
      try {
        if (item.action === 'skip' || item.action === 'unskip' || item.action === 'waive') {
          const row = await occurrence(tx, userId, item.occurrenceId);
          const disposition =
            item.action === 'skip' ? 'skipped' : item.action === 'waive' ? 'waived' : 'normal';
          if (!bulkInput.dryRun) {
            await tx
              .update(billOccurrencesTable)
              .set({
                disposition,
                ...(item.note !== undefined ? { note: item.note } : {}),
              })
              .where(
                and(eq(billOccurrencesTable.userId, userId), eq(billOccurrencesTable.id, row.id))
              );
          }
          return { occurrenceId: item.occurrenceId, ok: true, status: 200 };
        }
        if (!item.requestId || !item.amountPence || !item.paidOn || !item.source) {
          throw new HttpError(
            400,
            'Pay items require requestId, amountPence, paidOn, and source.'
          );
        }
        const paid = await executeOccurrencePay(tx, userId, item.occurrenceId, {
          requestId: item.requestId,
          kind: item.kind,
          amountPence: item.amountPence,
          paidOn: item.paidOn,
          source: item.source,
          evidenceId: item.evidenceId ?? null,
          fullSettlement: item.fullSettlement,
          reconcileOnly: item.reconcileOnly ?? item.skipLedgerEntry ?? bulkInput.reconcileOnly,
          dryRun: bulkInput.dryRun,
        });
        return {
          occurrenceId: item.occurrenceId,
          ok: true,
          status: 200,
          ledgerEntryCreated: paid.ledgerEntryCreated,
          ...(paid.reason ? { reason: paid.reason } : {}),
          balanceBeforePence: paid.balanceBeforePence,
          balanceAfterPence: paid.balanceAfterPence,
        };
      } catch (err) {
        if (bulkInput.atomic) throw err;
        const status = err instanceof HttpError ? err.status : 500;
        const message = err instanceof Error ? err.message : 'Unexpected error';
        return { occurrenceId: item.occurrenceId, ok: false, status, error: message };
      }
    };

    const results: Array<{
      occurrenceId: string;
      ok: boolean;
      status: number;
      error?: string;
      ledgerEntryCreated?: boolean;
      reason?: string;
      balanceBeforePence?: number | null;
      balanceAfterPence?: number | null;
    }> = [];

    if (bulkInput.atomic) {
      await write(() =>
        db.transaction(async (tx) => {
          for (const item of bulkInput.items) {
            results.push(await runOne(tx, item));
          }
          if (!bulkInput.dryRun) {
            await recordAudit(tx, {
              userId,
              action: 'bulk_update',
              entity: 'bill_payment',
              detail: { operation: 'bulk_confirm', count: bulkInput.items.length, atomic: true },
            });
          }
        })
      );
    } else {
      for (const item of bulkInput.items) {
        const res = await db.transaction(async (tx) => runOne(tx, item));
        results.push(res);
      }
    }
    const okCount = results.filter((r) => r.ok).length;
    const failedCount = results.length - okCount;
    return c.json({
      dryRun: bulkInput.dryRun,
      results,
      summary: { ok: okCount, failed: failedCount },
    });
  });
  app.get('/api/bills/list', async (c) => {
    const { db, userId } = actor(c);
    const raw = readStrictQuery(c);
    const [saved, names] = await Promise.all([
      billsBackup(db, userId),
      loadBillSourceNames(db, userId),
    ]);
    const result = buildBillListResponse(savedToBillGraph(saved), raw, names);
    if (!result.ok) throw new HttpError(400, result.error, result.issues);
    return c.json(result.data);
  });
  app.get('/api/bills', async (c) => {
    const { db, userId } = actor(c);
    const from = c.req.query('from');
    if (from) parseInput(calendarDateSchema, from);
    const includeRaw = c.req.queries('include') ?? [];
    const excludeRaw = c.req.queries('exclude') ?? [];
    const includeList = parseMultiValue(includeRaw);
    const excludeList = parseMultiValue(excludeRaw);
    if (includeList.length > 0 && excludeList.length > 0) {
      throw new HttpError(400, 'Invalid input', {
        formErrors: ['Cannot pass both include and exclude.'],
        fieldErrors: {},
      });
    }
    const allowed = new Set<string>(billWorkspaceSectionValues);
    for (const s of [...includeList, ...excludeList]) {
      if (!allowed.has(s)) {
        throw new HttpError(400, 'Invalid input', {
          formErrors: [
            `Unknown section "${s}". Allowed: ${billWorkspaceSectionValues.join(', ')}.`,
          ],
          fieldErrors: {},
        });
      }
    }
    const workspace = await loadBills(db, userId, from);
    if (includeList.length === 0 && excludeList.length === 0) {
      return c.json(workspace);
    }
    const selected =
      includeList.length > 0
        ? billWorkspaceSectionValues.filter((s) => includeList.includes(s))
        : billWorkspaceSectionValues.filter((s) => !excludeList.includes(s));
    const out: Record<string, unknown> = {
      asOf: workspace.asOf,
      sections: selected,
    };
    for (const section of selected) {
      out[section] = workspace[section];
      if (section === 'evidence') {
        out.evidenceTruncated = workspace.evidenceTruncated;
      }
    }
    return c.json(out);
  });
  app.get('/api/bills/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const raw = readStrictQuery(c);
    const parsedQuery = parseInput(billDetailQuerySchema, raw);
    const [saved, names] = await Promise.all([
      billsBackup(db, userId),
      loadBillSourceNames(db, userId),
    ]);
    let evidence: BillsWorkspace['evidence'] | undefined;
    let evidenceTruncated = false;
    if (parsedQuery.includeEvidence) {
      const ws = await loadBills(db, userId, parsedQuery.from);
      const billRevIds = new Set(
        saved.billRevisions.filter((r) => r.billId === id).map((r) => r.id)
      );
      const billOverrideIds = new Set(
        saved.billOccurrences.filter((o) => o.billId === id).map((o) => o.id)
      );
      const billAllocIds = new Set(
        saved.billAllocations
          .filter((a) => {
            if (billOverrideIds.has(a.occurrenceId)) return true;
            const sep = a.occurrenceId.lastIndexOf(':');
            return sep > 0 && billRevIds.has(a.occurrenceId.slice(0, sep));
          })
          .flatMap((a) => [a.transactionId, a.creditEntryId].filter(Boolean))
      );
      const filteredEv = ws.evidence.filter((e) => billAllocIds.has(e.id) || e.eligible);
      evidenceTruncated = filteredEv.length > 500 || ws.evidenceTruncated;
      evidence = filteredEv.slice(0, 500);
    }
    const result = buildBillDetailResponse(
      savedToBillGraph(saved),
      id,
      raw,
      names,
      evidence,
      evidenceTruncated
    );
    if (result === null) throw new HttpError(404, 'Bill not found.');
    if (!result.ok) throw new HttpError(400, result.error, result.issues);
    return c.json(result.data);
  });
  app.post('/api/bills', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(billInputSchema, await readJson(c));
    const id = crypto.randomUUID();
    await write(() =>
      db.transaction(async (tx) => {
        await validateConfig(tx, userId, input.config);
        await tx
          .insert(bills)
          .values({ id, userId, name: input.name, type: input.type });
        await tx.insert(billRevisions).values({
          id: crypto.randomUUID(),
          userId,
          billId: id,
          effectiveFrom:
            input.config.anchorOn < londonDate()
              ? input.config.anchorOn
              : londonDate(),
          config: input.config,
        });
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill',
          entityId: id,
          detail: { count: 1 },
        });
      })
    );
    return c.json({ id }, 201);
  });
  app.get('/api/bills/:id/revisions', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const [bill] = await db
      .select()
      .from(bills)
      .where(and(eq(bills.userId, userId), eq(bills.id, id)));
    if (!bill) throw new HttpError(404, 'Bill not found.');
    const revs = await db
      .select()
      .from(billRevisions)
      .where(and(eq(billRevisions.userId, userId), eq(billRevisions.billId, id)))
      .orderBy(asc(billRevisions.effectiveFrom));
    const occs = await db
      .select({ id: billOccurrencesTable.id, revisionId: billOccurrencesTable.revisionId })
      .from(billOccurrencesTable)
      .where(and(eq(billOccurrencesTable.userId, userId), eq(billOccurrencesTable.billId, id)));
    const countByRev = new Map<string, number>();
    for (const o of occs) countByRev.set(o.revisionId, (countByRev.get(o.revisionId) ?? 0) + 1);
    return c.json({
      billId: bill.id,
      version: bill.version,
      revisions: revs.map((r) => {
        const cfg = billConfigSchema.parse(r.config);
        return {
          id: r.id,
          effectiveFrom: r.effectiveFrom,
          materialisedOccurrences: countByRev.get(r.id) ?? 0,
          summary: {
            frequency: cfg.frequency,
            interval: cfg.interval,
            anchorOn: cfg.anchorOn,
            endOn: cfg.endOn,
            amountPence: cfg.amountPence,
            source: cfg.source,
            categoryId: cfg.categoryId,
            essential: cfg.essential,
            method: cfg.method,
          },
        };
      }),
    });
  });
  app.delete('/api/bills/:id/revisions/:revisionId', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const revisionId = c.req.param('revisionId');
    await write(() =>
      db.transaction(async (tx) => {
        const [bill] = await tx
          .select()
          .from(bills)
          .where(and(eq(bills.userId, userId), eq(bills.id, id)))
          .for('update');
        if (!bill) throw new HttpError(404, 'Bill not found.');
        const revs = await tx
          .select({ id: billRevisions.id })
          .from(billRevisions)
          .where(and(eq(billRevisions.userId, userId), eq(billRevisions.billId, id)));
        if (!revs.some((r) => r.id === revisionId)) throw new HttpError(404, 'Revision not found.');
        if (revs.length <= 1)
          throw new HttpError(409, 'Cannot delete the only revision of a bill.');
        const occs = await tx
          .select({ id: billOccurrencesTable.id })
          .from(billOccurrencesTable)
          .where(
            and(
              eq(billOccurrencesTable.userId, userId),
              eq(billOccurrencesTable.billId, id),
              eq(billOccurrencesTable.revisionId, revisionId)
            )
          );
        if (occs.length > 0) {
          const allocs = await tx
            .select({ id: billAllocations.id, occurrenceId: billAllocations.occurrenceId })
            .from(billAllocations)
            .where(
              and(
                eq(billAllocations.userId, userId),
                inArray(
                  billAllocations.occurrenceId,
                  occs.map((o) => o.id)
                )
              )
            );
          if (allocs.length > 0) {
            throw new HttpError(
              409,
              'Cannot delete a revision that has linked payment allocations.',
              { allocationIds: allocs.map((a) => a.id) }
            );
          }
        }
        await tx
          .delete(billRevisions)
          .where(and(eq(billRevisions.userId, userId), eq(billRevisions.id, revisionId)));
        await recordAudit(tx, {
          userId,
          action: 'delete',
          entity: 'bill_revision',
          entityId: revisionId,
          detail: { billId: id },
        });
      })
    );
    return c.json({ deleted: true, revisionId });
  });
  app.patch('/api/bills/:id/metadata', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const rawBody = await readJson(c);
    if (rawBody !== null && typeof rawBody === 'object' && !Array.isArray(rawBody)) {
      const scheduleKeys = [
        'anchorOn',
        'frequency',
        'interval',
        'amountPence',
        'priceStages',
        'endOn',
        'dates',
      ].filter((k) => k in (rawBody as Record<string, unknown>));
      if (scheduleKeys.length > 0) {
        throw new HttpError(
          400,
          `Schedule and amount fields (${scheduleKeys.join(', ')}) cannot be updated in place. Use PATCH /api/bills/${id} instead.`
        );
      }
    }
    const input = parseInput(
      z
        .object({
          version: z.number().int().positive(),
          name: z.string().trim().min(1).max(200).optional(),
          aliases: z.array(z.string().trim().min(1).max(500)).max(20).optional(),
          notes: z.string().trim().max(2000).nullable().optional(),
          source: z
            .object({ kind: z.enum(['account', 'card']), id: z.string().min(1) })
            .nullable()
            .optional(),
          method: z
            .enum(['direct_debit', 'card', 'standing_order', 'manual', 'unknown'])
            .optional(),
          categoryId: z.string().min(1).nullable().optional(),
          tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
          essential: z.boolean().optional(),
          applyTo: z.enum(['all_revisions', 'current_and_future']).default('all_revisions'),
        })
        .strict(),
      rawBody
    );
    const updated = await write(() =>
      db.transaction(async (tx) => {
        const [bill] = await tx
          .select()
          .from(bills)
          .where(and(eq(bills.userId, userId), eq(bills.id, id)))
          .for('update');
        if (!bill) throw new HttpError(404, 'Bill not found.');
        if (bill.version !== input.version)
          throw new HttpError(409, 'This bill was updated elsewhere. Refresh and try again.');
        const revs = await tx
          .select()
          .from(billRevisions)
          .where(and(eq(billRevisions.userId, userId), eq(billRevisions.billId, id)))
          .orderBy(asc(billRevisions.effectiveFrom));
        if (revs.length === 0) throw new HttpError(404, 'Bill has no revisions.');
        const today = londonDate();
        let targetRevs = revs;
        if (input.applyTo === 'current_and_future') {
          const past = revs.filter((r) => r.effectiveFrom <= today);
          const current = past.at(-1);
          const future = revs.filter((r) => r.effectiveFrom > today);
          targetRevs = [...(current ? [current] : []), ...future];
          if (targetRevs.length === 0) targetRevs = [revs.at(-1)!];
        }
        const configPatch: Partial<BillConfig> = {};
        if (input.aliases !== undefined) configPatch.aliases = input.aliases;
        if (input.notes !== undefined) configPatch.notes = input.notes;
        if (input.source !== undefined) configPatch.source = input.source;
        if (input.method !== undefined) configPatch.method = input.method;
        if (input.categoryId !== undefined) configPatch.categoryId = input.categoryId;
        if (input.tags !== undefined) configPatch.tags = input.tags;
        if (input.essential !== undefined) configPatch.essential = input.essential;

        if (Object.keys(configPatch).length > 0) {
          const sample = billConfigSchema.parse({ ...revs.at(-1)!.config, ...configPatch });
          await validateConfig(tx, userId, sample);
        }
        const before = { name: bill.name, revisionCount: targetRevs.length };
        for (const rev of targetRevs) {
          const merged = billConfigSchema.parse({ ...rev.config, ...configPatch });
          await tx
            .update(billRevisions)
            .set({ config: merged })
            .where(and(eq(billRevisions.userId, userId), eq(billRevisions.id, rev.id)));
        }
        const [savedBill] = await tx
          .update(bills)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            version: bill.version + 1,
          })
          .where(and(eq(bills.userId, userId), eq(bills.id, id)))
          .returning();
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill',
          entityId: id,
          detail: {
            operation: 'metadata_patch',
            applyTo: input.applyTo,
            before,
            after: { name: savedBill!.name, patchedFields: Object.keys(configPatch) },
          },
        });
        return {
          bill: savedBill!,
          updatedRevisions: targetRevs.map((r) => r.id),
        };
      })
    );
    return c.json({
      saved: true,
      id: updated.bill.id,
      name: updated.bill.name,
      version: updated.bill.version,
      updatedRevisions: updated.updatedRevisions,
    });
  });
  app.patch('/api/bills/:id', async (c) => {
    const { db, userId } = actor(c),
      id = c.req.param('id');
    const input = parseInput(
      z
        .object({
          ...billInputSchema.shape,
          effectiveFrom: calendarDateSchema,
          version: z.number().int().positive(),
        })
        .strict(),
      await readJson(c)
    );
    await write(() =>
      db.transaction(async (tx) => {
        const [bill] = await tx
          .select()
          .from(bills)
          .where(and(eq(bills.userId, userId), eq(bills.id, id)))
          .for('update');
        if (!bill) throw new HttpError(404, 'Bill not found.');
        if (bill.version !== input.version)
          throw new HttpError(
            409,
            'This bill changed in another window. Refresh before saving.'
          );
        if (
          (await latestConfig(tx, userId, id)).template !==
            input.config.template ||
          input.config.template
        )
          throw new HttpError(
            400,
            'Save templates with the template editor. A commitment cannot become a template.'
          );
        await validateConfig(tx, userId, input.config);
        const revisions = await tx
          .select()
          .from(billRevisions)
          .where(
            and(eq(billRevisions.userId, userId), eq(billRevisions.billId, id))
          );
        if (revisions.some((r) => r.effectiveFrom >= input.effectiveFrom))
          throw new HttpError(
            409,
            'Choose an effective date after the existing revision. Earlier history is retained.'
          );
        const materialized = await tx
          .select()
          .from(billOccurrencesTable)
          .where(
            and(
              eq(billOccurrencesTable.userId, userId),
              eq(billOccurrencesTable.billId, id),
              gte(billOccurrencesTable.originalOn, input.effectiveFrom)
            )
          );
        if (materialized.length)
          throw new HttpError(
            409,
            'Choose a date after saved payments or occurrence changes. Edit those occurrences separately.'
          );
        await tx
          .update(bills)
          .set({
            name: input.name,
            type: input.type,
            version: bill.version + 1,
          })
          .where(and(eq(bills.userId, userId), eq(bills.id, id)));
        await tx.insert(billRevisions).values({
          id: crypto.randomUUID(),
          userId,
          billId: id,
          effectiveFrom: input.effectiveFrom,
          config: input.config,
        });
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill',
          entityId: id,
          detail: { count: 1 },
        });
      })
    );
    return c.json({ saved: true });
  });
  app.put('/api/bills/:id/reminders', async (c) => {
    const { db, userId } = actor(c),
      id = c.req.param('id');
    const input = parseInput(
      z
        .object({
          version: z.number().int().positive(),
          reminders: billReminderSettingsSchema,
        })
        .strict(),
      await readJson(c)
    );
    await write(() =>
      db.transaction(async (tx) => {
        const [bill] = await tx
          .select()
          .from(bills)
          .where(and(eq(bills.userId, userId), eq(bills.id, id)))
          .for('update');
        if (!bill) throw new HttpError(404, 'Bill not found.');
        if (bill.version !== input.version)
          throw new HttpError(
            409,
            'This bill changed. Refresh before saving reminders.'
          );
        const revisions = await tx
          .select()
          .from(billRevisions)
          .where(
            and(eq(billRevisions.userId, userId), eq(billRevisions.billId, id))
          );
        // Reminder preferences apply immediately, including to scheduled future revisions.
        // Schedule, amounts, receipts and contractual dates are preserved.
        for (const revision of revisions) {
          const config = billConfigSchema.parse({
            ...revision.config,
            reminders: input.reminders,
          });
          await tx
            .update(billRevisions)
            .set({ config })
            .where(
              and(
                eq(billRevisions.userId, userId),
                eq(billRevisions.id, revision.id)
              )
            );
        }
        await tx
          .update(bills)
          .set({ version: bill.version + 1 })
          .where(and(eq(bills.userId, userId), eq(bills.id, id)));
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill_reminders',
          entityId: id,
          detail: { count: 1 },
        });
      })
    );
    return c.json({ saved: true });
  });
  app.post('/api/bills/:id/archive', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(
        z.object({ archived: z.boolean() }).strict(),
        await readJson(c)
      );
    await write(() =>
      db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(bills)
          .where(and(eq(bills.userId, userId), eq(bills.id, c.req.param('id'))))
          .for('update');
        if (!row) throw new HttpError(404, 'Bill not found.');
        await tx
          .update(bills)
          .set({
            archivedAt: input.archived ? new Date().toISOString() : null,
            version: row.version + 1,
          })
          .where(and(eq(bills.userId, userId), eq(bills.id, row.id)));
        await recordAudit(tx, {
          userId,
          action: input.archived ? 'delete' : 'restore',
          entity: 'bill',
          entityId: row.id,
        });
      })
    );
    return c.json({ saved: true });
  });
  app.put('/api/bills/occurrences/:id', async (c) => {
    const { db, userId } = actor(c),
      rawInput = parseInput(
        billOverrideSchema
          .pick({
            dueOn: true,
            amountPence: true,
            disposition: true,
            settled: true,
            note: true,
          })
          .extend({ skipped: z.boolean().optional() })
          .strict(),
        await readJson(c)
      );
    const { skipped, ...rest } = rawInput;
    const input =
      skipped !== undefined && rest.disposition === undefined
        ? { ...rest, disposition: (skipped ? 'skipped' : 'normal') as typeof rest.disposition }
        : rest;
    const updated = await write(() =>
      db.transaction(async (tx) => {
        const row = await occurrence(tx, userId, c.req.param('id'));
        const [saved] = await tx
          .update(billOccurrencesTable)
          .set(input)
          .where(
            and(
              eq(billOccurrencesTable.userId, userId),
              eq(billOccurrencesTable.id, row.id)
            )
          )
          .returning();
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill_occurrence',
          entityId: row.id,
          detail: { count: 1 },
        });
        return saved ?? row;
      })
    );
    return c.json({
      saved: true,
      occurrence: {
        id: updated.id,
        dueOn: updated.dueOn,
        amountPence: updated.amountPence,
        disposition: updated.disposition,
        settled: updated.settled,
        note: updated.note,
      },
    });
  });
  async function sourceBalanceInfo(
    tx: Store,
    userId: string,
    source: { kind: 'account' | 'card'; id: string },
    asOf: string
  ): Promise<{ balancePence: number | null; latestCheckpointOn: string | null }> {
    if (source.kind === 'account') {
      const [latest] = await tx
        .select({
          recordedOn: balanceSnapshots.recordedOn,
          balancePence: balanceSnapshots.balancePence,
        })
        .from(balanceSnapshots)
        .where(
          and(
            eq(balanceSnapshots.userId, userId),
            eq(balanceSnapshots.accountId, source.id),
            lte(balanceSnapshots.recordedOn, asOf)
          )
        )
        .orderBy(desc(balanceSnapshots.recordedOn), desc(balanceSnapshots.createdAt))
        .limit(1);
      return {
        balancePence: latest?.balancePence ?? null,
        latestCheckpointOn: latest?.recordedOn ?? null,
      };
    }
    const [cardRow] = await tx
      .select()
      .from(creditCards)
      .where(and(eq(creditCards.userId, userId), eq(creditCards.id, source.id)));
    if (!cardRow) return { balancePence: null, latestCheckpointOn: null };
    const entryRows = await tx
      .select()
      .from(creditEntries)
      .where(and(eq(creditEntries.userId, userId), eq(creditEntries.cardId, source.id)));
    const stmtRows = await tx
      .select()
      .from(creditStatements)
      .where(and(eq(creditStatements.userId, userId), eq(creditStatements.cardId, source.id)));
    const snapRows = await tx
      .select()
      .from(creditBalanceSnapshots)
      .where(
        and(eq(creditBalanceSnapshots.userId, userId), eq(creditBalanceSnapshots.cardId, source.id))
      );
    const bal = creditBalance(
      creditCardJson(cardRow),
      entryRows.map(creditEntryJson),
      stmtRows.map(creditStatementJson),
      asOf,
      snapRows.map(creditBalanceSnapshotJson)
    );
    const dates = [
      ...stmtRows.map((s) => s.statementOn),
      ...snapRows.map((s) => s.recordedOn),
    ].sort();
    return {
      balancePence: bal,
      latestCheckpointOn: dates.at(-1) ?? null,
    };
  }

  async function executeOccurrencePay(
    tx: Store,
    userId: string,
    occurrenceId: string,
    input: {
      requestId: string;
      kind: 'payment' | 'refund' | 'reimbursement';
      amountPence: number;
      paidOn: string;
      source: { kind: 'account' | 'card'; id: string };
      evidenceId: string | null;
      fullSettlement: boolean;
      reconcileOnly?: boolean | undefined;
      dryRun?: boolean | undefined;
    }
  ): Promise<{
    occurrence: {
      id: string;
      dueOn: string;
      amountPence: number | null;
      disposition: string;
      settled: boolean;
      note: string | null;
    };
    ledgerEntryCreated: boolean;
    reason?: 'reconcile_only' | 'covered_by_snapshot';
    balanceBeforePence: number | null;
    balanceAfterPence: number | null;
  }> {
    if (input.paidOn > londonDate())
      throw new HttpError(400, 'Confirm payments only after they happen.');
    const today = londonDate();
    const [retry] = await tx
      .select()
      .from(billAllocations)
      .where(and(eq(billAllocations.userId, userId), eq(billAllocations.id, input.requestId)));
    if (retry) {
      if (
        retry.occurrenceId !== occurrenceId ||
        retry.amountPence !== input.amountPence ||
        retry.kind !== input.kind
      )
        throw new HttpError(409, 'Request already used for another payment.');
      const row = await occurrence(tx, userId, occurrenceId);
      const info = await sourceBalanceInfo(tx, userId, input.source, today);
      return {
        occurrence: {
          id: row.id,
          dueOn: row.dueOn,
          amountPence: row.amountPence,
          disposition: row.disposition,
          settled: row.settled,
          note: row.note,
        },
        ledgerEntryCreated: !retry.reconciledOnly,
        balanceBeforePence: info.balancePence,
        balanceAfterPence: info.balancePence,
      };
    }
    const row = await occurrence(tx, userId, occurrenceId);
    await tx
      .select()
      .from(billOccurrencesTable)
      .where(and(eq(billOccurrencesTable.userId, userId), eq(billOccurrencesTable.id, row.id)))
      .for('update');
    const [duplicate] = await tx
      .select()
      .from(billAllocations)
      .where(and(eq(billAllocations.userId, userId), eq(billAllocations.id, input.requestId)));
    if (duplicate) {
      const info = await sourceBalanceInfo(tx, userId, input.source, today);
      return {
        occurrence: {
          id: row.id,
          dueOn: row.dueOn,
          amountPence: row.amountPence,
          disposition: row.disposition,
          settled: row.settled,
          note: row.note,
        },
        ledgerEntryCreated: !duplicate.reconciledOnly,
        balanceBeforePence: info.balancePence,
        balanceAfterPence: info.balancePence,
      };
    }
    const [revision] = await tx
      .select()
      .from(billRevisions)
      .where(and(eq(billRevisions.userId, userId), eq(billRevisions.id, row.revisionId)));
    const [bill] = await tx
      .select()
      .from(bills)
      .where(and(eq(bills.userId, userId), eq(bills.id, row.billId)));
    const config = billConfigSchema.parse(revision!.config);
    await validateConfig(tx, userId, { ...config, source: input.source });

    const beforeInfo = await sourceBalanceInfo(tx, userId, input.source, today);
    const coveredBySnapshot =
      beforeInfo.latestCheckpointOn !== null && input.paidOn <= beforeInfo.latestCheckpointOn;
    const useReconcileOnly =
      !input.evidenceId &&
      (input.reconcileOnly === true || (input.reconcileOnly === undefined && coveredBySnapshot));
    const reason: 'reconcile_only' | 'covered_by_snapshot' | undefined = useReconcileOnly
      ? input.reconcileOnly === true
        ? 'reconcile_only'
        : 'covered_by_snapshot'
      : undefined;

    if (useReconcileOnly) {
      let updatedRow: {
        id: string;
        dueOn: string;
        amountPence: number | null;
        disposition: string;
        settled: boolean;
        note: string | null;
      } = row;
      if (!input.dryRun) {
        await tx.insert(billAllocations).values({
          id: input.requestId,
          userId,
          occurrenceId,
          transactionId: null,
          creditEntryId: null,
          reconciledOnly: true,
          amountPence: input.amountPence,
          kind: input.kind,
        });
        if (input.kind === 'payment' && input.fullSettlement) {
          const [saved] = await tx
            .update(billOccurrencesTable)
            .set({ settled: true, disposition: 'normal' })
            .where(
              and(
                eq(billOccurrencesTable.userId, userId),
                eq(billOccurrencesTable.id, occurrenceId)
              )
            )
            .returning();
          if (saved) updatedRow = saved;
        }
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill_payment',
          entityId: input.requestId,
          detail: { amountPence: input.amountPence, reconciledOnly: true, reason },
        });
      }
      return {
        occurrence: {
          id: updatedRow.id,
          dueOn: updatedRow.dueOn,
          amountPence: updatedRow.amountPence,
          disposition: updatedRow.disposition,
          settled: input.dryRun && input.kind === 'payment' && input.fullSettlement ? true : updatedRow.settled,
          note: updatedRow.note,
        },
        ledgerEntryCreated: false,
        ...(reason ? { reason } : {}),
        balanceBeforePence: beforeInfo.balancePence,
        balanceAfterPence: beforeInfo.balancePence,
      };
    }

    let evidenceId = input.evidenceId;
    let ledgerEntryCreated = false;
    const incoming = input.kind !== 'payment';
    if (!evidenceId) {
      evidenceId = input.requestId;
      ledgerEntryCreated = true;
      if (input.source.kind === 'account') {
        const [account] = await tx
          .select()
          .from(accounts)
          .where(and(eq(accounts.userId, userId), eq(accounts.id, input.source.id)));
        if (input.paidOn < account!.openedOn)
          throw new HttpError(400, 'Payment date precedes account opening.');
        if (!input.dryRun) {
          await tx.insert(transactions).values({
            id: evidenceId,
            userId,
            accountId: input.source.id,
            postedOn: input.paidOn,
            amountPence: incoming ? input.amountPence : -input.amountPence,
            description: bill!.name,
            merchant: bill!.name,
            categoryId: config.categoryId,
            source: 'manual',
            externalRef: `bill:${input.requestId}`,
            notes: input.kind === 'reimbursement' ? 'Shared bill reimbursement' : null,
          });
        }
      } else {
        if (input.kind === 'reimbursement')
          throw new HttpError(400, 'Record reimbursements into a cash account.');
        const [card] = await tx
          .select()
          .from(creditCards)
          .where(and(eq(creditCards.userId, userId), eq(creditCards.id, input.source.id)));
        if (input.paidOn < card!.openedOn)
          throw new HttpError(400, 'Payment date precedes card opening.');
        const [category] = config.categoryId
          ? await tx
              .select()
              .from(categories)
              .where(and(eq(categories.userId, userId), eq(categories.id, config.categoryId)))
          : [];
        const entry = creditEntryInputSchema.parse({
          cardId: input.source.id,
          kind: incoming ? 'refund' : 'purchase',
          amountPence: incoming ? -input.amountPence : input.amountPence,
          postedOn: input.paidOn,
          merchant: bill!.name,
          category: category?.name ?? null,
          note: null,
        });
        if (!input.dryRun) {
          await tx.insert(creditEntries).values({ ...entry, id: evidenceId, userId });
        }
      }
    }

    if (input.dryRun) {
      const delta =
        ledgerEntryCreated && input.source.kind === 'card'
          ? incoming
            ? -input.amountPence
            : input.amountPence
          : 0;
      return {
        occurrence: {
          id: row.id,
          dueOn: row.dueOn,
          amountPence: row.amountPence,
          disposition: row.disposition,
          settled: input.kind === 'payment' && input.fullSettlement ? true : row.settled,
          note: row.note,
        },
        ledgerEntryCreated,
        balanceBeforePence: beforeInfo.balancePence,
        balanceAfterPence:
          beforeInfo.balancePence !== null ? beforeInfo.balancePence + delta : null,
      };
    }

    let magnitude: number;
    if (input.source.kind === 'account') {
      const [e] = await tx
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            eq(transactions.id, evidenceId),
            eq(transactions.accountId, input.source.id)
          )
        )
        .for('update');
      if (
        !e ||
        e.postedOn > londonDate() ||
        e.contributionId ||
        (incoming ? e.amountPence <= 0 : e.amountPence >= 0)
      )
        throw new HttpError(400, 'Choose a posted payment with the correct direction.');
      if (e.categoryId) {
        const [category] = await tx
          .select()
          .from(categories)
          .where(and(eq(categories.userId, userId), eq(categories.id, e.categoryId)));
        if (category?.kind === 'transfer' || (!incoming && category?.kind === 'income'))
          throw new HttpError(400, 'Transfers and income cannot pay a spending bill.');
      }
      magnitude = Math.abs(e.amountPence);
    } else {
      const [e] = await tx
        .select()
        .from(creditEntries)
        .where(
          and(
            eq(creditEntries.userId, userId),
            eq(creditEntries.id, evidenceId),
            eq(creditEntries.cardId, input.source.id)
          )
        )
        .for('update');
      if (
        !e ||
        e.status !== 'posted' ||
        e.postedOn > londonDate() ||
        !(incoming ? e.kind === 'refund' : ['purchase', 'fee'].includes(e.kind))
      )
        throw new HttpError(400, 'Choose a posted card purchase or refund.');
      magnitude = Math.abs(e.amountPence);
    }
    const existing = await tx
      .select()
      .from(billAllocations)
      .where(
        and(
          eq(billAllocations.userId, userId),
          input.source.kind === 'account'
            ? eq(billAllocations.transactionId, evidenceId)
            : eq(billAllocations.creditEntryId, evidenceId)
        )
      );
    if (existing.some((a) => a.id === input.requestId)) {
      const afterInfo = await sourceBalanceInfo(tx, userId, input.source, today);
      return {
        occurrence: {
          id: row.id,
          dueOn: row.dueOn,
          amountPence: row.amountPence,
          disposition: row.disposition,
          settled: row.settled,
          note: row.note,
        },
        ledgerEntryCreated: false,
        balanceBeforePence: beforeInfo.balancePence,
        balanceAfterPence: afterInfo.balancePence,
      };
    }
    if (existing.reduce((s, a) => s + a.amountPence, 0) + input.amountPence > magnitude)
      throw new HttpError(409, 'This payment has insufficient unallocated funds.');
    await tx.insert(billAllocations).values({
      id: input.requestId,
      userId,
      occurrenceId,
      transactionId: input.source.kind === 'account' ? evidenceId : null,
      creditEntryId: input.source.kind === 'card' ? evidenceId : null,
      reconciledOnly: false,
      amountPence: input.amountPence,
      kind: input.kind,
    });
    let updatedRow: {
      id: string;
      dueOn: string;
      amountPence: number | null;
      disposition: string;
      settled: boolean;
      note: string | null;
    } = row;
    if (input.kind === 'payment' && input.fullSettlement) {
      const [saved] = await tx
        .update(billOccurrencesTable)
        .set({ settled: true, disposition: 'normal' })
        .where(
          and(eq(billOccurrencesTable.userId, userId), eq(billOccurrencesTable.id, occurrenceId))
        )
        .returning();
      if (saved) updatedRow = saved;
    }
    await recordAudit(tx, {
      userId,
      action: 'bulk_update',
      entity: 'bill_payment',
      entityId: input.requestId,
      detail: { amountPence: input.amountPence, ledgerEntryCreated },
    });
    const afterInfo = await sourceBalanceInfo(tx, userId, input.source, today);
    return {
      occurrence: {
        id: updatedRow.id,
        dueOn: updatedRow.dueOn,
        amountPence: updatedRow.amountPence,
        disposition: updatedRow.disposition,
        settled: updatedRow.settled,
        note: updatedRow.note,
      },
      ledgerEntryCreated,
      balanceBeforePence: beforeInfo.balancePence,
      balanceAfterPence: afterInfo.balancePence,
    };
  }

  app.post('/api/bills/occurrences/:id/pay', async (c) => {
    const { db, userId } = actor(c),
      occurrenceId = c.req.param('id');
    const input = parseInput(
      z
        .object({
          requestId: z.string().uuid(),
          kind: z.enum(['payment', 'refund', 'reimbursement']),
          amountPence: z.number().int().positive().max(2147483647),
          paidOn: calendarDateSchema,
          source: z.object({
            kind: z.enum(['account', 'card']),
            id: z.string().min(1),
          }),
          evidenceId: z.string().min(1).nullable(),
          fullSettlement: z.boolean(),
          reconcileOnly: z.boolean().optional(),
          skipLedgerEntry: z.boolean().optional(),
        })
        .strict(),
      await readJson(c)
    );
    const outcome = await write(() =>
      db.transaction((tx) =>
        executeOccurrencePay(tx, userId, occurrenceId, {
          ...input,
          reconcileOnly: input.reconcileOnly ?? input.skipLedgerEntry,
        })
      )
    );
    return c.json({ saved: true, ...outcome }, 201);
  });
  app.delete('/api/bills/allocations/:id', async (c) => {
    const { db, userId } = actor(c);
    await write(() =>
      db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(billAllocations)
          .where(
            and(
              eq(billAllocations.userId, userId),
              eq(billAllocations.id, c.req.param('id'))
            )
          );
        if (!row) throw new HttpError(404, 'Payment link not found.');
        await tx
          .select()
          .from(billOccurrencesTable)
          .where(
            and(
              eq(billOccurrencesTable.userId, userId),
              eq(billOccurrencesTable.id, row.occurrenceId)
            )
          )
          .for('update');
        await tx
          .delete(billAllocations)
          .where(
            and(
              eq(billAllocations.userId, userId),
              eq(billAllocations.id, row.id)
            )
          );
        if (row.kind === 'payment')
          await tx
            .update(billOccurrencesTable)
            .set({ settled: false })
            .where(
              and(
                eq(billOccurrencesTable.userId, userId),
                eq(billOccurrencesTable.id, row.occurrenceId)
              )
            );
        await recordAudit(tx, {
          userId,
          action: 'delete',
          entity: 'bill_payment_link',
          entityId: row.id,
        });
      })
    );
    return c.json({ saved: true });
  });
  app.put('/api/bills/attention', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(
      billAttentionSchema.omit({ userId: true }).strict(),
      await readJson(c)
    );
    await db
      .insert(billAttention)
      .values({ ...input, userId })
      .onConflictDoUpdate({
        target: [billAttention.userId, billAttention.id],
        set: { until: input.until, dismissed: input.dismissed },
      });
    return c.json({ saved: true });
  });
  app.post('/api/bills/merge-evidence', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(
        z
          .object({
            manualId: z.string().min(1),
            importedId: z.string().min(1),
          })
          .strict(),
        await readJson(c)
      );
    if (input.manualId === input.importedId)
      throw new HttpError(400, 'Choose two different payments.');
    await write(() =>
      db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              inArray(transactions.id, [input.manualId, input.importedId])
            )
          )
          .orderBy(asc(transactions.id))
          .for('update');
        const manual = rows.find((r) => r.id === input.manualId),
          imported = rows.find((r) => r.id === input.importedId);
        if (!manual || !imported)
          throw new HttpError(404, 'Payment not found.');
        if (
          manual.source !== 'manual' ||
          imported.source === 'manual' ||
          manual.accountId !== imported.accountId ||
          manual.amountPence !== imported.amountPence ||
          manual.contributionId ||
          imported.contributionId
        )
          throw new HttpError(
            400,
            'Choose a manual and imported receipt for the same account and amount.'
          );
        const allocations = await tx
          .select()
          .from(billAllocations)
          .where(
            and(
              eq(billAllocations.userId, userId),
              inArray(billAllocations.transactionId, [manual.id, imported.id])
            )
          );
        if (imported.categoryId) {
          const [category] = await tx
            .select()
            .from(categories)
            .where(
              and(
                eq(categories.userId, userId),
                eq(categories.id, imported.categoryId)
              )
            );
          if (
            category?.kind === 'transfer' ||
            (category?.kind === 'income' &&
              allocations.some((a) => a.kind === 'payment'))
          )
            throw new HttpError(
              400,
              'Choose eligible spending evidence before merging these receipts.'
            );
        }
        if (
          allocations.reduce((s, a) => s + a.amountPence, 0) >
          Math.abs(imported.amountPence)
        )
          throw new HttpError(
            409,
            'Both receipts are already allocated. Resolve their links before merging.'
          );
        await tx
          .update(billAllocations)
          .set({ transactionId: imported.id })
          .where(
            and(
              eq(billAllocations.userId, userId),
              eq(billAllocations.transactionId, manual.id)
            )
          );
        await tx
          .delete(transactions)
          .where(
            and(eq(transactions.userId, userId), eq(transactions.id, manual.id))
          );
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill_evidence_merge',
          detail: { ids: [manual.id, imported.id] },
        });
      })
    );
    return c.json({ saved: true });
  });
}
