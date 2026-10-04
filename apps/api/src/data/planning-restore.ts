import { forecastSettings, goalAccounts, goals, type FinanceAuthDb } from '@finance/db';
import type { Backup, ForecastSettings } from '@finance/shared';
import { eq } from 'drizzle-orm';
import { HttpError } from '../savings/http';

type Store = Pick<FinanceAuthDb, 'select' | 'insert' | 'delete'>;

export type SavedPlanning = {
  links: { goalId: string; accountId: string }[];
  settings: ForecastSettings | null;
};

export function assertPlanningBackup(backup: Backup, accountIds: ReadonlySet<string>): void {
  const ids = new Set<string>();
  for (const goal of backup.goals ?? []) {
    if (ids.has(goal.id)) throw new HttpError(400, 'Duplicate goal id');
    ids.add(goal.id);
    if (goal.accountIds.some((id) => !accountIds.has(id))) throw new HttpError(400, 'Goal account is missing');
  }
}

/** Read before accounts are replaced; account deletes cascade to goal links. */
export async function savePlanning(db: Store, userId: string): Promise<SavedPlanning> {
  const links = await db
    .select({ goalId: goalAccounts.goalId, accountId: goalAccounts.accountId })
    .from(goalAccounts)
    .where(eq(goalAccounts.userId, userId));
  const [row] = await db.select().from(forecastSettings).where(eq(forecastSettings.userId, userId));
  return {
    links,
    settings: row
      ? { monthlyPence: row.monthlyPence, monthlyAccountId: row.monthlyAccountId, destinations: row.destinations }
      : null,
  };
}

/**
 * Goals and forecast settings from the backup replace the current ones. A
 * backup without them keeps the current goals and re-links any accounts that
 * still exist after the restore.
 */
export async function restorePlanning(
  db: Store,
  userId: string,
  backup: Backup,
  saved: SavedPlanning,
  accountIds: ReadonlySet<string>,
): Promise<void> {
  if (backup.goals) {
    await db.delete(goals).where(eq(goals.userId, userId));
    if (backup.goals.length > 0) {
      await db.insert(goals).values(
        backup.goals.map((goal) => ({
          id: goal.id,
          userId,
          name: goal.name,
          targetPence: goal.targetPence,
          targetDate: goal.targetDate,
          manualPence: goal.manualPence,
          notes: goal.notes,
          createdAt: new Date(goal.createdAt),
          archivedAt: goal.archivedAt ? new Date(goal.archivedAt) : null,
        })),
      );
      const links = backup.goals.flatMap((goal) => goal.accountIds.map((accountId) => ({ goalId: goal.id, accountId, userId })));
      if (links.length > 0) await db.insert(goalAccounts).values(links);
    }
  } else {
    await db.delete(goalAccounts).where(eq(goalAccounts.userId, userId));
    const links = saved.links.filter((link) => accountIds.has(link.accountId)).map((link) => ({ ...link, userId }));
    if (links.length > 0) await db.insert(goalAccounts).values(links);
  }
  const settings = backup.forecastSettings === undefined ? saved.settings : backup.forecastSettings;
  await db.delete(forecastSettings).where(eq(forecastSettings.userId, userId));
  if (settings) {
    await db.insert(forecastSettings).values({
      userId,
      monthlyPence: settings.monthlyPence,
      monthlyAccountId: settings.monthlyAccountId && accountIds.has(settings.monthlyAccountId) ? settings.monthlyAccountId : null,
      destinations: Object.fromEntries(
        Object.entries(settings.destinations).filter(([from, to]) => accountIds.has(from) && accountIds.has(to)),
      ),
    });
  }
}
