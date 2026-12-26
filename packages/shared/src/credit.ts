import { z } from 'zod';
import {
  addCalendarDays,
  addCalendarMonths,
  calendarDaysBetween,
  daysInCalendarMonth,
} from './calendar';
import { accountSchema, calendarDateSchema, providerSchema } from './savings';
import { creditRepaymentPlanningSchema } from './credit-planning';

export const creditMoneySchema = z.number().int().min(-2_147_483_647).max(2_147_483_647);
const apr = z.number().int().min(0).max(99999);
const nullableText = z.string().trim().max(2000).nullable().default(null);
const cardFields = z.object({
  name: z.string().trim().min(1).max(120),
  issuer: z.string().trim().min(1).max(120),
  colour: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default('#386b52'),
  network: z.enum(['visa', 'mastercard', 'amex', 'other']).default('visa'),
  lastFour: z
    .string()
    .regex(/^\d{4}$/)
    .nullable()
    .default(null),
  creditLimitPence: creditMoneySchema.positive(),
  openedOn: calendarDateSchema,
  openingRecordedOn: calendarDateSchema,
  openingBalancePence: creditMoneySchema.default(0),
  openingBalanceTiming: z.enum(['start_of_day', 'closing']).default('closing'),
  purchaseAprBps: apr.default(0),
  balanceTransferAprBps: apr.nullable().default(null),
  purchasePromoAprBps: apr.nullable().default(null),
  purchasePromoEndsOn: calendarDateSchema.nullable().default(null),
  transferPromoAprBps: apr.nullable().default(null),
  transferPromoEndsOn: calendarDateSchema.nullable().default(null),
  statementDay: z.number().int().min(1).max(31).nullable().default(null),
  paymentDueDays: z.number().int().min(1).max(60).default(25),
  directDebit: z.enum(['none', 'minimum', 'full', 'fixed']).default('none'),
  directDebitAmountPence: creditMoneySchema.positive().nullable().default(null),
  directDebitAccountId: z.string().min(1).nullable().optional(),
  expectedMonthlyRepaymentPence: creditMoneySchema.nonnegative().nullable().optional(),
  externalAccountId: z.string().trim().min(1).max(200).nullable().optional(),
  syncSource: z.enum(['emma', 'enable_banking', 'manual', 'api']).nullable().optional(),
  lastSyncedAt: z.string().datetime().nullable().optional(),
  connectionStatus: z.enum(['working', 'bank_down', 'needs_renewal', 'manual']).default('manual'),
  connectionCheckedAt: z.string().datetime().nullable().optional(),
  status: z.enum(['active', 'frozen', 'closed']).default('active'),
  notes: nullableText,
  archivedAt: z.string().datetime().nullable().default(null),
  repaymentPlanning: creditRepaymentPlanningSchema.nullable().optional(),
});
function cardRefine(card: z.infer<typeof cardFields>, ctx: z.RefinementCtx) {
  const planning = card.repaymentPlanning;
  if (
    planning &&
    (planning.installments.some((plan) => plan.dates.some((date) => date.dueOn < card.openedOn)) ||
      (planning.payoffOn != null && planning.payoffOn < card.openedOn) ||
      planning.months.some((row) => row.month < card.openedOn.slice(0, 7)))
  )
    ctx.addIssue({
      code: 'custom',
      path: ['repaymentPlanning'],
      message: 'Plan payments cannot be before the card opened.',
    });
  if (card.openingRecordedOn < card.openedOn)
    ctx.addIssue({
      code: 'custom',
      path: ['openingRecordedOn'],
      message: 'Opening balance date cannot precede the card opening date.',
    });
  if (card.directDebit === 'fixed' && !card.directDebitAmountPence)
    ctx.addIssue({
      code: 'custom',
      path: ['directDebitAmountPence'],
      message: 'Enter your fixed Direct Debit amount.',
    });
  for (const [amount, end] of [
    [card.purchasePromoAprBps, card.purchasePromoEndsOn],
    [card.transferPromoAprBps, card.transferPromoEndsOn],
  ])
    if ((amount == null) !== (end == null))
      ctx.addIssue({
        code: 'custom',
        message: 'A promotional rate needs both a rate and an end date.',
      });
}
export const creditCardCreateSchema = cardFields.superRefine(cardRefine);
export const creditCardSchema = cardFields
  .extend({
    id: z.string().min(1),
    userId: z.string().min(1),
    createdAt: z.string().datetime(),
    repaymentVersion: z.number().int().positive().default(1),
  })
  .superRefine(cardRefine);
