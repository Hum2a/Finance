import { budgets, categories, categoryRules, importPresets, imports, transactions, type FinanceAuthDb } from '@finance/db';
import type { Backup } from '@finance/shared';
import { eq } from 'drizzle-orm';
import { HttpError } from '../savings/http';

type Store = Pick<FinanceAuthDb, 'select' | 'insert' | 'delete'>;
type TransactionRow = typeof transactions.$inferSelect;

/** Spending sections travel together: either all present or none. */
const SECTIONS = ['categories', 'categoryRules', 'budgets', 'imports', 'importPresets', 'transactions'] as const;

export function assertSpendingBackup(backup: Backup, accountIds: ReadonlySet<string>): void {
  const present = SECTIONS.filter((key) => backup[key] !== undefined);
  if (present.length > 0 && present.length < SECTIONS.length)
    throw new HttpError(400, 'Include every spending section in the backup, or none.');
  const categoryIds = new Set((backup.categories ?? []).map((row) => row.id));
  const importIds = new Set((backup.imports ?? []).map((row) => row.id));
  if (categoryIds.size !== (backup.categories ?? []).length) throw new HttpError(400, 'Duplicate category id');
  for (const category of backup.categories ?? [])
    if (category.parentId && !categoryIds.has(category.parentId)) throw new HttpError(400, 'Parent category is missing');
  for (const rule of backup.categoryRules ?? [])
    if (!categoryIds.has(rule.categoryId)) throw new HttpError(400, 'Rule category is missing');
  for (const budget of backup.budgets ?? [])
    if (!categoryIds.has(budget.categoryId)) throw new HttpError(400, 'Budget category is missing');
  const contributionIds = new Set(backup.contributions.map((row) => row.id));
  for (const row of backup.transactions ?? []) {
    if (!accountIds.has(row.accountId)) throw new HttpError(400, 'Transaction account is missing');
    if (row.categoryId && !categoryIds.has(row.categoryId)) throw new HttpError(400, 'Transaction category is missing');
    if (row.importId && !importIds.has(row.importId)) throw new HttpError(400, 'Transaction import is missing');
    if (row.contributionId && !contributionIds.has(row.contributionId))
      throw new HttpError(400, 'Linked savings movement is missing');
  }
}

/** Read before accounts are replaced; deleting an account cascades to its transactions. */
export async function saveSpending(db: Store, userId: string): Promise<TransactionRow[]> {
  return db.select().from(transactions).where(eq(transactions.userId, userId));
}

/**
 * Spending sections from the backup replace the current ones. A backup
 * without them keeps current transactions for accounts that still exist,
 * dropping links to savings movements that are gone.
 */
export async function restoreSpending(
  db: Store,
  userId: string,
  backup: Backup,
  saved: TransactionRow[],
  accountIds: ReadonlySet<string>,
): Promise<void> {
  await db.delete(transactions).where(eq(transactions.userId, userId));
  if (!backup.transactions) {
    const contributionIds = new Set(backup.contributions.map((row) => row.id));
    const kept = saved
      .filter((row) => accountIds.has(row.accountId))
      .map((row) => ({
        ...row,
        contributionId: row.contributionId && contributionIds.has(row.contributionId) ? row.contributionId : null,
      }));
    await insertInBatches(db, kept);
    return;
  }
  await db.delete(budgets).where(eq(budgets.userId, userId));
  await db.delete(categoryRules).where(eq(categoryRules.userId, userId));
  await db.delete(importPresets).where(eq(importPresets.userId, userId));
  await db.delete(imports).where(eq(imports.userId, userId));
  await db.delete(categories).where(eq(categories.userId, userId));
  const owned = <T extends object>(rows: readonly T[]) => rows.map((row) => ({ ...row, userId }));
  const categoryRows = backup.categories ?? [];
  // Parents first, so the self-reference holds.
  const ordered = [...categoryRows.filter((row) => !row.parentId), ...categoryRows.filter((row) => row.parentId)];
  if (ordered.length) await db.insert(categories).values(owned(ordered));
  if (backup.imports?.length)
    await db.insert(imports).values(backup.imports.map((row) => ({ ...row, userId, createdAt: new Date(row.createdAt) })));
  if (backup.importPresets?.length) await db.insert(importPresets).values(owned(backup.importPresets));
  if (backup.categoryRules?.length) await db.insert(categoryRules).values(owned(backup.categoryRules));
  if (backup.budgets?.length) await db.insert(budgets).values(owned(backup.budgets));
  await insertInBatches(db, owned(backup.transactions));
}

async function insertInBatches(db: Store, rows: (typeof transactions.$inferInsert)[]) {
  for (let index = 0; index < rows.length; index += 500) await db.insert(transactions).values(rows.slice(index, index + 500));
}
