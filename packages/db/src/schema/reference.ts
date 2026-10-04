import { sql } from 'drizzle-orm';
import { check, date, index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { user } from './auth';

/**
 * Reference rates in integer basis points. `boe_base` is the Bank of England
 * base rate. `benchmark_*` is the best available AER the user last checked for
 * that kind of account, with `effective_from` as the day it was checked.
 * `cpi_annual` is the ONS CPI annual rate for the month starting on
 * `effective_from`, and may be negative.
 * One row per user, kind, and day; a later row supersedes an earlier one.
 */
export const referenceRates = pgTable(
  'reference_rates',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    rateBps: integer('rate_bps').notNull(),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
  },
  (table) => [
    index('reference_rates_user_id_idx').on(table.userId),
    uniqueIndex('reference_rates_user_kind_day_uidx').on(table.userId, table.kind, table.effectiveFrom),
    check('reference_rates_rate_bps_ck', sql`rate_bps >= 0 or kind = 'cpi_annual'`),
    check(
      'reference_rates_kind_ck',
      sql`kind in ('boe_base', 'cpi_annual', 'benchmark_easy_access', 'benchmark_notice', 'benchmark_cash_isa', 'benchmark_fixed_1y')`,
    ),
  ],
);