export type CreditCardInput = z.infer<typeof creditCardCreateSchema>;
export type CreditCard = z.infer<typeof creditCardSchema>;

export const CREDIT_ENTRY_LABELS = {
  purchase: 'Purchase',
  payment: 'Repayment',
  refund: 'Refund',
  interest: 'Interest charged',
  fee: 'Fee',
  cash_advance: 'Cash advance',
  transfer_in: 'Balance transfer in',
  transfer_out: 'Balance transfer out',
  adjustment: 'Adjustment',
} as const;
export const creditEntryKinds = [
  'purchase',
  'payment',
  'refund',
  'interest',
  'fee',
  'cash_advance',
  'transfer_in',
  'transfer_out',
  'adjustment',
] as const;
const entryFields = z.object({
  cardId: z.string().min(1),
  kind: z.enum(creditEntryKinds),
  amountPence: creditMoneySchema.refine((value) => value !== 0, 'Enter a non-zero amount.'),
  postedOn: calendarDateSchema,
  status: z.enum(['posted', 'pending', 'planned']).default('posted'),
  merchant: z.string().trim().max(160).nullable().default(null),
  category: z.string().trim().max(80).nullable().default(null),
  note: nullableText,
  statementId: z.string().min(1).nullable().default(null),
  fundingAccountId: z.string().min(1).nullable().default(null),
  debitedOn: calendarDateSchema.nullable().default(null),
  transferId: z.string().min(1).nullable().default(null),
});
function entryRefine(entry: z.infer<typeof entryFields>, ctx: z.RefinementCtx) {
  const reduces = ['payment', 'refund', 'transfer_out'].includes(entry.kind);
  if (entry.kind !== 'adjustment' && (reduces ? entry.amountPence > 0 : entry.amountPence < 0))
    ctx.addIssue({
      code: 'custom',
      path: ['amountPence'],
      message: 'Amount sign must match the card movement.',
    });
  if (entry.statementId && entry.kind !== 'payment')
    ctx.addIssue({ code: 'custom', message: 'Only repayments can be assigned to a statement.' });
  if (
    entry.fundingAccountId &&
    (entry.kind !== 'payment' || entry.status !== 'posted' || !entry.debitedOn)
  )
    ctx.addIssue({
      code: 'custom',
      message: 'Link a cash account only to a posted repayment with its debit date.',
    });
  if (!entry.fundingAccountId && entry.debitedOn)
    ctx.addIssue({ code: 'custom', message: 'Choose the cash account for this debit date.' });
  if (entry.debitedOn && entry.debitedOn > entry.postedOn)
    ctx.addIssue({
      code: 'custom',
      message: 'The cash debit cannot be after the card received the repayment.',
    });
}
export const creditEntryInputSchema = entryFields.superRefine(entryRefine);
export const creditEntrySchema = entryFields
  .extend({
    id: z.string().min(1),
    userId: z.string().min(1),
    contributionId: z.string().nullable().default(null),
    createdAt: z.string().datetime(),
  })
  .superRefine(entryRefine);
export const creditEntrySaveSchema = z.object({
  id: z.string().uuid(),
  entry: creditEntryInputSchema,
});
export const creditEntryBulkSchema = z.object({
  entries: z.array(creditEntrySaveSchema).min(1).max(200),
});
export type CreditEntryInput = z.infer<typeof creditEntryInputSchema>;
export type CreditEntry = z.infer<typeof creditEntrySchema>;

