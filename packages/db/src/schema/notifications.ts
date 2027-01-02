import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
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

/**
 * Browser Web Push subscriptions (PRJ-2090). The endpoint is a capability
 * URL and the keys encrypt to one browser, so rows are operational state:
 * never in JSON backups, CSV exports or audit detail. A 404/410 from the
 * push service deletes the row.
 */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    authSecret: text('auth_secret').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('push_subscriptions_user_endpoint_unique').on(
      table.userId,
      table.endpoint
    ),
    index('push_subscriptions_user_idx').on(table.userId),
    check(
      'push_subscriptions_endpoint_ck',
      sql`endpoint like 'https://%' and char_length(endpoint) <= 2048`
    ),
    check(
      'push_subscriptions_keys_ck',
      sql`char_length(p256dh) between 80 and 120 and char_length(auth_secret) between 20 and 30`
    ),
  ]
);
