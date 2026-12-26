import {
  accounts,
  billAllocations,
  contributions,
  creditBalanceSnapshots,
  creditCards,
  creditEntries,
  creditStatements,
  providers,
  type FinanceAuthDb,
} from '@finance/db';
import {
  addCalendarDays,
  booleanParam,
  buildListEnvelope,
  calendarDateSchema,
  cardBalanceSnapshotInputSchema,
  compareNullableNumber,
  compareNullableString,
  creditBalanceSnapshotBulkSchema,
  creditCardCreateSchema,
  creditCardFigures,
  creditEntryBulkSchema,
  creditEntryInputSchema,
  creditEntrySaveSchema,
  creditStatementInputSchema,
  creditStatementProgress,
  creditTransferSchema,
  creditPlanningSaveSchema,
  hasAnyParam,
  isConnectionStale,
  listLimitSchema,
  listOffsetSchema,
  londonDate,
  parseMultiValue,
  projectFields,
  sortDirSchema,
  ukTaxYear,
  validateEnumFilter,
  validateFieldsParam,
  type CreditEntryInput,
  type CreditRepaymentPlanning,
} from '@finance/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { actor, HttpError, parseBulkItems, parseInput, readJson, write } from '../savings/http';
import { accountJson, providerJson } from '../savings/rows';
import {
  creditBalanceSnapshotJson,
  creditCardJson,
  creditEntryJson,
  creditStatementJson,
} from './rows';

type Store = Pick<FinanceAuthDb, 'select' | 'insert' | 'update' | 'delete'>;
async function ownedCard(db: Store, userId: string, id: string, mutable = true, lock = false) {
  const query = db
    .select()
    .from(creditCards)
    .where(and(eq(creditCards.userId, userId), eq(creditCards.id, id)));
  const [row] = await (lock ? query.for('update') : query);
  if (!row) throw new HttpError(404, 'Credit card not found');
  if (mutable && row.archivedAt)
    throw new HttpError(400, 'Restore the card before changing its history.');
  return row;
}
function validateCardDates(card: { openedOn: string; openingRecordedOn: string }) {
  if (card.openedOn > londonDate() || card.openingRecordedOn > londonDate())
    throw new HttpError(400, 'Opening and balance dates cannot be in the future.');
}
function validatePlanningDates(
  planning: CreditRepaymentPlanning | null | undefined,
  openedOn: string
) {
  if (!planning) return;
  const dates = planning.installments.flatMap((plan) => plan.dates.map((date) => date.dueOn));
  if (planning.payoffOn) dates.push(planning.payoffOn);
  if (
    dates.some((date) => date < openedOn) ||
    planning.months.some((row) => row.month < openedOn.slice(0, 7))
  )
    throw new HttpError(400, 'Plan payments cannot be before the card opened.');
}
async function validateEntry(db: Store, userId: string, input: CreditEntryInput) {
  const card = await ownedCard(db, userId, input.cardId);
  if (input.postedOn < card.openedOn)
    throw new HttpError(400, 'The movement date is before the card opened.');
  if (input.status !== 'planned' && input.postedOn > londonDate())
    throw new HttpError(400, 'Future card movements must be planned.');
  if (input.statementId) {
    const [statement] = await db
      .select()
      .from(creditStatements)
      .where(
        and(
          eq(creditStatements.userId, userId),
          eq(creditStatements.id, input.statementId),
          eq(creditStatements.cardId, input.cardId)
        )
      );
    if (!statement) throw new HttpError(404, 'Statement not found for this card');
    if (input.postedOn <= statement.statementOn)
      throw new HttpError(400, 'A statement repayment must arrive after its closing date.');
  }
  if (input.fundingAccountId) {
    const [account] = await db
      .select()
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.id, input.fundingAccountId)));
    if (!account) throw new HttpError(404, 'Cash account not found');
    if (account.archivedAt || account.isIsa || account.status !== 'active')
      throw new HttpError(400, 'Choose an active non-ISA cash account for the repayment.');
    if (!input.debitedOn || input.debitedOn < account.openedOn || input.debitedOn > londonDate())
      throw new HttpError(400, 'Choose a valid posted cash debit date.');
  }
  return card;
}
async function deleteCashSide(db: Store, userId: string, id: string | null) {
  if (id)
    await db
      .delete(contributions)
      .where(and(eq(contributions.id, id), eq(contributions.userId, userId)));
}
async function saveEntry(
  db: Store,
  userId: string,
  id: string,
  input: CreditEntryInput,
  edit: boolean
) {
  if (input.transferId || input.kind.startsWith('transfer_'))
    throw new HttpError(400, 'Use the paired balance transfer form.');
  const card = await validateEntry(db, userId, input);
  const [existing] = await db
    .select()
    .from(creditEntries)
    .where(and(eq(creditEntries.userId, userId), eq(creditEntries.id, id)))
    .for('update');
  if (edit && !existing) throw new HttpError(404, 'Card movement not found');
  if (edit && existing) await ownedCard(db, userId, existing.cardId);
  if (edit && existing) {
    const links = await db
      .select()
      .from(billAllocations)
      .where(and(eq(billAllocations.userId, userId), eq(billAllocations.creditEntryId, id)));
    if (
      links.length &&
      (input.status !== 'posted' ||
        input.cardId !== existing.cardId ||
        input.kind !== existing.kind ||
        Math.abs(input.amountPence) < links.reduce((sum, link) => sum + link.amountPence, 0))
    )
      throw new HttpError(
        409,
        'Unlink this receipt from Bills before changing its payment source, state, kind or allocated amount.'
      );
  }
  if (existing?.transferId)
    throw new HttpError(400, 'Edit both sides with the balance transfer form.');
  if (!edit && existing) {
    const saved = creditEntryInputSchema.parse(creditEntryJson(existing));
    if (!Object.entries(input).every(([key, value]) => saved[key as keyof typeof saved] === value))
      throw new HttpError(409, 'This movement has already been saved with different details.');
    return existing;
  }
  // Drop the FK before updating its cash side; all operations run in one transaction.
  if (existing?.contributionId) {
    await db
      .update(creditEntries)
      .set({ contributionId: null })
      .where(and(eq(creditEntries.id, id), eq(creditEntries.userId, userId)));
    await deleteCashSide(db, userId, existing.contributionId);
  }
  let contributionId: string | null = null;
  if (input.fundingAccountId) {
    contributionId = `card-payment:${id}`;
    await db.insert(contributions).values({
      id: contributionId,
      userId,
      accountId: input.fundingAccountId,
      contributedOn: input.debitedOn!,
      taxYear: ukTaxYear(input.debitedOn!),
      amountPence: input.amountPence,
      kind: 'card_payment',
      affectsBalance: true,
      isPlanned: false,
      isIsaSubscription: false,
      isaTreatment: 'none',
      note: `Repayment to ${card.issuer} · ${card.name}${input.note ? ` · ${input.note}` : ''}`,
    });
  }
  const values = { ...input, contributionId };
  const [saved] = existing
    ? await db
        .update(creditEntries)
        .set(values)
        .where(and(eq(creditEntries.id, id), eq(creditEntries.userId, userId)))
        .returning()
    : await db
        .insert(creditEntries)
        .values({ id, userId, ...values })
        .returning();
  if (!saved) throw new Error('Card movement was not saved');
  return saved;
}

