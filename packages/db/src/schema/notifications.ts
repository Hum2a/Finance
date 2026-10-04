import {
  date,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import { accounts } from './savings';

/** Operational delivery history is exported as CSV, never restored from a savings backup. */
export const notificationLog = pgTable(
  'notification_log',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    sentOn: date('sent_on', { mode: 'string' }).notNull(),
    channel: text('channel').notNull(),
  },
  (table) => [
    uniqueIndex('notification_log_user_key_unique').on(table.userId, table.key),
  ]
);

/** JSON preferences can gain fields without a schema migration; defaults live in @finance/shared. */
export const userSettings = pgTable('user_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  notifications: jsonb('notifications')
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  dateOfBirth: date('date_of_birth', { mode: 'string' }),
  taxBandByYear: jsonb('tax_band_by_year').$type<Record<string, 'basic' | 'higher' | 'additional'>>().notNull().default({}),
  otherIncomePenceByYear: jsonb('other_income_pence_by_year').$type<Record<string, number | null>>().notNull().default({}),
  taxPotAccountId: text('tax_pot_account_id').references(() => accounts.id, { onDelete: 'set null' }),
  previousYearLiabilityPenceByYear: jsonb('previous_year_liability_pence_by_year').$type<Record<string, number | null>>().notNull().default({}),
  taxCollectedAtSourcePenceByYear: jsonb('tax_collected_at_source_pence_by_year').$type<Record<string, number | null>>().notNull().default({}),
  mtdQualifyingIncomePenceByYear: jsonb('mtd_qualifying_income_pence_by_year').$type<Record<string, number | null>>().notNull().default({}),
  salaryGrossPenceByYear: jsonb('salary_gross_pence_by_year').$type<Record<string, number | null>>().notNull().default({}),
  salaryPayePenceByYear: jsonb('salary_paye_pence_by_year').$type<Record<string, number | null>>().notNull().default({}),
  salaryEntryByYear: jsonb('salary_entry_by_year').$type<Record<string, 'monthly' | 'annual' | null>>().notNull().default({}),
  salaryRecordModeByYear: jsonb('salary_record_mode_by_year').$type<Record<string, 'records' | 'annual'>>().notNull().default({}),
  // Serialize sends across cron retries and the test endpoint. Expired leases recover after a crash.
  notificationLeaseUntil: timestamp('notification_lease_until', {
    withTimezone: true,
    mode: 'date',
  }),
  notificationLeaseToken: text('notification_lease_token'),
});
