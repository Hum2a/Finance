import { businessExpenses, clients, incomeReceipts, invoices, taxPayments } from '@finance/db';
import {
  accountCategory,
  calendarDateSchema,
  clientInputSchema,
  clientSchema,
  expenseInputSchema,
  expenseSchema,
  incomePreferencesSchema,
  incomeResponseSchema,
  invoiceInputSchema,
  invoicePaidSchema,
  invoiceSchema,
  londonDate,
  summariseSelfAssessment,
  taxPaymentInputSchema,
  taxPaymentSchema,
  taxYearSchema,
  ukTaxYear,
} from '@finance/shared';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import type { Hono } from 'hono';
import { z } from 'zod';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { loadReminderContext } from '../notifications/service';
import { actor, HttpError, parseInput, readJson, write } from '../savings/http';
import { registerPayrollRoutes } from './payroll-routes';

const incomeReceiptKindSchema = z.enum([
  'payroll',
  'invoice',
  'reimbursement',
  'transfer_repayment',
  'interest',
  'other',
]);

const incomeReceiptCreateSchema = z
  .object({
    receivedOn: calendarDateSchema,
    amountPence: z.number().int().positive().max(2_147_483_647),
    kind: incomeReceiptKindSchema,
    payer: z.string().trim().min(1).max(200),
    description: z.string().trim().max(500).nullable().optional(),
    transactionId: z.string().min(1).nullable().optional(),
    taxable: z.boolean().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

function defaultTaxableForKind(kind: z.infer<typeof incomeReceiptKindSchema>): boolean {
  return kind !== 'reimbursement' && kind !== 'transfer_repayment';
}

export function registerIncomeRoutes(app: Hono<ApiEnv>) {
  registerPayrollRoutes(app);
  app.get('/api/income/receipts', async (c) => {
    const { db, userId } = actor(c);
    const from = c.req.query('from');
    const to = c.req.query('to');
    const type = c.req.query('type');
    if (from) parseInput(calendarDateSchema, from);
    if (to) parseInput(calendarDateSchema, to);
    const kind = type ? parseInput(incomeReceiptKindSchema, type) : undefined;
    const filters = [eq(incomeReceipts.userId, userId)];
    if (from) filters.push(gte(incomeReceipts.receivedOn, from));
    if (to) filters.push(lte(incomeReceipts.receivedOn, to));
    if (kind) filters.push(eq(incomeReceipts.kind, kind));
    const rows = await db
      .select()
      .from(incomeReceipts)
      .where(and(...filters))
      .orderBy(desc(incomeReceipts.receivedOn), desc(incomeReceipts.createdAt));
    const items = rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    }));
    const taxableTotalPence = items.filter((r) => r.taxable).reduce((s, r) => s + r.amountPence, 0);
    const excludedTotalPence = items
      .filter((r) => !r.taxable)
      .reduce((s, r) => s + r.amountPence, 0);
    return c.json({
      items,
      totals: {
        count: items.length,
        totalPence: taxableTotalPence + excludedTotalPence,
        taxableTotalPence,
        excludedTotalPence,
      },
    });
  });
  app.post('/api/income/receipts', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(incomeReceiptCreateSchema, await readJson(c));
    if (input.receivedOn > londonDate()) {
      throw new HttpError(400, 'Record receipts when actually received.');
    }
    const taxable =
      input.kind === 'reimbursement' || input.kind === 'transfer_repayment'
        ? false
        : (input.taxable ?? defaultTaxableForKind(input.kind));
    const [row] = await write(() =>
      db
        .insert(incomeReceipts)
        .values({
          id: crypto.randomUUID(),
          userId,
          receivedOn: input.receivedOn,
          amountPence: input.amountPence,
          kind: input.kind,
          payer: input.payer,
          description: input.description ?? null,
          transactionId: input.transactionId ?? null,
          taxable,
          notes: input.notes ?? null,
        })
        .returning()
    );
    if (!row) throw new Error('Receipt was not saved.');
    await recordAudit(db, {
      userId,
      action: 'bulk_update',
      entity: 'income_receipt',
      entityId: row.id,
      detail: { kind: row.kind, amountPence: row.amountPence, taxable: row.taxable },
    });
    return c.json({ ...row, createdAt: row.createdAt.toISOString() }, 201);
  });
  app.get('/api/income', async (c) => {
    const { db, userId } = actor(c),
      today = londonDate();
    const year = parseInput(
      taxYearSchema,
      c.req.query('tax_year') ?? ukTaxYear(today)
    );
    if (year < '2024/25')
      throw new HttpError(400, 'Income estimates are available from 2024/25.');
    const context = await loadReminderContext(db, userId, today);
    const rows = await db
      .select()
      .from(clients)
      .where(eq(clients.userId, userId));
    return c.json(
      incomeResponseSchema.parse({
        asOf: today,
        clients: rows.map((r) => ({
          ...r,
          archivedAt: r.archivedAt?.toISOString() ?? null,
        })),
        invoices: context.invoices,
        expenses: context.expenses,
        taxPayments: context.taxPayments,
        payrollSources: context.payrollSources,
        payrollPayments: context.payrollPayments,
        accounts: context.accounts
          .filter((a) => !a.archivedAt && accountCategory(a) === 'cash')
          .map(({ id, name }) => ({ id, name })),
        preferences: context.incomePreferences ?? incomePreferencesSchema.parse(context),
        summary: summariseSelfAssessment(
          {
            ...context,
            invoices: context.invoices ?? [],
            expenses: context.expenses ?? [],
            taxPayments: context.taxPayments ?? [],
            taxPotBalancePence: context.taxPotBalancePence ?? null,
            taxPotBalanceOn: context.taxPotBalanceOn ?? null,
          },
          year
        ),
      }),
      200,
      { 'Cache-Control': 'no-store' }
    );
  });
  app.post('/api/clients', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(clientInputSchema, await readJson(c));
    const [row] = await write(() =>
      db
        .insert(clients)
        .values({ id: crypto.randomUUID(), userId, ...input })
        .returning()
    );
    await recordAudit(db, {
      userId,
      action: 'bulk_update',
      entity: 'client',
      entityId: row!.id,
    });
    return c.json(clientSchema.parse({ ...row, archivedAt: null }), 201);
  });
  app.patch('/api/clients/:id', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(clientInputSchema, await readJson(c));
    const [row] = await db
      .update(clients)
      .set(input)
      .where(and(eq(clients.userId, userId), eq(clients.id, c.req.param('id'))))
      .returning();
    if (!row) throw new HttpError(404, 'Client not found.');
    await recordAudit(db, {
      userId,
      action: 'bulk_update',
      entity: 'client',
      entityId: row.id,
    });
    return c.json(
      clientSchema.parse({
        ...row,
        archivedAt: row.archivedAt?.toISOString() ?? null,
      })
    );
  });
  app.delete('/api/clients/:id', async (c) => {
    const { db, userId } = actor(c);
    const [row] = await db
      .update(clients)
      .set({ archivedAt: new Date() })
      .where(and(eq(clients.userId, userId), eq(clients.id, c.req.param('id'))))
      .returning();
    if (!row) throw new HttpError(404, 'Client not found.');
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'client',
      entityId: row.id,
    });
    return c.json({ archived: true });
  });
  for (const method of ['post', 'patch'] as const) {
    app[method](
      method === 'post' ? '/api/invoices' : '/api/invoices/:id',
      async (c) => {
        const { db, userId } = actor(c),
          input = parseInput(invoiceInputSchema, await readJson(c));
        if (input.paidOn && input.paidOn > londonDate())
          throw new HttpError(
            400,
            'A paid invoice cannot have a future payment date.'
          );
        const [client] = await db
          .select()
          .from(clients)
          .where(
            and(eq(clients.userId, userId), eq(clients.id, input.clientId))
          );
        if (!client) throw new HttpError(404, 'Client not found.');
        if (client.archivedAt && method === 'post')
          throw new HttpError(400, 'Choose an active client.');
        const [row] = await write(() =>
          method === 'post'
            ? db
                .insert(invoices)
                .values({ id: crypto.randomUUID(), userId, ...input })
                .returning()
            : db
                .update(invoices)
                .set(input)
                .where(
                  and(
                    eq(invoices.userId, userId),
                    eq(invoices.id, c.req.param('id'))
                  )
                )
                .returning()
        );
        if (!row) throw new HttpError(404, 'Invoice not found.');
        await recordAudit(db, {
          userId,
          action: 'bulk_update',
          entity: 'invoice',
          entityId: row.id,
        });
        return c.json(invoiceSchema.parse(row), method === 'post' ? 201 : 200);
      }
    );
  }
  app.post('/api/invoices/:id/paid', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(invoicePaidSchema, await readJson(c));
    const [current] = await db
      .select()
      .from(invoices)
      .where(
        and(eq(invoices.userId, userId), eq(invoices.id, c.req.param('id')))
      );
    if (!current) throw new HttpError(404, 'Invoice not found.');
    if (current.status !== 'sent')
      throw new HttpError(409, 'Only a sent invoice can be marked paid.');
    if (input.paidOn > londonDate())
      throw new HttpError(400, 'Payment date cannot be in the future.');
    const { id: _id, userId: _owner, ...fields } = current;
    parseInput(invoiceInputSchema, {
      ...fields,
      status: 'paid',
      paidOn: input.paidOn,
    });
    const [row] = await db
      .update(invoices)
      .set({ status: 'paid', paidOn: input.paidOn })
      .where(
        and(
          eq(invoices.userId, userId),
          eq(invoices.id, current.id),
          eq(invoices.status, 'sent')
        )
      )
      .returning();
    if (!row)
      throw new HttpError(409, 'Invoice changed. Refresh and try again.');
    await recordAudit(db, {
      userId,
      action: 'bulk_update',
      entity: 'invoice',
      entityId: row.id,
      detail: { status: 'paid', paidOn: input.paidOn },
    });
    return c.json(invoiceSchema.parse(row));
  });
  for (const method of ['post', 'patch'] as const) {
    app[method](
      method === 'post'
        ? '/api/business-expenses'
        : '/api/business-expenses/:id',
      async (c) => {
        const { db, userId } = actor(c),
          input = parseInput(expenseInputSchema, await readJson(c));
        if (input.spentOn > londonDate())
          throw new HttpError(400, 'Record expenses when actually spent.');
        const [row] = await write(() =>
          method === 'post'
            ? db
                .insert(businessExpenses)
                .values({ id: crypto.randomUUID(), userId, ...input })
                .returning()
            : db
                .update(businessExpenses)
                .set(input)
                .where(
                  and(
                    eq(businessExpenses.userId, userId),
                    eq(businessExpenses.id, c.req.param('id'))
                  )
                )
                .returning()
        );
        if (!row) throw new HttpError(404, 'Expense not found.');
        await recordAudit(db, {
          userId,
          action: 'bulk_update',
          entity: 'business_expense',
          entityId: row.id,
        });
        return c.json(expenseSchema.parse(row), method === 'post' ? 201 : 200);
      }
    );
  }
  app.delete('/api/business-expenses/:id', async (c) => {
    const { db, userId } = actor(c);
    const [row] = await db
      .delete(businessExpenses)
      .where(
        and(
          eq(businessExpenses.userId, userId),
          eq(businessExpenses.id, c.req.param('id'))
        )
      )
      .returning();
    if (!row) throw new HttpError(404, 'Expense not found.');
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'business_expense',
      entityId: row.id,
    });
    return c.json({ deleted: true });
  });
  app.post('/api/tax-payments', async (c) => {
    const { db, userId } = actor(c),
      input = parseInput(taxPaymentInputSchema, await readJson(c));
    if (input.paidOn > londonDate())
      throw new HttpError(400, 'Tax payment date cannot be in the future.');
    const [row] = await db
      .insert(taxPayments)
      .values({ id: crypto.randomUUID(), userId, ...input })
      .returning();
    await recordAudit(db, {
      userId,
      action: 'bulk_update',
      entity: 'tax_payment',
      entityId: row!.id,
    });
    return c.json(taxPaymentSchema.parse(row), 201);
  });
  app.delete('/api/tax-payments/:id', async (c) => {
    const { db, userId } = actor(c);
    const [row] = await db
      .delete(taxPayments)
      .where(
        and(
          eq(taxPayments.userId, userId),
          eq(taxPayments.id, c.req.param('id'))
        )
      )
      .returning();
    if (!row) throw new HttpError(404, 'Tax payment not found.');
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'tax_payment',
      entityId: row.id,
    });
    return c.json({ deleted: true });
  });
}
