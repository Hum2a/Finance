/**
 * Undo-toast action queue and archived/trash retention helpers (PRJ-2128).
 */
import { calendarDaysBetween } from './calendar';

export interface ArchivedItem {
  readonly id: string;
  readonly entityType: 'account' | 'bill' | 'transaction' | 'goal' | 'rule';
  readonly label: string;
  readonly archivedDate: string; // YYYY-MM-DD (Europe/London)
  readonly purgeAfterDays: number;
}

export interface TrashRetentionItem extends ArchivedItem {
  readonly daysInTrash: number;
  readonly daysUntilPurge: number;
  readonly purgeEligible: boolean;
}

export function evaluateTrashItems(
  items: readonly ArchivedItem[],
  todayLondon: string,
): TrashRetentionItem[] {
  return [...items]
    .map((item) => {
      const daysInTrash = Math.max(0, calendarDaysBetween(item.archivedDate, todayLondon));
      const daysUntilPurge = Math.max(0, item.purgeAfterDays - daysInTrash);
      return {
        ...item,
        daysInTrash,
        daysUntilPurge,
        purgeEligible: daysInTrash >= item.purgeAfterDays,
      };
    })
    .sort((a, b) => a.daysUntilPurge - b.daysUntilPurge);
}

export function partitionBulkRestore(
  items: readonly ArchivedItem[],
  selectedIds: readonly string[],
): { readonly restoreIds: string[]; readonly remaining: ArchivedItem[] } {
  const chosen = new Set(selectedIds);
  const restoreIds: string[] = [];
  const remaining: ArchivedItem[] = [];
  for (const item of items) {
    if (chosen.has(item.id)) restoreIds.push(item.id);
    else remaining.push(item);
  }
  return { restoreIds, remaining };
}