const statementFields = z.object({
  cardId: z.string().min(1),
  statementOn: calendarDateSchema,
  dueOn: calendarDateSchema,
  balancePence: creditMoneySchema,
  minimumPence: creditMoneySchema.nonnegative(),
  note: nullableText,
});
function statementRefine(statement: z.infer<typeof statementFields>, ctx: z.RefinementCtx) {
  if (statement.dueOn <= statement.statementOn)
    ctx.addIssue({
      code: 'custom',
      path: ['dueOn'],
      message: 'Payment due date must follow the statement closing date.',
    });
  if (statement.minimumPence > Math.max(0, statement.balancePence))
    ctx.addIssue({
      code: 'custom',
      path: ['minimumPence'],
      message: 'Minimum payment cannot exceed the statement debt.',
    });
}
export const creditStatementInputSchema = statementFields.superRefine(statementRefine);
export const creditStatementSchema = statementFields
  .extend({ id: z.string().min(1), userId: z.string().min(1), createdAt: z.string().datetime() })
  .superRefine(statementRefine);
export type CreditStatementInput = z.infer<typeof creditStatementInputSchema>;
export type CreditStatement = z.infer<typeof creditStatementSchema>;

export const creditBalanceSnapshotSources = ['manual', 'emma', 'api'] as const;
export const creditBalanceSnapshotSourceSchema = z.enum(creditBalanceSnapshotSources);
export type CreditBalanceSnapshotSource = z.infer<typeof creditBalanceSnapshotSourceSchema>;
const balanceSnapshotFields = z.object({
  cardId: z.string().min(1),
  recordedOn: calendarDateSchema,
  balancePence: creditMoneySchema,
  source: creditBalanceSnapshotSourceSchema.default('manual'),
  note: nullableText,
});
export const creditBalanceSnapshotInputSchema = balanceSnapshotFields;
export const creditBalanceSnapshotSchema = balanceSnapshotFields.extend({
  id: z.string().min(1),
  userId: z.string().min(1),
  createdAt: z.string().datetime(),
});
export type CreditBalanceSnapshotInput = z.infer<typeof creditBalanceSnapshotInputSchema>;
export type CreditBalanceSnapshot = z.infer<typeof creditBalanceSnapshotSchema>;
/**
 * Quick-update body, mirroring the savings balances bulk shape: one row
 * replaces that card's closing checkpoint for the day. Omitted source/note
 * keep the saved values on an upsert; a new row defaults to manual.
 */
function normalizeCreditBalanceBulkItem(raw: unknown): unknown {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  return {
    card_id: obj.card_id ?? obj.cardId,
    recorded_on: obj.recorded_on ?? obj.recordedOn,
    balance_pence: obj.balance_pence ?? obj.balancePence,
    ...(obj.source !== undefined ? { source: obj.source } : {}),
    ...(obj.note !== undefined ? { note: obj.note } : {}),
  };
}

export const creditBalanceSnapshotBulkItemSchema = z.preprocess(
  normalizeCreditBalanceBulkItem,
  z.object({
    card_id: z.string().min(1),
    recorded_on: calendarDateSchema,
    balance_pence: creditMoneySchema,
    source: creditBalanceSnapshotSourceSchema.optional(),
    note: z.string().trim().max(2000).nullable().optional(),
  })
);
export const creditBalanceSnapshotBulkSchema = z
  .array(creditBalanceSnapshotBulkItemSchema)
  .min(1)
  .max(50);
export const cardBalanceSnapshotInputSchema = z.object({
  recordedOn: calendarDateSchema,
  balancePence: creditMoneySchema,
  source: creditBalanceSnapshotSourceSchema.optional(),
  note: z.string().trim().max(2000).nullable().optional(),
});
export type CreditBalanceSnapshotBulkItem = z.infer<typeof creditBalanceSnapshotBulkItemSchema>;
export const creditTransferSchema = z
  .object({
    id: z.string().uuid(),
    fromCardId: z.string().min(1),
    toCardId: z.string().min(1),
    amountPence: creditMoneySchema.positive(),
    feePence: creditMoneySchema.nonnegative().default(0),
    sentOn: calendarDateSchema,
    receivedOn: calendarDateSchema,
    isPlanned: z.boolean().default(false),
    note: nullableText,
  })
  .refine(
    (value) => value.fromCardId !== value.toCardId && value.sentOn <= value.receivedOn,
    'Choose different cards with receipt on or after the send date.'
  );
