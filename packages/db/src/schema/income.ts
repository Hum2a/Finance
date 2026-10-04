import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth';

export const clients = pgTable(
  'clients',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    notes: text('notes'),
    archivedAt: timestamp('archived_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [index('clients_user_idx').on(t.userId)]
);
export const invoices = pgTable(
  'invoices',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    clientId: text('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    number: text('number').notNull(),
    issuedOn: date('issued_on', { mode: 'string' }).notNull(),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    paidOn: date('paid_on', { mode: 'string' }),
    amountPence: integer('amount_pence').notNull(),
    status: text('status')
      .notNull()
      .$type<'draft' | 'sent' | 'paid' | 'void'>(),
    notes: text('notes'),
  },
  (t) => [
    index('invoices_user_idx').on(t.userId),
    uniqueIndex('invoices_user_number_unique').on(t.userId, t.number),
    check('invoices_amount_ck', sql`${t.amountPence} > 0`),
    check(
      'invoices_status_ck',
      sql`${t.status} IN ('draft','sent','paid','void')`
    ),
    check(
      'invoices_dates_ck',
      sql`${t.dueOn} >= ${t.issuedOn} AND (${t.paidOn} IS NULL OR ${t.paidOn} >= ${t.issuedOn})`
    ),
    check(
      'invoices_payment_ck',
      sql`(${t.status} = 'paid') = (${t.paidOn} IS NOT NULL)`
    ),
  ]
);
export const businessExpenses = pgTable(
  'business_expenses',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    spentOn: date('spent_on', { mode: 'string' }).notNull(),
    amountPence: integer('amount_pence').notNull(),
    category: text('category')
      .notNull()
      .$type<
        | 'office'
        | 'communications'
        | 'travel'
        | 'professional'
        | 'financial'
        | 'insurance'
        | 'premises'
        | 'marketing'
        | 'training'
        | 'staff'
        | 'other'
      >(),
    description: text('description').notNull(),
  },
  (t) => [
    index('business_expenses_user_idx').on(t.userId),
    check('business_expenses_amount_ck', sql`${t.amountPence} > 0`),
    check(
      'business_expenses_category_ck',
      sql`${t.category} IN ('office','communications','travel','professional','financial','insurance','premises','marketing','training','staff','other')`
    ),
  ]
);
export const taxPayments = pgTable(
  'tax_payments',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    taxYear: text('tax_year').notNull(),
    kind: text('kind')
      .notNull()
      .$type<
        'payment_on_account_1' | 'payment_on_account_2' | 'balancing' | 'other'
      >(),
    paidOn: date('paid_on', { mode: 'string' }).notNull(),
    amountPence: integer('amount_pence').notNull(),
  },
  (t) => [
    index('tax_payments_user_idx').on(t.userId),
    check('tax_payments_amount_ck', sql`${t.amountPence} > 0`),
    check('tax_payments_year_ck', sql`${t.taxYear} ~ '^20[0-9]{2}/[0-9]{2}$'`),
    check(
      'tax_payments_kind_ck',
      sql`${t.kind} IN ('payment_on_account_1','payment_on_account_2','balancing','other')`
    ),
  ]
);
