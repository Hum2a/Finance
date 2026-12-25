import {
  bills,
  billRevisions,
  billOccurrencesTable,
  billAllocations,
  billAttention,
  type FinanceAuthDb,
} from '@finance/db';
import { billConfigSchema, billDates, type Backup } from '@finance/shared';
import { eq } from 'drizzle-orm';
import { billsBackup } from '../bills/routes';
import { HttpError } from '../savings/http';
type Store = Pick<FinanceAuthDb, 'select' | 'insert' | 'delete'>;
const sections = [
  'bills',
  'billRevisions',
  'billOccurrences',
  'billAllocations',
  'billAttention',
] as const;
export function assertBillsBackup(backup: Backup) {
  const present = sections.filter((key) => backup[key] !== undefined);
  if (present.length && present.length !== sections.length)
    throw new HttpError(400, 'Include all five bills sections, or none.');
  if (!present.length) return;
  const unique = <T extends { id: string }>(rows: T[]) => {
    const ids = new Set(rows.map((r) => r.id));
    if (ids.size !== rows.length)
      throw new HttpError(400, 'Duplicate bills record id.');
    return ids;
  };
  const ids = unique(backup.bills!),
    revs = unique(backup.billRevisions!),
    occurrences = unique(backup.billOccurrences!);
  unique(backup.billAllocations!);
  unique(backup.billAttention!);
  const accounts = new Set(backup.accounts.map((a) => a.id)),
    cards = new Set(backup.creditCards?.map((c) => c.id));
  const categories = new Set(backup.categories?.map((c) => c.id)),
    goals = new Set(backup.goals?.map((g) => g.id));
  const days = new Set<string>();
  if (
    backup.bills!.some(
      (b) => !backup.billRevisions!.some((r) => r.billId === b.id)
    )
  )
    throw new HttpError(400, 'Every bill needs a schedule revision.');
  for (const b of backup.bills!) {
    const flags = new Set(
      backup
        .billRevisions!.filter((r) => r.billId === b.id)
        .map((r) => r.config.template)
    );
    if (flags.size !== 1)
      throw new HttpError(
        400,
        'A commitment cannot switch between a template and a payment schedule.'
      );
  }
  for (const r of backup.billRevisions!) {
    if (!ids.has(r.billId))
      throw new HttpError(400, 'Bill revision parent is missing.');
    const day = `${r.billId}:${r.effectiveFrom}`;
    if (days.has(day))
      throw new HttpError(400, 'Duplicate bill revision date.');
    days.add(day);
    const c = billConfigSchema.parse(r.config);
    if (
      (c.source &&
        !(c.source.kind === 'account' ? accounts : cards).has(c.source.id)) ||
      (c.categoryId && !categories.has(c.categoryId)) ||
      (c.reserveAccountId && !accounts.has(c.reserveAccountId)) ||
      (c.goalId && !goals.has(c.goalId))
    )
      throw new HttpError(
        400,
        'A bill references a missing payment source, category or goal.'
      );
  }
  for (const o of backup.billOccurrences!)
    if (
      !ids.has(o.billId) ||
      !revs.has(o.revisionId) ||
      !backup.billRevisions!.some(
        (r) => r.id === o.revisionId && r.billId === o.billId
      ) ||
      o.id !== `${o.revisionId}:${o.ordinal}`
    )
      throw new HttpError(400, 'Bill occurrence parent or key is invalid.');
  for (const o of backup.billOccurrences!) {
    const revision = backup.billRevisions!.find((r) => r.id === o.revisionId)!;
    if (revision.config.template)
      throw new HttpError(400, 'Templates cannot contain payment occurrences.');
    const config = billConfigSchema.parse({
      ...revision.config,
      pauseFrom: null,
      pauseUntil: null,
      cancellation: 'none',
      cancellationOn: null,
      endOn: null,
    });
    if (
      !billDates(config, o.originalOn, o.originalOn).some(
        (d) => d.ordinal === o.ordinal
      ) ||
      o.originalOn < revision.effectiveFrom ||
      backup.billRevisions!.some(
        (r) =>
          r.billId === o.billId &&
          r.effectiveFrom > revision.effectiveFrom &&
          r.effectiveFrom <= o.originalOn
      )
    )
      throw new HttpError(
        400,
        'Bill occurrence does not belong to its original schedule.'
      );
  }
  const allocated = new Map<string, number>();
  for (const a of backup.billAllocations!) {
    if (!occurrences.has(a.occurrenceId))
      throw new HttpError(400, 'Bill payment occurrence is missing.');
    if (a.reconciledOnly) continue;
    const cash = a.transactionId
        ? backup.transactions?.find((t) => t.id === a.transactionId)
        : null,
      card = a.creditEntryId
        ? backup.creditEntries?.find((e) => e.id === a.creditEntryId)
        : null;
    if (
      (!cash && !card) ||
      (cash &&
        (cash.contributionId ||
          (a.kind === 'payment'
            ? cash.amountPence >= 0
            : cash.amountPence <= 0))) ||
      (card &&
        (card.status !== 'posted' ||
          (a.kind === 'payment'
            ? !['purchase', 'fee'].includes(card.kind)
            : card.kind !== 'refund')))
    )
      throw new HttpError(
        400,
        'Bill payment evidence is missing or ineligible.'
      );
    if (
      cash?.categoryId &&
      backup.categories?.some(
        (c) =>
          c.id === cash.categoryId &&
          (c.kind === 'transfer' ||
            (a.kind === 'payment' && c.kind === 'income'))
      )
    )
      throw new HttpError(
        400,
        'Bill payment evidence cannot be a transfer or income.'
      );
    const key = `${cash ? 'cash' : 'card'}:${
        a.transactionId ?? a.creditEntryId
      }`,
      total = (allocated.get(key) ?? 0) + a.amountPence;
    allocated.set(key, total);
    if (total > Math.abs((cash ?? card)!.amountPence))
      throw new HttpError(400, 'Bill evidence is over-allocated.');
  }
}
export async function saveBills(db: Store, userId: string) {
  const saved = await billsBackup(db, userId);
  await db.delete(billAllocations).where(eq(billAllocations.userId, userId));
  await db
    .delete(billOccurrencesTable)
    .where(eq(billOccurrencesTable.userId, userId));
  await db.delete(billRevisions).where(eq(billRevisions.userId, userId));
  await db.delete(bills).where(eq(bills.userId, userId));
  await db.delete(billAttention).where(eq(billAttention.userId, userId));
  return saved;
}
export async function restoreBills(
  db: Store,
  userId: string,
  backup: Backup,
  saved: Awaited<ReturnType<typeof saveBills>>,
  retained: {
    categories: Backup['categories'];
    transactions: Backup['transactions'];
    goals: Backup['goals'];
  }
) {
  const data =
    backup.bills !== undefined
      ? backup
      : {
          ...backup,
          ...saved,
          categories: backup.categories ?? retained.categories,
          transactions: backup.transactions ?? retained.transactions,
          goals: backup.goals ?? retained.goals,
        };
  assertBillsBackup(data);
  const owned = <T extends object>(rows: readonly T[]) =>
    rows.map((r) => ({ ...r, userId }));
  if (data.bills?.length) await db.insert(bills).values(owned(data.bills));
  if (data.billRevisions?.length)
    await db.insert(billRevisions).values(owned(data.billRevisions));
  if (data.billOccurrences?.length)
    await db.insert(billOccurrencesTable).values(owned(data.billOccurrences));
  if (data.billAllocations?.length)
    await db.insert(billAllocations).values(owned(data.billAllocations));
  if (data.billAttention?.length)
    await db.insert(billAttention).values(owned(data.billAttention));
}
