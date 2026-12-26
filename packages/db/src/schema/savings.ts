import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth';

/**
 * Savings tables. The Better Auth credential table is `account` (singular).
 * These savings accounts live in `accounts`.
 *
 * Every table has user_id. Queries go through helpers that require it.
 * Money is integer pence. AER is integer basis points (5.25% = 525).
 * Calendar columns are dates, not timestamps.
 */

export const accountTypeValues = [
  'regular_saver',
  'easy_access',
  'notice',
  'fixed_term',
  'cash_isa',
  'stocks_shares_isa',
  'lifetime_isa',
  'current_account',
  'other',
  'pension_workplace',
  'pension_sipp',
  'loan',
  'student_loan',
  'mortgage',
  'other_liability',
] as const;

export const isaTypeValues = ['cash', 'stocks_shares', 'lifetime', 'innovative_finance'] as const;

export const accountStatusValues = ['active', 'matured', 'closed'] as const;

export const accountSourceValues = ['manual', 'api'] as const;

export const accountTypeEnum = pgEnum('account_type', accountTypeValues);
export const isaTypeEnum = pgEnum('isa_type', isaTypeValues);
export const accountStatusEnum = pgEnum('account_status', accountStatusValues);
export const accountSourceEnum = pgEnum('account_source', accountSourceValues);

const userId = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' });

export const providers = pgTable(
  'providers',
  {
    id: text('id').primaryKey(),
    userId: userId(),
    name: text('name').notNull(),
    colour: text('colour').notNull(),
    notes: text('notes'),
    /** Providers sharing a value are one banking licence for FSCS. Null means its own licence. */
    licenceGroup: text('licence_group'),
    archivedAt: timestamp('archived_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    uniqueIndex('providers_user_name_uidx')
      .on(table.userId, table.name)
      .where(sql`${table.archivedAt} is null`),
    index('providers_user_id_idx').on(table.userId),
  ],
);

export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    userId: userId(),
    providerId: text('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    type: accountTypeEnum('type').notNull(),
    isIsa: boolean('is_isa').notNull().default(false),
    isaType: isaTypeEnum('isa_type'),
    isFlexibleIsa: boolean('is_flexible_isa').notNull().default(false),
    openedOn: date('opened_on', { mode: 'string' }).notNull(),
    interestPayment: text('interest_payment').$type<'monthly' | 'annually' | 'at_maturity'>().notNull().default('monthly'),
    maturesOn: date('matures_on', { mode: 'string' }),
    noticeDays: integer('notice_days'),
    monthlyLimitPence: integer('monthly_limit_pence'),
    depositDay: integer('deposit_day'),
    fundingAccountId: text('funding_account_id').references((): AnyPgColumn => accounts.id, {
      onDelete: 'set null',
    }),
    status: accountStatusEnum('status').notNull().default('active'),
    source: accountSourceEnum('source').notNull().default('manual'),
    externalId: text('external_id'),
    syncSource: text('sync_source'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true, mode: 'date' }),
    connectionStatus: text('connection_status').notNull().default('manual'),
    connectionCheckedAt: timestamp('connection_checked_at', { withTimezone: true, mode: 'date' }),
    /** Set when a matured account's money rolled into another of the user's accounts. */
    /** Days before the latest balance counts as stale. Pensions often update quarterly. */
    staleAfterDays: integer('stale_after_days').notNull().default(30),
    /** Loans and other liabilities: balances are the amount owed, as positive pence. */
    aprBps: integer('apr_bps'),
    monthlyPaymentPence: integer('monthly_payment_pence'),
    endsOn: date('ends_on', { mode: 'string' }),
    /** Explicit opt-in daily saver configuration and its last processed London day. */
    pennyChallenge: jsonb('penny_challenge'),
    rolledIntoAccountId: text('rolled_into_account_id').references((): AnyPgColumn => accounts.id, {
      onDelete: 'set null',
    }),
    sortOrder: integer('sort_order').notNull().default(0),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('accounts_user_id_idx').on(table.userId),
    index('accounts_provider_id_idx').on(table.providerId),
    uniqueIndex('accounts_user_provider_name_uidx')
      .on(table.userId, table.providerId, table.name)
      .where(sql`${table.archivedAt} is null`),
    uniqueIndex('accounts_external_id_uidx')
      .on(table.userId, table.source, table.externalId)
      .where(sql`${table.externalId} is not null`),
    check(
      'accounts_isa_ck',
      sql`(is_isa = false and isa_type is null and is_flexible_isa = false) or (is_isa = true and isa_type is not null)`,
    ),
    check('accounts_notice_days_ck', sql`notice_days is null or notice_days >= 1`),
    check('accounts_interest_payment_ck', sql`interest_payment in ('monthly', 'annually', 'at_maturity')`),
    check(
      'accounts_monthly_limit_ck',
      sql`monthly_limit_pence is null or monthly_limit_pence >= 0`,
    ),
    check('accounts_deposit_day_ck', sql`deposit_day is null or deposit_day between 1 and 31`),
    check('accounts_sort_order_ck', sql`sort_order >= 0`),
    check('accounts_stale_after_days_ck', sql`stale_after_days between 1 and 3660`),
    check('accounts_apr_bps_ck', sql`apr_bps is null or apr_bps between 0 and 100000`),
    check('accounts_monthly_payment_ck', sql`monthly_payment_pence is null or monthly_payment_pence >= 0`),
    check(
      'accounts_sync_source_ck',
      sql`sync_source is null or sync_source in ('emma', 'enable_banking', 'manual', 'api')`,
    ),
    check(
      'accounts_connection_status_ck',
      sql`connection_status in ('working', 'bank_down', 'needs_renewal', 'manual')`,
    ),
  ],
);