export type CreditTransferInput = z.infer<typeof creditTransferSchema>;
export const creditOverviewSchema = z.object({
  asOf: calendarDateSchema,
  cards: z.array(creditCardSchema),
  entries: z.array(creditEntrySchema),
  statements: z.array(creditStatementSchema),
  balanceSnapshots: z.array(creditBalanceSnapshotSchema).default([]),
  accounts: z.array(accountSchema),
  providers: z.array(providerSchema),
});
export type CreditOverview = z.infer<typeof creditOverviewSchema>;

/**
 * A closing checkpoint replaces that day's movements; debt is positive, a
 * credit balance negative. Balance snapshots are closing checkpoints too.
 * On the same day a snapshot beats a statement, which beats the opening
 * checkpoint, so a quick update can correct either.
 */
export function creditBalance(
  card: CreditCard,
  entries: readonly CreditEntry[],
  statements: readonly CreditStatement[],
  asOf: string,
  snapshots: readonly CreditBalanceSnapshot[] = []
): number | null {
  const checkpoints = [
    {
      statementOn: card.openingRecordedOn,
      balancePence: card.openingBalancePence,
      includeDay: card.openingBalanceTiming === 'start_of_day',
      priority: 0,
    },
    ...statements
      .filter((row) => row.cardId === card.id)
      .map((row) => ({
        statementOn: row.statementOn,
        balancePence: row.balancePence,
        includeDay: false,
        priority: 1,
      })),
    ...snapshots
      .filter((row) => row.cardId === card.id)
      .map((row) => ({
        statementOn: row.recordedOn,
        balancePence: row.balancePence,
        includeDay: false,
        priority: 2,
      })),
  ]
    .filter((row) => row.statementOn <= asOf)
    .sort(
      (a, b) => a.statementOn.localeCompare(b.statementOn) || a.priority - b.priority
    );
  const anchor = checkpoints.at(-1);
  if (!anchor) return null;
  return (
    anchor.balancePence +
    entries
      .filter(
        (entry) =>
          entry.cardId === card.id &&
          entry.status === 'posted' &&
          (entry.postedOn > anchor.statementOn ||
            (anchor.includeDay && entry.postedOn === anchor.statementOn)) &&
          entry.postedOn <= asOf
      )
      .reduce((total, entry) => total + entry.amountPence, 0)
  );
}

