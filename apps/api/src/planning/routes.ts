import { accounts, forecastSettings, goalAccounts, goals, type FinanceAuthDb } from '@finance/db';
import {
  DEFAULT_FORECAST_SETTINGS,
  forecastSettingsSchema,
  goalInputSchema,
  goalSchema,
  goalUpdateSchema,
  type ForecastSettings,
} from '@finance/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import { HttpError, actor, defined, parseInput, readJson, requireFreshSession, write } from '../savings/http';

type Store = Pick<FinanceAuthDb, 'select' | 'insert' | 'update' | 'delete'>;
type GoalRow = typeof goals.$inferSelect;

export function goalJson(row: GoalRow, accountIds: readonly string[]) {
  return goalSchema.parse({
    id: row.id,
    userId: row.userId,
    name: row.name,
    targetPence: row.targetPence,
    targetDate: row.targetDate,
    manualPence: row.manualPence,
    accountIds: [...accountIds].sort(),
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
  });
}

export async function loadGoals(db: Store, userId: string, includeArchived: boolean) {
  const rows = await db
    .select()
    .from(goals)
    .where(includeArchived ? eq(goals.userId, userId) : and(eq(goals.userId, userId), isNull(goals.archivedAt)))
    .orderBy(asc(goals.targetDate), asc(goals.name));
  const links = await db.select().from(goalAccounts).where(eq(goalAccounts.userId, userId));
  return rows.map((row) =>
    goalJson(
      row,
      links.filter((link) => link.goalId === row.id).map((link) => link.accountId),
    ),
  );
}

export async function loadForecastSettings(db: Store, userId: string): Promise<ForecastSettings> {
  const [row] = await db.select().from(forecastSettings).where(eq(forecastSettings.userId, userId));
  if (!row) return DEFAULT_FORECAST_SETTINGS;
  return forecastSettingsSchema.parse({
    monthlyPence: row.monthlyPence,
    monthlyAccountId: row.monthlyAccountId,
    destinations: row.destinations,
  });
}

export function registerPlanningRoutes(app: Hono<ApiEnv>): void {
  app.get('/api/goals', async (c) => {
    const { db, userId } = actor(c);
    return c.json(await loadGoals(db, userId, c.req.query('archived') === 'true'));
  });

  app.post('/api/goals', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(goalInputSchema, await readJson(c));
    const id = crypto.randomUUID();
    await write(() =>
      db.transaction(async (tx) => {
        await assertOwnedAccounts(tx, userId, input.accountIds);
        await tx.insert(goals).values({
          id,
          userId,
          name: input.name,
          targetPence: input.targetPence,
          targetDate: input.targetDate,
          manualPence: input.manualPence,
          notes: input.notes,
        });
        await linkAccounts(tx, userId, id, input.accountIds);
      }),
    );
    return c.json((await loadGoals(db, userId, true)).find((goal) => goal.id === id), 201);
  });

  app.patch('/api/goals/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const input = parseInput(goalUpdateSchema, await readJson(c));
    await write(() =>
      db.transaction(async (tx) => {
        await ownedGoal(tx, userId, id);
        const { accountIds, archivedAt, ...fields } = input;
        const patch = defined({ ...fields, archivedAt: archivedAt === undefined ? undefined : archivedAt ? new Date(archivedAt) : null });
        if (Object.keys(patch).length > 0)
          await tx.update(goals).set(patch).where(and(eq(goals.userId, userId), eq(goals.id, id)));
        if (accountIds) {
          await assertOwnedAccounts(tx, userId, accountIds);
          await tx.delete(goalAccounts).where(and(eq(goalAccounts.userId, userId), eq(goalAccounts.goalId, id)));
          await linkAccounts(tx, userId, id, accountIds);
        }
      }),
    );
    return c.json((await loadGoals(db, userId, true)).find((goal) => goal.id === id));
  });

  /** Archives by default. `?confirm=true` deletes the goal and its links. */
  app.delete('/api/goals/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const row = await ownedGoal(db, userId, id);
    if (c.req.query('confirm') !== 'true') {
      await db.update(goals).set({ archivedAt: new Date() }).where(and(eq(goals.userId, userId), eq(goals.id, id)));
      return c.json({ archived: true });
    }
    requireFreshSession(c, 'permanently deleting a goal');
    await db.delete(goals).where(and(eq(goals.userId, userId), eq(goals.id, id)));
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'goal',
      entityId: id,
      detail: { name: row.name },
      ip: clientIp(c.req.raw.headers),
    });
    return c.json({ deleted: true });
  });

  app.get('/api/forecast/settings', async (c) => {
    const { db, userId } = actor(c);
    return c.json(await loadForecastSettings(db, userId));
  });

  app.put('/api/forecast/settings', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(forecastSettingsSchema, await readJson(c));
    const referenced = [
      ...(input.monthlyAccountId ? [input.monthlyAccountId] : []),
      ...Object.keys(input.destinations),
      ...Object.values(input.destinations),
    ];
    await assertOwnedAccounts(db, userId, referenced);
    if (Object.entries(input.destinations).some(([from, to]) => from === to))
      throw new HttpError(400, 'An account cannot roll into itself.');
    await db
      .insert(forecastSettings)
      .values({ userId, ...input })
      .onConflictDoUpdate({ target: forecastSettings.userId, set: input });
    return c.json(await loadForecastSettings(db, userId));
  });
}

async function ownedGoal(db: Store, userId: string, id: string): Promise<GoalRow> {
  const [row] = await db.select().from(goals).where(and(eq(goals.userId, userId), eq(goals.id, id)));
  if (!row) throw new HttpError(404, 'Goal not found');
  return row;
}

async function assertOwnedAccounts(db: Store, userId: string, ids: readonly string[]): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  const rows = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), inArray(accounts.id, unique)));
  if (rows.length !== unique.length) throw new HttpError(404, 'Account not found');
}

async function linkAccounts(db: Store, userId: string, goalId: string, ids: readonly string[]): Promise<void> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  await db.insert(goalAccounts).values(unique.map((accountId) => ({ goalId, accountId, userId })));
}
