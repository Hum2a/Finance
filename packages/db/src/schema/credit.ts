import { sql } from 'drizzle-orm';
import {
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
import type { CreditRepaymentPlanning } from '@finance/shared';
const owner = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' });
export const creditCards = pgTable(
  'credit_cards',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    name: text('name').notNull(),
    issuer: text('issuer').notNull(),
    colour: text('colour').notNull().default('#386b52'),
    network: text('network').notNull().default('visa'),
    lastFour: text('last_four'),
    creditLimitPence: integer('credit_limit_pence').notNull(),
    openedOn: date('opened_on', { mode: 'string' }).notNull(),
    openingRecordedOn: date('opening_recorded_on', { mode: 'string' }).notNull(),
    openingBalancePence: integer('opening_balance_pence').notNull().default(0),
    openingBalanceTiming: text('opening_balance_timing').notNull().default('closing'),
    purchaseAprBps: integer('purchase_apr_bps').notNull().default(0),
    balanceTransferAprBps: integer('balance_transfer_apr_bps'),
    purchasePromoAprBps: integer('purchase_promo_apr_bps'),
    purchasePromoEndsOn: date('purchase_promo_ends_on', { mode: 'string' }),
    transferPromoAprBps: integer('transfer_promo_apr_bps'),
    transferPromoEndsOn: date('transfer_promo_ends_on', { mode: 'string' }),
    statementDay: integer('statement_day'),
    paymentDueDays: integer('payment_due_days').notNull().default(25),
    directDebit: text('direct_debit').notNull().default('none'),
    directDebitAmountPence: integer('direct_debit_amount_pence'),
    directDebitAccountId: text('direct_debit_account_id').references(() => accounts.id, {
      onDelete: 'set null',
    }),
    expectedMonthlyRepaymentPence: integer('expected_monthly_repayment_pence'),
    externalAccountId: text('external_account_id'),
    syncSource: text('sync_source'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true, mode: 'date' }),
    connectionStatus: text('connection_status').notNull().default('manual'),
    connectionCheckedAt: timestamp('connection_checked_at', { withTimezone: true, mode: 'date' }),
    status: text('status').notNull().default('active'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true, mode: 'date' }),
    repaymentPlanning: jsonb('repayment_planning').$type<CreditRepaymentPlanning>(),
    repaymentVersion: integer('repayment_version').notNull().default(1),
  },
  (table) => [
    index('credit_cards_user_idx').on(table.userId),
    check('credit_cards_limit_ck', sql`credit_limit_pence > 0`),
    check('credit_cards_apr_ck', sql`purchase_apr_bps between 0 and 99999`),
    check('credit_cards_last_four_ck', sql`last_four is null or last_four ~ '^[0-9]{4}$'`),
    check('credit_cards_status_ck', sql`status in ('active','frozen','closed')`),
    check('credit_cards_dates_ck', sql`opening_recorded_on >= opened_on`),
    check('credit_cards_repayment_version_ck', sql`repayment_version > 0`),
    check(
      'credit_cards_expected_repayment_ck',
      sql`expected_monthly_repayment_pence is null or expected_monthly_repayment_pence >= 0`
    ),
    check(
      'credit_cards_sync_source_ck',
      sql`sync_source is null or sync_source in ('emma', 'enable_banking', 'manual', 'api')`
    ),
    check(
      'credit_cards_connection_status_ck',
      sql`connection_status in ('working', 'bank_down', 'needs_renewal', 'manual')`
    ),
    check(
      'credit_cards_repayment_planning_ck',
      sql`repayment_planning is null or jsonb_typeof(repayment_planning) = 'object'`
    ),
  ]
);
export const creditStatements = pgTable(
  'credit_statements',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    cardId: text('card_id')
      .notNull()
      .references(() => creditCards.id, { onDelete: 'cascade' }),
    statementOn: date('statement_on', { mode: 'string' }).notNull(),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    balancePence: integer('balance_pence').notNull(),
    minimumPence: integer('minimum_pence').notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('credit_statements_card_day_uidx').on(table.cardId, table.statementOn),
    index('credit_statements_user_due_idx').on(table.userId, table.dueOn),
    check('credit_statements_due_ck', sql`due_on > statement_on`),
    check(
      'credit_statements_minimum_ck',
      sql`minimum_pence >= 0 and minimum_pence <= greatest(0, balance_pence)`
    ),
  ]
);
export const creditBalanceSnapshots = pgTable(
  'credit_balance_snapshots',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    cardId: text('card_id')
      .notNull()
      .references(() => creditCards.id, { onDelete: 'cascade' }),
    recordedOn: date('recorded_on', { mode: 'string' }).notNull(),
    balancePence: integer('balance_pence').notNull(),
    source: text('source').notNull().default('manual'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('credit_balance_snapshots_card_day_uidx').on(table.cardId, table.recordedOn),
    index('credit_balance_snapshots_user_card_day_idx').on(
      table.userId,
      table.cardId,
      table.recordedOn
    ),
    check('credit_balance_snapshots_source_ck', sql`source in ('manual','emma','api')`),
  ]
);
export const creditEntries = pgTable(
  'credit_entries',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    cardId: text('card_id')
      .notNull()
      .references(() => creditCards.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    amountPence: integer('amount_pence').notNull(),
    postedOn: date('posted_on', { mode: 'string' }).notNull(),
    status: text('status').notNull().default('posted'),
    merchant: text('merchant'),
    category: text('category'),
    note: text('note'),
    statementId: text('statement_id').references(() => creditStatements.id, {
      onDelete: 'restrict',
    }),
    fundingAccountId: text('funding_account_id').references(() => accounts.id, {
      onDelete: 'restrict',
    }),
    debitedOn: date('debited_on', { mode: 'string' }),
    contributionId: text('contribution_id').references(() => contributions.id, {
      onDelete: 'restrict',
    }),
    transferId: text('transfer_id'),
    externalRef: text('external_ref'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('credit_entries_user_card_day_idx').on(table.userId, table.cardId, table.postedOn),
    uniqueIndex('credit_entries_owner_id_uidx').on(table.userId, table.id),
    index('credit_entries_transfer_idx').on(table.userId, table.transferId),
    uniqueIndex('credit_entries_user_ref_uidx')
      .on(table.userId, table.externalRef)
      .where(sql`${table.externalRef} is not null`),
    uniqueIndex('credit_entries_contribution_uidx')
      .on(table.contributionId)
      .where(sql`${table.contributionId} is not null`),
    check(
      'credit_entries_kind_ck',
      sql`kind in ('purchase','payment','refund','interest','fee','cash_advance','transfer_in','transfer_out','adjustment')`
    ),
    check('credit_entries_status_ck', sql`status in ('posted','pending','planned')`),
    check(
      'credit_entries_amount_ck',
      sql`amount_pence <> 0 and (kind = 'adjustment' or (kind in ('payment','refund','transfer_out') and amount_pence < 0) or (kind in ('purchase','interest','fee','cash_advance','transfer_in') and amount_pence > 0))`
    ),
  ]
);