export function creditStatementProgress(
  statement: CreditStatement,
  entries: readonly CreditEntry[],
  statements: readonly CreditStatement[],
  asOf: string
) {
  const next = statements
    .filter(
      (row) =>
        row.cardId === statement.cardId &&
        row.statementOn > statement.statementOn &&
        row.statementOn <= asOf
    )
    .sort((a, b) => a.statementOn.localeCompare(b.statementOn))[0];
  const payments = entries.filter(
    (entry) =>
      entry.cardId === statement.cardId &&
      entry.kind === 'payment' &&
      entry.status === 'posted' &&
      entry.postedOn > statement.statementOn &&
      entry.postedOn <= asOf &&
      (entry.statementId === statement.id ||
        (!entry.statementId && (!next || entry.postedOn <= next.statementOn)))
  );
  const paidPence = 0 - payments.reduce((total, entry) => total + entry.amountPence, 0);
  const onTimePence =
    0 -
    payments
      .filter((entry) => entry.postedOn <= statement.dueOn)
      .reduce((total, entry) => total + entry.amountPence, 0);
  const minimumRemainingPence = Math.max(0, statement.minimumPence - paidPence);
  const remainingPence = Math.max(0, statement.balancePence - paidPence);
  const status =
    remainingPence === 0
      ? 'paid'
      : minimumRemainingPence === 0
      ? 'minimum_met'
      : next
      ? 'superseded'
      : statement.dueOn < asOf
      ? 'overdue'
      : statement.dueOn === asOf
      ? 'due_today'
      : calendarDaysBetween(asOf, statement.dueOn) <= 7
      ? 'due_soon'
      : 'upcoming';
  return {
    paidPence,
    onTimePence,
    minimumRemainingPence,
    remainingPence,
    status,
    late: statement.dueOn < asOf && onTimePence < statement.minimumPence,
    daysUntilDue: calendarDaysBetween(asOf, statement.dueOn),
  };
}
export function creditCardFigures(
  card: CreditCard,
  entries: readonly CreditEntry[],
  statements: readonly CreditStatement[],
  asOf: string,
  snapshots: readonly CreditBalanceSnapshot[] = []
) {
  const balancePence = creditBalance(card, entries, statements, asOf, snapshots);
  const debtPence = Math.max(0, balancePence ?? 0);
  const pendingPence = entries
    .filter(
      (entry) => entry.cardId === card.id && entry.status === 'pending' && entry.postedOn <= asOf
    )
    .reduce((sum, entry) => sum + Math.max(0, entry.amountPence), 0);
  const latest =
    statements
      .filter((row) => row.cardId === card.id && row.statementOn <= asOf)
      .sort((a, b) => b.statementOn.localeCompare(a.statementOn))[0] ?? null;
  return {
    balancePence,
    debtPence,
    creditPence: Math.max(0, -(balancePence ?? 0)),
    pendingPence,
    availablePence: Math.max(0, card.creditLimitPence - (balancePence ?? 0) - pendingPence),
    utilisationBps: Number(
      (BigInt(debtPence) * 10000n + BigInt(Math.floor(card.creditLimitPence / 2))) /
        BigInt(card.creditLimitPence)
    ),
    overLimitPence: Math.max(0, debtPence + pendingPence - card.creditLimitPence),
    latestStatement: latest,
    payment: latest ? creditStatementProgress(latest, entries, statements, asOf) : null,
  };
}
export function creditTotals(
  cards: readonly CreditCard[],
  entries: readonly CreditEntry[],
  statements: readonly CreditStatement[],
  asOf: string,
  snapshots: readonly CreditBalanceSnapshot[] = []
) {
  const rows = cards.map((card) => ({
    card,
    ...creditCardFigures(card, entries, statements, asOf, snapshots),
  }));
  const transitPence = creditInTransit(cards, entries, asOf);
  const debtPence = rows.reduce((sum, row) => sum + row.debtPence, 0) + transitPence;
  const creditPence = rows.reduce((sum, row) => sum + row.creditPence, 0);
  const limitPence = rows
    .filter((row) => row.card.status !== 'closed' && !row.card.archivedAt)
    .reduce((sum, row) => sum + row.card.creditLimitPence, 0);
  const activeDebt = rows
    .filter((row) => row.card.status !== 'closed' && !row.card.archivedAt)
    .reduce((sum, row) => sum + row.debtPence, 0);
  return {
    rows,
    debtPence,
    transitPence,
    creditPence,
    netDebtPence: debtPence - creditPence,
    limitPence,
    utilisationBps: limitPence ? Number((BigInt(activeDebt) * 10000n) / BigInt(limitPence)) : null,
    minimumDuePence: rows.reduce(
      (sum, row) =>
        sum + (row.payment?.status === 'superseded' ? 0 : row.payment?.minimumRemainingPence ?? 0),
      0
    ),
  };
}
/** A balance transfer is still debt while it is between two tracked cards. */
export function creditInTransit(
  cards: readonly Pick<CreditCard, 'id'>[],
  entries: readonly CreditEntry[],
  asOf: string
) {
  const ids = new Set(cards.map((card) => card.id));
  return entries
    .filter(
      (entry) =>
        entry.kind === 'transfer_out' &&
        entry.status === 'posted' &&
        entry.postedOn <= asOf &&
        entry.transferId &&
        ids.has(entry.cardId)
    )
    .reduce((sum, entry) => {
      const incoming = entries.find(
        (row) =>
          row.transferId === entry.transferId &&
          row.kind === 'transfer_in' &&
          row.status === 'posted' &&
          ids.has(row.cardId)
      );
      return sum + (incoming && incoming.postedOn > asOf ? -entry.amountPence : 0);
    }, 0);
}
export function creditSpending(entries: readonly CreditEntry[], from: string, to: string) {
  const posted = entries.filter(
    (entry) => entry.status === 'posted' && entry.postedOn >= from && entry.postedOn <= to
  );
  const sum = (kinds: readonly CreditEntry['kind'][]) =>
    posted
      .filter((entry) => !entry.transferId && kinds.includes(entry.kind))
      .reduce((sum, entry) => sum + entry.amountPence, 0);
  const categories: Record<string, number> = {};
  for (const entry of posted.filter((row) => ['purchase', 'refund'].includes(row.kind))) {
    const key = entry.category ?? 'Uncategorised';
    categories[key] = (categories[key] ?? 0) + entry.amountPence;
  }
  return {
    spendingPence: sum(['purchase', 'cash_advance', 'refund']),
    paymentsPence: 0 - sum(['payment']),
    interestPence: sum(['interest']),
    feesPence: posted
      .filter((row) => row.kind === 'fee')
      .reduce((sum, row) => sum + row.amountPence, 0),
    categories,
  };
}
export function creditReconciliation(
  card: CreditCard,
  statements: readonly CreditStatement[],
  entries: readonly CreditEntry[]
) {
  const result: Record<string, number | null> = {};
  const opening = {
    statementOn: card.openingRecordedOn,
    balancePence: card.openingBalancePence,
    includeDay: card.openingBalanceTiming === 'start_of_day',
  };
  let prior: typeof opening | null = null;
  for (const statement of statements
    .filter((row) => row.cardId === card.id)
    .sort((a, b) => a.statementOn.localeCompare(b.statementOn))) {
    if (
      opening.statementOn <= statement.statementOn &&
      (!prior || opening.statementOn > prior.statementOn)
    )
      prior = opening;
    const anchor = prior;
    result[statement.id] =
      !anchor || (statement.statementOn === anchor.statementOn && !anchor.includeDay)
        ? null
        : statement.balancePence -
          (anchor.balancePence +
            entries
              .filter(
                (entry) =>
                  entry.cardId === card.id &&
                  entry.status === 'posted' &&
                  (entry.postedOn > anchor.statementOn ||
                    (anchor.includeDay && entry.postedOn === anchor.statementOn)) &&
                  entry.postedOn <= statement.statementOn
              )
              .reduce((sum, row) => sum + row.amountPence, 0));
    prior = { ...statement, includeDay: false };
  }
  return result;
}
/** Approximate fixed-rate monthly plan. BigInt rounds each month's interest up to integer pence. */
export function creditPayoff(
  balancePence: number,
  aprBps: number,
  monthlyPence: number,
  from: string
) {
  if (
    !Number.isSafeInteger(balancePence) ||
    !Number.isInteger(aprBps) ||
    aprBps < 0 ||
    !Number.isSafeInteger(monthlyPence) ||
    monthlyPence <= 0
  )
    return null;
  let balance = BigInt(Math.max(0, balancePence));
  let interest = 0n;
  let months = 0;
  while (balance > 0n && months < 600) {
    const charge = (balance * BigInt(aprBps) + 119999n) / 120000n;
    if (BigInt(monthlyPence) <= charge)
      return { months: null, interestPence: null, debtFreeOn: null };
    balance = balance + charge - BigInt(monthlyPence);
    interest += charge;
    months++;
  }
  return balance > 0n
    ? { months: null, interestPence: null, debtFreeOn: null }
    : { months, interestPence: Number(interest), debtFreeOn: addCalendarMonths(from, months) };
}
export const suggestedDueDate = (statementOn: string, card: Pick<CreditCard, 'paymentDueDays'>) =>
  addCalendarDays(statementOn, card.paymentDueDays);
export function suggestedStatementDate(card: Pick<CreditCard, 'statementDay'>, asOf: string) {
  if (!card.statementDay) return asOf;
  const dateInMonth = (month: string) =>
    `${month.slice(0, 7)}-${String(
      Math.min(card.statementDay!, daysInCalendarMonth(month))
    ).padStart(2, '0')}`;
  const thisMonth = dateInMonth(asOf);
  return thisMonth <= asOf
    ? thisMonth
    : dateInMonth(addCalendarMonths(`${asOf.slice(0, 7)}-01`, -1));
}
