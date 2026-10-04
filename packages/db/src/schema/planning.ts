import { sql } from 'drizzle-orm';
import { check, date, index, integer, jsonb, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { user } from './auth';
import { accounts } from './savings';

const owner = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' });

/** Savings goals. Progress comes from linked accounts, or `manual_pence` when none are linked. */
export const goals = pgTable(
  'goals',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    name: text('name').notNull(),
    targetPence: integer('target_pence').notNull(),
    targetDate: date('target_date', { mode: 'string' }).notNull(),
    manualPence: integer('manual_pence'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('goals_user_id_idx').on(table.userId),
    check('goals_target_pence_ck', sql`target_pence > 0`),
    check('goals_manual_pence_ck', sql`manual_pence is null or manual_pence >= 0`),
  ],
);

/**
 * Goal ↔ account links. A join table rather than a jsonb array so the
 * database keeps each link pointing at a real account of the same user, and
 * deleting an account removes its links.
 */
export const goalAccounts = pgTable(
  'goal_accounts',
  {
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    userId: owner(),
  },
  (table) => [primaryKey({ columns: [table.goalId, table.accountId] }), index('goal_accounts_user_id_idx').on(table.userId)],
);

/**
 * Forecast inputs: a recurring monthly saving and where maturing accounts
 * roll to. One row per user. Kept apart from `user_settings` because it is
 * savings planning data that belongs in the JSON backup.
 */
export const forecastSettings = pgTable(
  'forecast_settings',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    monthlyPence: integer('monthly_pence').notNull().default(0),
    monthlyAccountId: text('monthly_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    destinations: jsonb('destinations').$type<Record<string, string>>().notNull().default({}),
  },
  () => [check('forecast_settings_monthly_ck', sql`monthly_pence >= 0`)],
);