export function registerCreditRoutes(app: Hono<ApiEnv>) {
  const CREDIT_SECTIONS = [
    'cards',
    'entries',
    'statements',
    'balanceSnapshots',
    'accounts',
    'providers',
  ] as const;
  const CARD_FIELDS = [
    'id',
    'name',
    'issuer',
    'lastFour',
    'status',
    'archived',
    'creditLimitPence',
    'balancePence',
    'debtPence',
    'availablePence',
    'utilisationBps',
    'statementDay',
    'paymentDueDays',
    'directDebit',
    'directDebitAmountPence',
    'latestStatement',
    'payment',
    'latestSnapshot',
  ] as const;

  app.get('/api/credit/cards', async (c) => {
    const { db, userId } = actor(c);
    const asOfParam = c.req.query('asOf');
    const asOf = asOfParam ? parseInput(calendarDateSchema, asOfParam) : londonDate();
    const statusRes = validateEnumFilter('status', c.req.queries('status'), ['active', 'frozen', 'closed'] as const);
    if (!statusRes.ok) throw new HttpError(400, 'Invalid input', { formErrors: [statusRes.error], fieldErrors: {} });
    const includeArchived =
      c.req.query('includeArchived') !== undefined
        ? parseInput(booleanParam, c.req.query('includeArchived'))
        : false;
    const sortBy = parseInput(
      z.enum(['issuer', 'name', 'balancePence', 'utilisationBps', 'dueOn']).default('issuer'),
      c.req.query('sortBy')
    );
    const sortDir = parseInput(sortDirSchema.default('asc'), c.req.query('sortDir'));
    const limit = parseInput(listLimitSchema.default(100), c.req.query('limit'));
    const offset = parseInput(listOffsetSchema.default(0), c.req.query('offset'));
    const fieldsRes = validateFieldsParam(c.req.queries('fields'), CARD_FIELDS);
    if (!fieldsRes.ok) throw new HttpError(400, 'Invalid input', { formErrors: [fieldsRes.error], fieldErrors: {} });

    const [cardRows, entryRows, stmtRows, snapRows] = await Promise.all([
      db.select().from(creditCards).where(eq(creditCards.userId, userId)),
      db.select().from(creditEntries).where(eq(creditEntries.userId, userId)),
      db.select().from(creditStatements).where(eq(creditStatements.userId, userId)),
      db.select().from(creditBalanceSnapshots).where(eq(creditBalanceSnapshots.userId, userId)),
    ]);
    const parsedCards = cardRows.map(creditCardJson);
    const parsedEntries = entryRows.map(creditEntryJson);
    const parsedStmts = stmtRows.map(creditStatementJson);
    const parsedSnaps = snapRows.map(creditBalanceSnapshotJson);
    const statusSet = new Set(statusRes.values);

    const rows = parsedCards
      .filter((card) => {
        if (!includeArchived && card.archivedAt != null) return false;
        if (statusSet.size > 0 && !statusSet.has(card.status)) return false;
        return true;
      })
      .map((card) => {
        const figs = creditCardFigures(card, parsedEntries, parsedStmts, asOf, parsedSnaps);
        const latestStmt = figs.latestStatement;
        const progress = latestStmt
          ? creditStatementProgress(latestStmt, parsedEntries, parsedStmts, asOf)
          : null;
        const latestSnapshot =
          parsedSnaps
            .filter((s) => s.cardId === card.id)
            .sort((a, b) => b.recordedOn.localeCompare(a.recordedOn) || b.id.localeCompare(a.id))[0] ??
          null;
        return {
          id: card.id,
          name: card.name,
          issuer: card.issuer,
          lastFour: card.lastFour,
          status: card.status,
          archived: card.archivedAt != null,
          creditLimitPence: card.creditLimitPence,
          balancePence: figs.balancePence,
          postedBalancePence: figs.balancePence,
          pendingPence: figs.pendingPence,
          effectiveBalancePence:
            figs.balancePence !== null ? figs.balancePence + figs.pendingPence : null,
          debtPence: figs.debtPence,
          availablePence: figs.availablePence,
          utilisationBps: figs.utilisationBps,
          statementDay: card.statementDay,
          paymentDueDays: card.paymentDueDays,
          directDebit: card.directDebit,
          directDebitAmountPence: card.directDebitAmountPence,
          directDebitAccountId: card.directDebitAccountId ?? null,
          expectedMonthlyRepaymentPence: card.expectedMonthlyRepaymentPence ?? null,
          externalAccountId: card.externalAccountId ?? null,
          syncSource: card.syncSource ?? null,
          lastSyncedAt: card.lastSyncedAt ?? null,
          connectionStatus: card.connectionStatus,
          connectionCheckedAt: card.connectionCheckedAt ?? null,
          connectionStale: isConnectionStale(card.connectionStatus),
          latestStatement: latestStmt
            ? {
                id: latestStmt.id,
                statementOn: latestStmt.statementOn,
                dueOn: latestStmt.dueOn,
                balancePence: latestStmt.balancePence,
                minimumPence: latestStmt.minimumPence,
              }
            : null,
          payment: progress
            ? {
                status: progress.status,
                remainingPence: progress.remainingPence,
                minimumRemainingPence: progress.minimumRemainingPence,
                daysUntilDue: progress.daysUntilDue,
              }
            : null,
          latestSnapshot: latestSnapshot
            ? {
                recordedOn: latestSnapshot.recordedOn,
                balancePence: latestSnapshot.balancePence,
                source: latestSnapshot.source,
              }
            : null,
        };
      });

    rows.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'issuer':
          cmp = compareNullableString(a.issuer, b.issuer, sortDir, true);
          break;
        case 'name':
          cmp = compareNullableString(a.name, b.name, sortDir, true);
          break;
        case 'balancePence':
          cmp = compareNullableNumber(a.balancePence, b.balancePence, sortDir);
          break;
        case 'utilisationBps':
          cmp = compareNullableNumber(a.utilisationBps, b.utilisationBps, sortDir);
          break;
        case 'dueOn':
          cmp = compareNullableString(a.latestStatement?.dueOn, b.latestStatement?.dueOn, sortDir);
          break;
      }
      return cmp || a.id.localeCompare(b.id);
    });

    const paged = buildListEnvelope(rows, { limit, offset });
    return c.json({
      asOf,
      ...paged,
      items: paged.items.map((r) => projectFields(r as unknown as Record<string, unknown>, fieldsRes.fields)),
    });
  });

  app.get('/api/credit/statements', async (c) => {
    const { db, userId } = actor(c);
    const asOfParam = c.req.query('asOf');
    const asOf = asOfParam ? parseInput(calendarDateSchema, asOfParam) : londonDate();
    const dueFrom = c.req.query('dueFrom') ? parseInput(calendarDateSchema, c.req.query('dueFrom')) : undefined;
    const dueTo = c.req.query('dueTo') ? parseInput(calendarDateSchema, c.req.query('dueTo')) : undefined;
    const statementFrom = c.req.query('statementFrom')
      ? parseInput(calendarDateSchema, c.req.query('statementFrom'))
      : undefined;
    const statementTo = c.req.query('statementTo')
      ? parseInput(calendarDateSchema, c.req.query('statementTo'))
      : undefined;
    const cardIds = new Set(parseMultiValue(c.req.queries('cardId')));
    const payStatusRes = validateEnumFilter('paymentStatus', c.req.queries('paymentStatus'), [
      'paid',
      'minimum_met',
      'superseded',
      'overdue',
      'due_today',
      'due_soon',
      'upcoming',
    ] as const);
    if (!payStatusRes.ok) {
      throw new HttpError(400, 'Invalid input', { formErrors: [payStatusRes.error], fieldErrors: {} });
    }
    const unpaidOnly =
      c.req.query('unpaidOnly') !== undefined
        ? parseInput(booleanParam, c.req.query('unpaidOnly'))
        : false;
    const sortBy = parseInput(
      z.enum(['dueOn', 'statementOn', 'balancePence', 'remainingPence']).default('dueOn'),
      c.req.query('sortBy')
    );
    const sortDir = parseInput(sortDirSchema.default('asc'), c.req.query('sortDir'));
    const limit = parseInput(listLimitSchema.default(100), c.req.query('limit'));
    const offset = parseInput(listOffsetSchema.default(0), c.req.query('offset'));

    const [cardRows, entryRows, stmtRows] = await Promise.all([
      db.select().from(creditCards).where(eq(creditCards.userId, userId)),
      db.select().from(creditEntries).where(eq(creditEntries.userId, userId)),
      db.select().from(creditStatements).where(eq(creditStatements.userId, userId)),
    ]);
    const parsedCards = cardRows.map(creditCardJson);
    const cardById = new Map(parsedCards.map((card) => [card.id, card]));
    const parsedEntries = entryRows.map(creditEntryJson);
    const parsedStmts = stmtRows.map(creditStatementJson);
    const statusSet = new Set<string>(payStatusRes.values);

    const inferredFunding = new Map<string, string>();
    for (const entry of [...parsedEntries].sort(
      (a, b) => b.postedOn.localeCompare(a.postedOn) || b.id.localeCompare(a.id)
    )) {
      if (
        entry.kind === 'payment' &&
        entry.status === 'posted' &&
        entry.fundingAccountId &&
        !inferredFunding.has(entry.cardId)
      ) {
        inferredFunding.set(entry.cardId, entry.fundingAccountId);
      }
    }

    const items = parsedStmts
      .map((stmt) => {
        const card = cardById.get(stmt.cardId);
        const progress = creditStatementProgress(stmt, parsedEntries, parsedStmts, asOf);
        const fundingAccountId = inferredFunding.get(stmt.cardId) ?? null;
        return {
          id: stmt.id,
          cardId: stmt.cardId,
          cardName: card?.name ?? '',
          issuer: card?.issuer ?? '',
          statementOn: stmt.statementOn,
          dueOn: stmt.dueOn,
          balancePence: stmt.balancePence,
          minimumPence: stmt.minimumPence,
          paidPence: progress.paidPence,
          onTimePence: progress.onTimePence,
          remainingPence: progress.remainingPence,
          minimumRemainingPence: progress.minimumRemainingPence,
          status: progress.status,
          late: progress.late,
          daysUntilDue: progress.daysUntilDue,
          directDebit: card?.directDebit ?? 'none',
          directDebitAmountPence: card?.directDebitAmountPence ?? null,
          fundingAccountId,
          fundingAccountInferred: fundingAccountId != null,
        };
      })
      .filter((row) => {
        if (cardIds.size > 0 && !cardIds.has(row.cardId)) return false;
        if (dueFrom && row.dueOn < dueFrom) return false;
        if (dueTo && row.dueOn > dueTo) return false;
        if (statementFrom && row.statementOn < statementFrom) return false;
        if (statementTo && row.statementOn > statementTo) return false;
        if (unpaidOnly && (row.status === 'paid' || row.status === 'superseded')) return false;
        if (statusSet.size > 0 && !statusSet.has(row.status)) return false;
        return true;
      });

    items.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'dueOn':
          cmp = compareNullableString(a.dueOn, b.dueOn, sortDir);
          break;
        case 'statementOn':
          cmp = compareNullableString(a.statementOn, b.statementOn, sortDir);
          break;
        case 'balancePence':
          cmp = compareNullableNumber(a.balancePence, b.balancePence, sortDir);
          break;
        case 'remainingPence':
          cmp = compareNullableNumber(a.remainingPence, b.remainingPence, sortDir);
          break;
      }
      return cmp || a.id.localeCompare(b.id);
    });

    const byStatus: Record<string, number> = {};
    let remainingPence = 0;
    let minimumRemainingPence = 0;
    for (const row of items) {
      byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
      remainingPence += row.remainingPence;
      minimumRemainingPence += row.minimumRemainingPence;
    }

    const paged = buildListEnvelope(items, { limit, offset });
    return c.json({
      asOf,
      ...paged,
      summary: {
        count: items.length,
        remainingPence,
        minimumRemainingPence,
        byStatus,
      },
    });
  });

  app.get('/api/credit', async (c) => {
    const { db, userId } = actor(c);
    const hasNew = hasAnyParam((k) => c.req.queries(k) ?? [], [
      'cardId',
      'status',
      'includeArchived',
      'sections',
      'from',
      'to',
      'entryKind',
      'entryStatus',
    ]);
    const cards = await db
      .select()
      .from(creditCards)
      .where(eq(creditCards.userId, userId))
      .orderBy(asc(creditCards.issuer), asc(creditCards.name));
    const entries = await db
      .select()
      .from(creditEntries)
      .where(eq(creditEntries.userId, userId))
      .orderBy(desc(creditEntries.postedOn));
    const statements = await db
      .select()
      .from(creditStatements)
      .where(eq(creditStatements.userId, userId))
      .orderBy(desc(creditStatements.statementOn));
    const balanceSnapshots = await db
      .select()
      .from(creditBalanceSnapshots)
      .where(eq(creditBalanceSnapshots.userId, userId))
      .orderBy(desc(creditBalanceSnapshots.recordedOn));
    const cash = await db.select().from(accounts).where(eq(accounts.userId, userId));
    const banks = await db.select().from(providers).where(eq(providers.userId, userId));

    if (!hasNew) {
      return c.json({
        asOf: londonDate(),
        cards: cards.map(creditCardJson),
        entries: entries.map(creditEntryJson),
        statements: statements.map(creditStatementJson),
        balanceSnapshots: balanceSnapshots.map(creditBalanceSnapshotJson),
        accounts: cash.map(accountJson),
        providers: banks.map(providerJson),
      });
    }

    const sectionRes = validateEnumFilter('sections', c.req.queries('sections'), CREDIT_SECTIONS);
    if (!sectionRes.ok) throw new HttpError(400, 'Invalid input', { formErrors: [sectionRes.error], fieldErrors: {} });
    const statusRes = validateEnumFilter('status', c.req.queries('status'), ['active', 'frozen', 'closed'] as const);
    if (!statusRes.ok) throw new HttpError(400, 'Invalid input', { formErrors: [statusRes.error], fieldErrors: {} });
    const from = c.req.query('from') ? parseInput(calendarDateSchema, c.req.query('from')) : undefined;
    const to = c.req.query('to') ? parseInput(calendarDateSchema, c.req.query('to')) : undefined;
    const includeArchived =
      c.req.query('includeArchived') !== undefined
        ? parseInput(booleanParam, c.req.query('includeArchived'))
        : true;
    const cardIds = new Set(parseMultiValue(c.req.queries('cardId')));
    const entryKinds = new Set(parseMultiValue(c.req.queries('entryKind')));
    const entryStatuses = new Set(parseMultiValue(c.req.queries('entryStatus')));
    const statusSet = new Set(statusRes.values);
    const sections =
      sectionRes.values.length > 0 ? sectionRes.values : [...CREDIT_SECTIONS];

    const filteredCards = cards
      .map(creditCardJson)
      .filter((card) => {
        if (!includeArchived && card.archivedAt != null) return false;
        if (cardIds.size > 0 && !cardIds.has(card.id)) return false;
        if (statusSet.size > 0 && !statusSet.has(card.status)) return false;
        return true;
      });
    const allowedCardIds = new Set(filteredCards.map((card) => card.id));

    const out: Record<string, unknown> = { asOf: londonDate() };
    for (const section of sections) {
      if (section === 'cards') out.cards = filteredCards;
      else if (section === 'entries') {
        out.entries = entries.map(creditEntryJson).filter((e) => {
          if (!allowedCardIds.has(e.cardId)) return false;
          if (from && e.postedOn < from) return false;
          if (to && e.postedOn > to) return false;
          if (entryKinds.size > 0 && !entryKinds.has(e.kind)) return false;
          if (entryStatuses.size > 0 && !entryStatuses.has(e.status)) return false;
          return true;
        });
      } else if (section === 'statements') {
        out.statements = statements.map(creditStatementJson).filter((s) => {
          if (!allowedCardIds.has(s.cardId)) return false;
          if (from && s.statementOn < from) return false;
          if (to && s.statementOn > to) return false;
          return true;
        });
      } else if (section === 'balanceSnapshots') {
        out.balanceSnapshots = balanceSnapshots.map(creditBalanceSnapshotJson).filter((s) => {
          if (!allowedCardIds.has(s.cardId)) return false;
          if (from && s.recordedOn < from) return false;
          if (to && s.recordedOn > to) return false;
          return true;
        });
      } else if (section === 'accounts') out.accounts = cash.map(accountJson);
      else if (section === 'providers') out.providers = banks.map(providerJson);
    }
    return c.json(out);
  });
  app.post('/api/credit/balances/bulk', async (c) => {
    const { db, userId } = actor(c);
    const items = parseInput(
      creditBalanceSnapshotBulkSchema,
      parseBulkItems(await readJson(c), ['items'])
    );
    const cardIds = [...new Set(items.map((item) => item.card_id))];
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const owned = await tx
          .select({
            id: creditCards.id,
            openedOn: creditCards.openedOn,
            archivedAt: creditCards.archivedAt,
          })
          .from(creditCards)
          .where(and(eq(creditCards.userId, userId), inArray(creditCards.id, cardIds)))
          .orderBy(asc(creditCards.id))
          .for('update');
        if (owned.length !== cardIds.length) throw new HttpError(404, 'Credit card not found');
        const rows: (typeof creditBalanceSnapshots.$inferSelect)[] = [];
        for (const item of items) {
          const card = owned.find((row) => row.id === item.card_id)!;
          if (card.archivedAt)
            throw new HttpError(400, 'Restore the card before changing its history.');
          if (item.recorded_on > londonDate())
            throw new HttpError(400, 'Balance dates cannot be in the future.');
          if (item.recorded_on < card.openedOn)
            throw new HttpError(400, 'The balance date is before the card opened.');
          const [row] = await tx
            .insert(creditBalanceSnapshots)
            .values({
              id: crypto.randomUUID(),
              userId,
              cardId: item.card_id,
              recordedOn: item.recorded_on,
              balancePence: item.balance_pence,
              source: item.source ?? 'manual',
              note: item.note ?? null,
            })
            .onConflictDoUpdate({
              target: [creditBalanceSnapshots.cardId, creditBalanceSnapshots.recordedOn],
              set: {
                balancePence: item.balance_pence,
                ...(item.source !== undefined ? { source: item.source } : {}),
                ...(item.note !== undefined ? { note: item.note } : {}),
              },
            })
            .returning();
          if (!row) throw new Error('Balance snapshot was not saved');
          rows.push(row);
        }
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_balance_snapshot',
          detail: {
            count: items.length,
            recordedOn: [...new Set(items.map((item) => item.recorded_on))],
          },
        });
        return rows;
      })
    );
    return c.json(saved.map(creditBalanceSnapshotJson));
  });
  app.post('/api/credit/cards/:id/balance', async (c) => {
    const { db, userId } = actor(c);
    const cardId = c.req.param('id');
    const input = parseInput(cardBalanceSnapshotInputSchema, await readJson(c));
    const result = await write(() =>
      db.transaction(async (tx) => {
        const card = await ownedCard(tx, userId, cardId, true, true);
        if (input.recordedOn > londonDate())
          throw new HttpError(400, 'Balance dates cannot be in the future.');
        if (input.recordedOn < card.openedOn)
          throw new HttpError(400, 'The balance date is before the card opened.');
        const [previous] = await tx
          .select({ balancePence: creditBalanceSnapshots.balancePence })
          .from(creditBalanceSnapshots)
          .where(
            and(
              eq(creditBalanceSnapshots.userId, userId),
              eq(creditBalanceSnapshots.cardId, cardId),
              eq(creditBalanceSnapshots.recordedOn, input.recordedOn)
            )
          );
        const [row] = await tx
          .insert(creditBalanceSnapshots)
          .values({
            id: crypto.randomUUID(),
            userId,
            cardId,
            recordedOn: input.recordedOn,
            balancePence: input.balancePence,
            source: input.source ?? 'manual',
            note: input.note ?? null,
          })
          .onConflictDoUpdate({
            target: [creditBalanceSnapshots.cardId, creditBalanceSnapshots.recordedOn],
            set: {
              balancePence: input.balancePence,
              ...(input.source !== undefined ? { source: input.source } : {}),
              ...(input.note !== undefined ? { note: input.note } : {}),
            },
          })
          .returning();
        if (!row) throw new Error('Balance snapshot was not saved');
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_balance_snapshot',
          entityId: row.id,
          detail: {
            operation: previous ? 'update' : 'create',
            cardId,
            recordedOn: input.recordedOn,
            balancePence: input.balancePence,
          },
        });
        return {
          ...creditBalanceSnapshotJson(row),
          previousBalancePence: previous?.balancePence ?? null,
          created: !previous,
        };
      })
    );
    return c.json(result, result.created ? 201 : 200);
  });
  app.post('/api/credit/cards', async (c) => {
    const { db, userId } = actor(c);
    const { id, card } = parseInput(
      z.object({ id: z.string().uuid(), card: creditCardCreateSchema }),
      await readJson(c)
    );
    validateCardDates(card);
    validatePlanningDates(card.repaymentPlanning, card.openedOn);
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(creditCards)
          .where(and(eq(creditCards.userId, userId), eq(creditCards.id, id)));
        if (existing) {
          const current = creditCardCreateSchema.parse(creditCardJson(existing));
          if (JSON.stringify(current) !== JSON.stringify(card))
            throw new HttpError(409, 'This card has already been saved with different details.');
          return existing;
        }
        const [row] = await tx
          .insert(creditCards)
          .values({
            id,
            userId,
            ...card,
            archivedAt: card.archivedAt ? new Date(card.archivedAt) : null,
            lastSyncedAt: card.lastSyncedAt ? new Date(card.lastSyncedAt) : null,
            connectionCheckedAt: card.connectionCheckedAt
              ? new Date(card.connectionCheckedAt)
              : null,
          })
          .returning();
        if (!row) throw new Error('Card was not saved');
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_card',
          entityId: id,
          detail: { operation: 'create' },
        });
        return row;
      })
    );
    return c.json(creditCardJson(saved), 201);
  });
  app.patch('/api/credit/cards/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const { repaymentPlanning: _planning, ...card } = parseInput(
      creditCardCreateSchema,
      await readJson(c)
    );
    validateCardDates(card);
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const existing = await ownedCard(tx, userId, id, false, true);
        validatePlanningDates(existing.repaymentPlanning, card.openedOn);
        const historical = await tx
          .select({ date: creditEntries.postedOn })
          .from(creditEntries)
          .where(and(eq(creditEntries.userId, userId), eq(creditEntries.cardId, id)))
          .orderBy(asc(creditEntries.postedOn))
          .limit(1);
        const statements = await tx
          .select({ date: creditStatements.statementOn })
          .from(creditStatements)
          .where(and(eq(creditStatements.userId, userId), eq(creditStatements.cardId, id)))
          .orderBy(asc(creditStatements.statementOn))
          .limit(1);
        const snapshots = await tx
          .select({ date: creditBalanceSnapshots.recordedOn })
          .from(creditBalanceSnapshots)
          .where(
            and(eq(creditBalanceSnapshots.userId, userId), eq(creditBalanceSnapshots.cardId, id))
          )
          .orderBy(asc(creditBalanceSnapshots.recordedOn))
          .limit(1);
        if ([...historical, ...statements, ...snapshots].some((row) => row.date < card.openedOn))
          throw new HttpError(
            400,
            'The opening date would place existing history before the card opened.'
          );
        const [row] = await tx
          .update(creditCards)
          .set({
            ...card,
            archivedAt: card.archivedAt ? new Date(card.archivedAt) : null,
            lastSyncedAt: card.lastSyncedAt ? new Date(card.lastSyncedAt) : null,
            connectionCheckedAt: card.connectionCheckedAt
              ? new Date(card.connectionCheckedAt)
              : null,
          })
          .where(and(eq(creditCards.userId, userId), eq(creditCards.id, id)))
          .returning();
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_card',
          entityId: id,
          detail: { operation: 'edit' },
        });
        return row!;
      })
    );
    return c.json(creditCardJson(saved));
  });
  app.put('/api/credit/cards/:id/planning', async (c) => {
    const { db, userId } = actor(c),
      id = c.req.param('id');
    const input = parseInput(creditPlanningSaveSchema, await readJson(c));
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const [card] = await tx
          .select()
          .from(creditCards)
          .where(and(eq(creditCards.userId, userId), eq(creditCards.id, id)))
          .for('update');
        if (!card) throw new HttpError(404, 'Credit card not found');
        if (card.archivedAt) throw new HttpError(409, 'Restore the card before changing its plan.');
        if (card.repaymentVersion !== input.version)
          throw new HttpError(409, 'This payment plan changed. Refresh before saving.');
        validatePlanningDates(input.planning, card.openedOn);
        const [row] = await tx
          .update(creditCards)
          .set({ repaymentPlanning: input.planning, repaymentVersion: input.version + 1 })
          .where(and(eq(creditCards.userId, userId), eq(creditCards.id, id)))
          .returning();
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_planning',
          entityId: id,
          detail: { count: 1 },
        });
        return row!;
      })
    );
    return c.json(creditCardJson(saved));
  });
  app.delete('/api/credit/cards/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const [saved] = await db
      .update(creditCards)
      .set({ archivedAt: new Date() })
      .where(and(eq(creditCards.userId, userId), eq(creditCards.id, id)))
      .returning();
    if (!saved) throw new HttpError(404, 'Credit card not found');
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'credit_card',
      entityId: id,
      detail: { mode: 'archive' },
    });
    return c.json(creditCardJson(saved));
  });
  app.post('/api/credit/cards/:id/restore', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const [saved] = await db
      .update(creditCards)
      .set({ archivedAt: null })
      .where(and(eq(creditCards.userId, userId), eq(creditCards.id, id)))
      .returning();
    if (!saved) throw new HttpError(404, 'Credit card not found');
    await recordAudit(db, { userId, action: 'restore', entity: 'credit_card', entityId: id });
    return c.json(creditCardJson(saved));
  });
  app.post('/api/credit/entries/bulk', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(creditEntryBulkSchema, {
      entries: parseBulkItems(await readJson(c), ['entries', 'items']),
    });
    if (new Set(input.entries.map((row) => row.id)).size !== input.entries.length)
      throw new HttpError(400, 'Duplicate movement identifiers.');
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const rows = [];
        for (const row of input.entries)
          rows.push(await saveEntry(tx, userId, row.id, row.entry, false));
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_entry',
          detail: { count: rows.length },
        });
        return rows;
      })
    );
    return c.json(saved.map(creditEntryJson), 201);
  });
  app.patch('/api/credit/entries/:id', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(creditEntryInputSchema, await readJson(c));
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const row = await saveEntry(tx, userId, c.req.param('id'), input, true);
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_entry',
          entityId: row.id,
        });
        return row;
      })
    );
    return c.json(creditEntryJson(saved));
  });
  app.delete('/api/credit/entries/:id', async (c) => {
    const { db, userId } = actor(c);
    await write(() =>
      db.transaction(async (tx) => {
        const [entry] = await tx
          .select()
          .from(creditEntries)
          .where(and(eq(creditEntries.userId, userId), eq(creditEntries.id, c.req.param('id'))));
        if (!entry) throw new HttpError(404, 'Card movement not found');
        await ownedCard(tx, userId, entry.cardId);
        if (entry.transferId)
          throw new HttpError(400, 'Remove both sides using the balance transfer form.');
        await tx
          .delete(creditEntries)
          .where(and(eq(creditEntries.id, entry.id), eq(creditEntries.userId, userId)));
        await deleteCashSide(tx, userId, entry.contributionId);
        await recordAudit(tx, {
          userId,
          action: 'delete',
          entity: 'credit_entry',
          entityId: entry.id,
        });
      })
    );
    return c.body(null, 204);
  });
  const statementSaveSchema = z.object({
    id: z.string().uuid(),
    statement: creditStatementInputSchema,
  });
  app.post('/api/credit/statements', async (c) => {
    const { db, userId } = actor(c);
    const { id, statement } = parseInput(statementSaveSchema, await readJson(c));
    const card = await ownedCard(db, userId, statement.cardId);
    if (statement.statementOn > londonDate() || statement.statementOn < card.openedOn)
      throw new HttpError(400, 'Choose a statement closing date between opening and today.');
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const [row] = await tx
          .insert(creditStatements)
          .values({ id, userId, ...statement })
          .onConflictDoUpdate({
            target: [creditStatements.cardId, creditStatements.statementOn],
            set: statement,
          })
          .returning();
        if (!row) throw new Error('Statement was not saved');
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_statement',
          entityId: row.id,
        });
        return row;
      })
    );
    return c.json(creditStatementJson(saved));
  });
  app.post('/api/credit/cards/:id/statements', async (c) => {
    const { db, userId } = actor(c);
    const cardId = c.req.param('id');
    const card = await ownedCard(db, userId, cardId);
    const input = parseInput(
      z
        .object({
          statementOn: calendarDateSchema,
          dueOn: calendarDateSchema.optional(),
          balancePence: z.number().int().min(-2_147_483_647).max(2_147_483_647),
          minimumPence: z.number().int().min(0).max(2_147_483_647).default(0),
          note: z.string().trim().max(2000).nullable().optional(),
        })
        .strict(),
      await readJson(c)
    );
    if (input.statementOn > londonDate() || input.statementOn < card.openedOn)
      throw new HttpError(400, 'Choose a statement closing date between opening and today.');
    const dueOn = input.dueOn ?? addCalendarDays(input.statementOn, card.paymentDueDays);
    if (dueOn < input.statementOn)
      throw new HttpError(400, 'Due date cannot be before statement closing date.');
    const statementData = {
      cardId,
      statementOn: input.statementOn,
      dueOn,
      balancePence: input.balancePence,
      minimumPence: input.minimumPence,
      note: input.note ?? null,
    };
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const [row] = await tx
          .insert(creditStatements)
          .values({ id: crypto.randomUUID(), userId, ...statementData })
          .onConflictDoUpdate({
            target: [creditStatements.cardId, creditStatements.statementOn],
            set: statementData,
          })
          .returning();
        if (!row) throw new Error('Statement was not saved');
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_statement',
          entityId: row.id,
          detail: { cardId, statementOn: input.statementOn, dueOn },
        });
        return row;
      })
    );
    return c.json(creditStatementJson(saved));
  });
  app.patch('/api/credit/statements/:id', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(creditStatementInputSchema, await readJson(c));
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(creditStatements)
          .where(
            and(eq(creditStatements.userId, userId), eq(creditStatements.id, c.req.param('id')))
          );
        if (!existing) throw new HttpError(404, 'Card statement not found');
        if (input.cardId !== existing.cardId)
          throw new HttpError(400, 'Statements cannot be moved to another card.');
        const card = await ownedCard(tx, userId, input.cardId);
        if (input.statementOn > londonDate() || input.statementOn < card.openedOn)
          throw new HttpError(400, 'Choose a valid statement closing date.');
        const payments = await tx
          .select()
          .from(creditEntries)
          .where(and(eq(creditEntries.userId, userId), eq(creditEntries.statementId, existing.id)));
        if (payments.some((entry) => entry.postedOn <= input.statementOn))
          throw new HttpError(
            400,
            'This closing date would put a linked repayment inside the statement. Reassign the repayment first.'
          );
        const [row] = await tx
          .update(creditStatements)
          .set(input)
          .where(and(eq(creditStatements.userId, userId), eq(creditStatements.id, existing.id)))
          .returning();
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_statement',
          entityId: existing.id,
        });
        return row!;
      })
    );
    return c.json(creditStatementJson(saved));
  });
  app.delete('/api/credit/statements/:id', async (c) => {
    const { db, userId } = actor(c);
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(creditStatements)
        .where(
          and(eq(creditStatements.userId, userId), eq(creditStatements.id, c.req.param('id')))
        );
      if (!existing) throw new HttpError(404, 'Card statement not found');
      await ownedCard(tx, userId, existing.cardId);
      await tx
        .update(creditEntries)
        .set({ statementId: null })
        .where(and(eq(creditEntries.userId, userId), eq(creditEntries.statementId, existing.id)));
      await tx
        .delete(creditStatements)
        .where(and(eq(creditStatements.userId, userId), eq(creditStatements.id, existing.id)));
      await recordAudit(tx, {
        userId,
        action: 'delete',
        entity: 'credit_statement',
        entityId: existing.id,
      });
    });
    return c.body(null, 204);
  });
  const saveTransfer = async (c: Context<ApiEnv>) => {
    const { db, userId } = actor(c);
    const input = parseInput(creditTransferSchema, await readJson(c));
    if (c.req.method === 'PATCH' && c.req.param('id') !== input.id)
      throw new HttpError(400, 'The transfer identifier cannot change.');
    const saved = await write(() =>
      db.transaction(async (tx) => {
        const entries: { id: string; entry: CreditEntryInput }[] = [
          {
            id: `${input.id}:out`,
            entry: creditEntryInputSchema.parse({
              cardId: input.fromCardId,
              amountPence: -input.amountPence,
              kind: 'transfer_out',
              postedOn: input.sentOn,
              status: input.isPlanned ? 'planned' : 'posted',
              transferId: input.id,
              note: input.note,
            }),
          },
          {
            id: `${input.id}:in`,
            entry: creditEntryInputSchema.parse({
              cardId: input.toCardId,
              amountPence: input.amountPence,
              kind: 'transfer_in',
              postedOn: input.receivedOn,
              status: input.isPlanned ? 'planned' : 'posted',
              transferId: input.id,
              note: input.note,
            }),
          },
        ];
        if (input.feePence)
          entries.push({
            id: `${input.id}:fee`,
            entry: creditEntryInputSchema.parse({
              cardId: input.toCardId,
              amountPence: input.feePence,
              kind: 'fee',
              postedOn: input.receivedOn,
              status: input.isPlanned ? 'planned' : 'posted',
              transferId: input.id,
              note: 'Balance transfer fee',
            }),
          });
        const previous = await tx
          .select()
          .from(creditEntries)
          .where(and(eq(creditEntries.userId, userId), eq(creditEntries.transferId, input.id)));
        if (c.req.method === 'PATCH') {
          if (previous.length < 2) throw new HttpError(404, 'Balance transfer not found');
          for (const prior of previous) await ownedCard(tx, userId, prior.cardId);
          await tx
            .delete(creditEntries)
            .where(and(eq(creditEntries.userId, userId), eq(creditEntries.transferId, input.id)));
        } else if (previous.length && previous.length !== entries.length)
          throw new HttpError(409, 'This transfer was saved with a different fee.');
        const rows = [];
        for (const item of entries) {
          await validateEntry(tx, userId, item.entry);
          const [existing] = await tx
            .select()
            .from(creditEntries)
            .where(and(eq(creditEntries.userId, userId), eq(creditEntries.id, item.id)));
          if (existing) {
            const value = creditEntryInputSchema.parse(creditEntryJson(existing));
            if (
              !Object.entries(item.entry).every(
                ([key, value2]) => value[key as keyof typeof value] === value2
              )
            )
              throw new HttpError(409, 'Transfer already exists with different details.');
            rows.push(existing);
          } else {
            const [row] = await tx
              .insert(creditEntries)
              .values({ id: item.id, userId, ...item.entry })
              .returning();
            rows.push(row!);
          }
        }
        await recordAudit(tx, {
          userId,
          action: 'bulk_update',
          entity: 'credit_transfer',
          entityId: input.id,
          detail: { count: rows.length },
        });
        return rows;
      })
    );
    return c.json(saved.map(creditEntryJson), c.req.method === 'PATCH' ? 200 : 201);
  };
  app.post('/api/credit/transfers', saveTransfer);
  app.patch('/api/credit/transfers/:id', saveTransfer);
  app.delete('/api/credit/transfers/:id', async (c) => {
    const { db, userId } = actor(c);
    await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(creditEntries)
        .where(
          and(eq(creditEntries.userId, userId), eq(creditEntries.transferId, c.req.param('id')))
        );
      for (const entry of existing) await ownedCard(tx, userId, entry.cardId);
      const rows = await tx
        .delete(creditEntries)
        .where(
          and(eq(creditEntries.userId, userId), eq(creditEntries.transferId, c.req.param('id')))
        )
        .returning();
      if (!rows.length) throw new HttpError(404, 'Balance transfer not found');
      await recordAudit(tx, {
        userId,
        action: 'delete',
        entity: 'credit_transfer',
        entityId: c.req.param('id'),
        detail: { count: rows.length },
      });
    });
    return c.body(null, 204);
  });
}
