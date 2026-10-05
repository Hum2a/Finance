import { z } from 'zod';
import { billSummary, type BillOccurrence } from './bills';
import { addCalendarDays } from './calendar';

export const billViewPreferencesSchema = z.object({
  layout: z.enum(['cards', 'list', 'compact']).catch('cards').default('cards'),
  accent: z.enum(['green', 'blue', 'violet', 'amber']).catch('green').default('green'),
  sort: z
    .enum(['date', 'date_desc', 'amount_desc', 'amount_asc', 'name', 'attention'])
    .catch('date')
    .default('date'),
  horizon: z.enum(['7', '30', '90', '365']).catch('30').default('30'),
  amount: z.enum(['all', 'small', 'medium', 'large', 'unknown']).catch('all').default('all'),
  importance: z.enum(['all', 'essential', 'optional']).catch('all').default('all'),
  frequency: z
    .enum(['all', 'once', 'days', 'weeks', 'months', 'years', 'dates'])
    .catch('all')
    .default('all'),
  method: z
    .enum(['all', 'direct_debit', 'card', 'standing_order', 'manual', 'unknown'])
    .catch('all')
    .default('all'),
  showSnoozed: z.boolean().catch(false).default(false),
});
export type BillViewPreferences = z.infer<typeof billViewPreferencesSchema>;

/** Earlier unresolved collections stay visible; settled history stays in its date window. */
export function billUpcomingWindow(
  rows: readonly BillOccurrence[],
  today: string,
  days: number,
  includeSettled = false
) {
  const end = addCalendarDays(today, days);
  return rows.filter((row) => {
    const settled = ['paid', 'skipped', 'waived'].includes(row.status);
    return row.dueOn <= end && (!settled || (includeSettled && row.dueOn >= today));
  });
}

export function matchesBillAmount(amount: number | null, filter: BillViewPreferences['amount']) {
  if (filter === 'all') return true;
  if (filter === 'unknown') return amount == null;
  if (amount == null) return false;
  return filter === 'small'
    ? amount < 2000
    : filter === 'medium'
    ? amount >= 2000 && amount < 10000
    : amount >= 10000;
}
type SortItem = {
  id: string;
  name: string;
  dueOn: string | null;
  amountPence: number | null;
  status: string;
};
const attentionRank = (s: string) =>
  [
    'failed',
    'unpaid',
    'needs_confirmation',
    'partial',
    'due',
    'upcoming',
    'paid',
    'skipped',
    'waived',
  ].indexOf(s);
/** Unknown costs/dates sort last in either direction; ties are stable across refreshes. */
export function compareBillDisplay(a: SortItem, b: SortItem, sort: BillViewPreferences['sort']) {
  const dates = () =>
    a.dueOn == null
      ? b.dueOn == null
        ? 0
        : 1
      : b.dueOn == null
      ? -1
      : (sort === 'date_desc' ? -1 : 1) * a.dueOn.localeCompare(b.dueOn);
  let order = 0;
  if (sort === 'name') order = a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  else if (sort === 'amount_asc' || sort === 'amount_desc')
    order =
      a.amountPence == null
        ? b.amountPence == null
          ? 0
          : 1
        : b.amountPence == null
        ? -1
        : (sort === 'amount_desc' ? -1 : 1) * (a.amountPence - b.amountPence);
  else if (sort === 'attention')
    order =
      (attentionRank(a.status) < 0 ? 9 : attentionRank(a.status)) -
      (attentionRank(b.status) < 0 ? 9 : attentionRank(b.status));
  return (
    order ||
    dates() ||
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
    a.id.localeCompare(b.id)
  );
}

export function billInsights(rows: readonly BillOccurrence[]) {
  const summary = billSummary(rows);
  const refundsPence = rows.reduce((sum, r) => sum + r.refundsPence, 0);
  const reimbursementsPence = rows.reduce((sum, r) => sum + r.reimbursementsPence, 0);
  const settledCount = rows.filter(
    (r) => r.status === 'paid' || r.status === 'waived' || r.status === 'skipped'
  ).length;
  const group = (key: (r: BillOccurrence) => string) => {
    const groups = new Map<string, BillOccurrence[]>();
    for (const row of rows) {
      const k = key(row);
      groups.set(k, [...(groups.get(k) ?? []), row]);
    }
    return [...groups]
      .map(([id, entries]) => ({ id, count: entries.length, ...billSummary(entries) }))
      .sort((a, b) => b.expectedPence - a.expectedPence || a.id.localeCompare(b.id));
  };
  return {
    ...summary,
    refundsPence,
    reimbursementsPence,
    netPaidPence: summary.paidPence - refundsPence - reimbursementsPence,
    collectionCount: rows.length,
    settledCount,
    estimatedCount: rows.filter(
      (r) => r.config.variable && !['skipped', 'waived'].includes(r.status)
    ).length,
    byCategory: group((r) => r.config.categoryId ?? 'unassigned'),
    bySource: group((r) =>
      r.config.source ? `${r.config.source.kind}:${r.config.source.id}` : 'unassigned'
    ),
    byBill: group((r) => r.billId),
    byImportance: group((r) => (r.config.essential ? 'essential' : 'optional')),
  };
}
