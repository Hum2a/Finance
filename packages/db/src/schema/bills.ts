import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { BillConfig } from '@finance/shared';
import { user } from './auth';
import { transactions } from './spending';
import { creditEntries } from './credit';

const owner = () =>
  text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' });
export const bills = pgTable(
  'bills',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    name: text('name').notNull(),
    type: text('type').notNull(),
    version: integer('version').notNull().default(1),
    archivedAt: text('archived_at'),
  },
  (t) => [
    uniqueIndex('bills_owner_id').on(t.userId, t.id),
    check('bills_type_ck', sql`type in ('bill','subscription','one_off')`),
  ],
);
export const billRevisions = pgTable(
  'bill_revisions',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    billId: text('bill_id').notNull(),
    effectiveFrom: date('effective_from', { mode: 'string' }).notNull(),
    config: jsonb('config').$type<BillConfig>().notNull(),
  },
  (t) => [
    uniqueIndex('bill_revisions_owner_id').on(t.userId, t.id),
    uniqueIndex('bill_revision_day').on(t.userId, t.billId, t.effectiveFrom),
    foreignKey({
      columns: [t.userId, t.billId],
      foreignColumns: [bills.userId, bills.id],
    }).onDelete('cascade'),
  ],
);
export const billOccurrencesTable = pgTable(
  'bill_occurrences',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    billId: text('bill_id').notNull(),
    revisionId: text('revision_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    originalOn: date('original_on', { mode: 'string' }).notNull(),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    amountPence: integer('amount_pence'),
    disposition: text('disposition').notNull().default('normal'),
    settled: boolean('settled').notNull().default(false),
    note: text('note'),
  },
  (t) => [
    uniqueIndex('bill_occurrences_owner_id').on(t.userId, t.id),
    foreignKey({
      columns: [t.userId, t.billId],
      foreignColumns: [bills.userId, bills.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.userId, t.revisionId],
      foreignColumns: [billRevisions.userId, billRevisions.id],
    }).onDelete('cascade'),
    check('bill_occurrences_amount_ck', sql`amount_pence is null or amount_pence >= 0`),
    check(
      'bill_occurrences_status_ck',
      sql`disposition in ('normal','skipped','waived','failed','unpaid','superseded')`,
    ),
  ],
);
export const billAllocations = pgTable(
  'bill_allocations',
  {
    id: text('id').primaryKey(),
    userId: owner(),
    occurrenceId: text('occurrence_id').notNull(),
    transactionId: text('transaction_id'),
    creditEntryId: text('credit_entry_id'),
    reconciledOnly: boolean('reconciled_only').notNull().default(false),
    amountPence: integer('amount_pence').notNull(),
    kind: text('kind').notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.userId, t.transactionId],
      foreignColumns: [transactions.userId, transactions.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.userId, t.creditEntryId],
      foreignColumns: [creditEntries.userId, creditEntries.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.userId, t.occurrenceId],
      foreignColumns: [billOccurrencesTable.userId, billOccurrencesTable.id],
    }).onDelete('cascade'),
    check('bill_allocations_amount_ck', sql`amount_pence > 0`),
    check(
      'bill_allocations_source_ck',
      sql`(reconciled_only = true and transaction_id is null and credit_entry_id is null) or (reconciled_only = false and (transaction_id is not null)::int + (credit_entry_id is not null)::int = 1)`,
    ),
    check('bill_allocations_kind_ck', sql`kind in ('payment','refund','reimbursement')`),
  ],
);
export const billAttention = pgTable(
  'bill_attention',
  {
    id: text('id').notNull(),
    userId: owner(),
    until: date('until', { mode: 'string' }),
    dismissed: boolean('dismissed').notNull().default(false),
  },
  (t) => [uniqueIndex('bill_attention_user_key').on(t.userId, t.id)],
);
