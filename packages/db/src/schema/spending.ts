import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { accounts, contributions } from './savings';

/**
 * Spending imported from current-account CSVs. Separate from savings
 * `contributions`: an import never creates one. Amounts are integer pence,
 * negative for money out.
 */

const owner = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' });

export const categories = pgTable(
  'categories',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    name: text('name').notNull(),
    colour: text('colour').notNull(),
    parentId: text('parent_id').references((): AnyPgColumn => categories.id, { onDelete: 'set null' }),
    kind: text('kind').notNull().default('spending'),
  },
  (table) => [
    uniqueIndex('categories_user_name_uidx').on(table.userId, table.name),
    check('categories_kind_ck', sql`kind in ('spending', 'income', 'transfer')`),
  ],
);

export const categoryRules = pgTable(
  'category_rules',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    match: text('match').notNull(),
    pattern: text('pattern').notNull(),
    field: text('field').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    priority: integer('priority').notNull().default(100),
  },
  (table) => [
    index('category_rules_user_idx').on(table.userId, table.priority),
    check('category_rules_match_ck', sql`match in ('contains', 'equals', 'regex')`),
    check('category_rules_field_ck', sql`field in ('description', 'merchant')`),
  ],
);

export const imports = pgTable(
  'imports',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    filename: text('filename').notNull(),
    source: text('source').notNull(),
    rowCount: integer('row_count').notNull(),
    importedCount: integer('imported_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('imports_user_idx').on(table.userId)],
);

export const transactions = pgTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    postedOn: date('posted_on', { mode: 'string' }).notNull(),
    amountPence: integer('amount_pence').notNull(),
    description: text('description').notNull(),
    merchant: text('merchant'),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    source: text('source').notNull(),
    externalRef: text('external_ref'),
    importId: text('import_id').references(() => imports.id, { onDelete: 'set null' }),
    /** A savings movement this transfer matches. Linking never creates one. */
    contributionId: text('contribution_id').references(() => contributions.id, { onDelete: 'set null' }),
    notes: text('notes'),
    pending: boolean('pending').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('transactions_user_day_idx').on(table.userId, table.postedOn),
    uniqueIndex('transactions_owner_id_uidx').on(table.userId, table.id),
    index('transactions_account_day_idx').on(table.userId, table.accountId, table.postedOn),
    uniqueIndex('transactions_source_ref_uidx')
      .on(table.userId, table.source, table.externalRef)
      .where(sql`${table.externalRef} is not null`),
    check('transactions_source_ck', sql`source in ('emma_csv', 'monzo_csv', 'manual', 'emma')`),
  ],
);

export const budgets = pgTable(
  'budgets',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    amountPence: integer('amount_pence').notNull(),
  },
  (table) => [
    uniqueIndex('budgets_user_category_month_uidx').on(table.userId, table.categoryId, table.month),
    check('budgets_month_ck', sql`month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check('budgets_amount_ck', sql`amount_pence >= 0`),
  ],
);

/** Saved column mappings, so the next export from the same app maps itself. */
export const importPresets = pgTable(
  'import_presets',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    name: text('name').notNull(),
    source: text('source').notNull(),
    mapping: jsonb('mapping').$type<Record<string, string | null>>().notNull(),
  },
  (table) => [uniqueIndex('import_presets_user_name_uidx').on(table.userId, table.name)],
);