export const balanceSnapshots = pgTable(
  'balance_snapshots',
  {
    id: text('id').primaryKey(),
    userId: userId(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    balancePence: integer('balance_pence').notNull(),
    recordedOn: date('recorded_on', { mode: 'string' }).notNull(),
    source: text('source').notNull().default('manual'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('balance_snapshots_account_day_uidx').on(table.accountId, table.recordedOn),
    index('balance_snapshots_user_id_idx').on(table.userId),
    check('balance_snapshots_source_ck', sql`source in ('manual','emma','api')`),
  ],
);

export const rateHistory = pgTable(
  'rate_history',
  {
    id: text('id').primaryKey(),
    userId: userId(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    aerBps: integer('aer_bps').notNull(),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    isBonus: boolean('is_bonus').notNull().default(false),
    bonusEndsOn: date('bonus_ends_on', { mode: 'string' }),
  },
  (table) => [
    index('rate_history_user_id_idx').on(table.userId),
    index('rate_history_account_effective_idx').on(table.accountId, table.effectiveFrom),
    check('rate_history_aer_bps_ck', sql`aer_bps >= 0`),
    check(
      'rate_history_bonus_ck',
      sql`(is_bonus = false and bonus_ends_on is null) or (is_bonus = true and bonus_ends_on is not null)`,
    ),
  ],
);

export const contributions = pgTable(
  'contributions',
  {
    id: text('id').primaryKey(),
    userId: userId(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    amountPence: integer('amount_pence').notNull(),
    contributedOn: date('contributed_on', { mode: 'string' }).notNull(),
    taxYear: text('tax_year').notNull(),
    bonusForTaxYear: text('bonus_for_tax_year'),
    isIsaSubscription: boolean('is_isa_subscription').notNull().default(false),
    note: text('note'),
    kind: text('kind').notNull().default('deposit'),
    affectsBalance: boolean('affects_balance').notNull().default(false),
    isPlanned: boolean('is_planned').notNull().default(false),
    transferId: text('transfer_id'),
    isaTreatment: text('isa_treatment').notNull().default('none'),
  },
  (table) => [
    index('contributions_user_id_idx').on(table.userId),
    index('contributions_account_tax_year_idx').on(table.accountId, table.taxYear),
    check('contributions_tax_year_ck', sql`tax_year ~ '^[0-9]{4}/[0-9]{2}$'`),
    index('contributions_account_day_idx').on(table.userId, table.accountId, table.contributedOn),
    index('contributions_transfer_idx').on(table.userId, table.transferId),
    check('contributions_kind_ck', sql`kind in ('deposit', 'withdrawal', 'interest', 'government_bonus', 'fee', 'transfer_in', 'transfer_out', 'adjustment', 'card_payment')`),
    check('contributions_government_bonus_ck', sql`kind <> 'government_bonus' or (amount_pence > 0 and affects_balance and isa_treatment = 'none' and not is_isa_subscription)`),
    check('contributions_bonus_year_ck', sql`bonus_for_tax_year is null or (kind = 'government_bonus' and bonus_for_tax_year ~ '^[0-9]{4}/[0-9]{2}$')`),
    check('contributions_isa_treatment_ck', sql`isa_treatment in ('none', 'subscription', 'flexible_withdrawal', 'flexible_replacement')`),
  ],
);
