import { sql } from 'drizzle-orm';
import {
  check,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth';
import type { SalaryEstimate } from '@finance/shared';

export const payrollSources = pgTable('payroll_sources', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').$type<'job' | 'payroll_contract'>().notNull(),
  startedOn: date('started_on', { mode: 'string' }).notNull(),
  endedOn: date('ended_on', { mode: 'string' }),
  schedule: text('schedule').$type<'monthly' | 'ad_hoc'>().notNull(),
  payDay: integer('pay_day').notNull(),
  usualNetPence: integer('usual_net_pence'), usualGrossPence: integer('usual_gross_pence'), usualPayePence: integer('usual_paye_pence'),
  usualTaxCode: text('usual_tax_code'),
  salaryEstimate: jsonb('salary_estimate').$type<SalaryEstimate>(),
  archivedAt: timestamp('archived_at', { withTimezone: true, mode: 'date' }),
}, (t) => [
  uniqueIndex('payroll_sources_owner_id_unique').on(t.userId, t.id),
  check('payroll_sources_kind_ck', sql`${t.kind} IN ('job','payroll_contract')`),
  check('payroll_sources_schedule_ck', sql`${t.schedule} IN ('monthly','ad_hoc')`),
  check('payroll_sources_day_ck', sql`${t.payDay} BETWEEN 1 AND 31`),
  check('payroll_sources_tax_code_ck', sql`${t.usualTaxCode} IS NULL OR (length(${t.usualTaxCode}) BETWEEN 1 AND 24 AND ${t.usualTaxCode} ~ '^[A-Z0-9]+( [A-Z0-9]+)*$')`),
  check('payroll_sources_dates_ck', sql`${t.endedOn} IS NULL OR ${t.endedOn} >= ${t.startedOn}`),
  check('payroll_sources_amount_ck', sql`(${t.usualNetPence} IS NULL OR ${t.usualNetPence} >= 0) AND (${t.usualGrossPence} IS NULL OR ${t.usualGrossPence} >= 0) AND (${t.usualPayePence} IS NULL OR ${t.usualPayePence} >= 0)`),
]);
export const payrollPayments = pgTable('payroll_payments', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  sourceId: text('source_id').notNull(),
  paidOn: date('paid_on', { mode: 'string' }).notNull(),
  periodMonth: text('period_month'),
  netPence: integer('net_pence'), grossPence: integer('gross_pence'), payePence: integer('paye_pence'),
  taxCode: text('tax_code'),
  amountsEstimated: boolean('amounts_estimated').notNull().default(false),
  notes: text('notes'),
}, (t) => [
  foreignKey({ columns: [t.userId, t.sourceId], foreignColumns: [payrollSources.userId, payrollSources.id] }).onDelete('restrict'),
  uniqueIndex('payroll_payments_month_unique').on(t.userId, t.sourceId, t.periodMonth),
  index('payroll_payments_user_date_idx').on(t.userId, t.paidOn),
  check('payroll_payments_tax_code_ck', sql`${t.taxCode} IS NULL OR (length(${t.taxCode}) BETWEEN 1 AND 24 AND ${t.taxCode} ~ '^[A-Z0-9]+( [A-Z0-9]+)*$')`),
  check('payroll_payments_period_ck', sql`${t.periodMonth} IS NULL OR ${t.periodMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  check('payroll_payments_amount_ck', sql`(${t.netPence} IS NULL OR ${t.netPence} >= 0) AND (${t.grossPence} IS NULL OR ${t.grossPence} >= 0) AND (${t.payePence} IS NULL OR ${t.payePence} >= 0) AND (COALESCE(${t.netPence},0) > 0 OR COALESCE(${t.grossPence},0) > 0) AND (${t.grossPence} IS NULL OR ${t.payePence} IS NULL OR ${t.payePence} <= ${t.grossPence})`),
]);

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

export const incomeReceipts = pgTable(
  'income_receipts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    receivedOn: date('received_on', { mode: 'string' }).notNull(),
    amountPence: integer('amount_pence').notNull(),
    kind: text('kind')
      .notNull()
      .$type<'payroll' | 'invoice' | 'reimbursement' | 'transfer_repayment' | 'interest' | 'other'>(),
    payer: text('payer').notNull(),
    description: text('description'),
    transactionId: text('transaction_id'),
    taxable: boolean('taxable').notNull().default(false),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    index('income_receipts_user_day_idx').on(t.userId, t.receivedOn),
    check('income_receipts_amount_ck', sql`${t.amountPence} > 0`),
    check(
      'income_receipts_kind_ck',
      sql`${t.kind} IN ('payroll','invoice','reimbursement','transfer_repayment','interest','other')`
    ),
  ]
);
