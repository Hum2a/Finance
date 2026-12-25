import {
  accounts,
  bills,
  billRevisions,
  billOccurrencesTable,
  billAllocations,
  billAttention,
  categories,
  creditCards,
  creditEntries,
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
  parseMultiValue,
  queryRecordFromEntries,
  quickBillConfig,
  billCollectionDay,
  billFromTemplate,
  billCareSchema,
  billsWorkspaceSchema,
  calendarDateSchema,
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
import { actor, HttpError, parseInput, readJson, write } from '../savings/http';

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
        })
        .strict(),
      await readJson(c)
    );
    if (input.paidOn > londonDate())
      throw new HttpError(400, 'Confirm payments only after they happen.');
    await write(() =>
      db.transaction(async (tx) => {
        const [retry] = await tx
          .select()
          .from(billAllocations)
          .where(
            and(
              eq(billAllocations.userId, userId),
              eq(billAllocations.id, input.requestId)
            )
          );
        if (retry) {
          if (
            retry.occurrenceId !== occurrenceId ||
            retry.amountPence !== input.amountPence ||
            retry.kind !== input.kind
          )
            throw new HttpError(
              409,
              'Request already used for another payment.'
            );
          return;
        }
        const row = await occurrence(tx, userId, occurrenceId);
        await tx
          .select()
          .from(billOccurrencesTable)
          .where(
            and(
              eq(billOccurrencesTable.userId, userId),
              eq(billOccurrencesTable.id, row.id)
            )
          )
          .for('update');
        const [duplicate] = await tx
          .select()
          .from(billAllocations)
          .where(
            and(
              eq(billAllocations.userId, userId),
              eq(billAllocations.id, input.requestId)
            )
          );
        if (duplicate) return;
        const [revision] = await tx
          .select()
          .from(billRevisions)
          .where(
            and(
              eq(billRevisions.userId, userId),
              eq(billRevisions.id, row.revisionId)
            )
          );
        const [bill] = await tx
          .select()
          .from(bills)
          .where(and(eq(bills.userId, userId), eq(bills.id, row.billId)));
        const config = billConfigSchema.parse(revision!.config);
        await validateConfig(tx, userId, { ...config, source: input.source });
        let evidenceId = input.evidenceId;
        const incoming = input.kind !== 'payment';
        if (!evidenceId) {
          evidenceId = input.requestId;
          if (input.source.kind === 'account') {
            const [account] = await tx
              .select()
              .from(accounts)
              .where(
                and(
                  eq(accounts.userId, userId),
                  eq(accounts.id, input.source.id)
                )
              );
            if (input.paidOn < account!.openedOn)
              throw new HttpError(
                400,
                'Payment date precedes account opening.'
              );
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
              notes:
                input.kind === 'reimbursement'
                  ? 'Shared bill reimbursement'
                  : null,
            });
          } else {
            if (input.kind === 'reimbursement')
              throw new HttpError(
                400,
                'Record reimbursements into a cash account.'
              );
            const [card] = await tx
              .select()
              .from(creditCards)
              .where(
                and(
                  eq(creditCards.userId, userId),
                  eq(creditCards.id, input.source.id)
                )
              );
            if (input.paidOn < card!.openedOn)
              throw new HttpError(400, 'Payment date precedes card opening.');
            const [category] = config.categoryId
              ? await tx
                  .select()
                  .from(categories)
                  .where(
                    and(
                      eq(categories.userId, userId),
                      eq(categories.id, config.categoryId)
                    )
                  )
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
            await tx
              .insert(creditEntries)
              .values({ ...entry, id: evidenceId, userId });
          }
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
            throw new HttpError(
              400,
              'Choose a posted payment with the correct direction.'
            );
          if (e.categoryId) {
            const [category] = await tx
              .select()
              .from(categories)
              .where(
                and(
                  eq(categories.userId, userId),
                  eq(categories.id, e.categoryId)
                )
              );
            if (
              category?.kind === 'transfer' ||
              (!incoming && category?.kind === 'income')
            )
              throw new HttpError(
                400,
                'Transfers and income cannot pay a spending bill.'
              );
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
            !(incoming
              ? e.kind === 'refund'
              : ['purchase', 'fee'].includes(e.kind))
          )
            throw new HttpError(
              400,
              'Choose a posted card purchase or refund.'
            );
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
        if (existing.some((a) => a.id === input.requestId)) return;
        if (
          existing.reduce((s, a) => s + a.amountPence, 0) + input.amountPence >
          magnitude
        )
          throw new HttpError(
            409,
            'This payment has insufficient unallocated funds.'
          );
        await tx.insert(billAllocations).values({
          id: input.requestId,
          userId,
          occurrenceId,
          transactionId: input.source.kind === 'account' ? evidenceId : null,
          creditEntryId: input.source.kind === 'card' ? evidenceId : null,
          amountPence: input.amountPence,
          kind: input.kind,
        });
        if (input.kind === 'payment' && input.fullSettlement)
          await tx
            .update(billOccurrencesTable)
            .set({ settled: true, disposition: 'normal' })
            .where(
              and(
                eq(billOccurrencesTable.userId, userId),
                eq(billOccurrencesTable.id, occurrenceId)
              )
            );
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'bill_payment',
          entityId: input.requestId,
          detail: { amountPence: input.amountPence },
        });
      })
    );
    return c.json({ saved: true }, 201);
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
