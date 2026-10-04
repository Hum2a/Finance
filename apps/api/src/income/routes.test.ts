import { PGlite } from '@electric-sql/pglite';
import {
  accounts,
  balanceSnapshots,
  contributions,
  businessExpenses,
  clients,
  invoices,
  providers,
  schema,
  taxPayments,
  user,
  userSettings,
} from '@finance/db';
import {
  addCalendarDays,
  adjacentTaxYear,
  incomeResponseSchema,
  londonDate,
  ukTaxYear,
} from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { registerDataRoutes } from '../data/routes';
import { registerNotificationRoutes } from '../notifications/routes';
import { registerPsaRoutes } from '../interest/psa-routes';
import { HttpError } from '../savings/http';
import { registerIncomeRoutes } from './routes';

const client = new PGlite(),
  db = drizzle(client, { schema }),
  app = new Hono<ApiEnv>();
app.use('*', async (c, next) => {
  c.set('db', db as never);
  c.set('user', { id: 'owner', name: 'Owner', email: 'owner@example.com' });
  await next();
});
app.onError((e, c) =>
  c.json({ error: e.message }, e instanceof HttpError ? e.status : 500)
);
registerIncomeRoutes(app);
registerDataRoutes(app);
registerPsaRoutes(app);
registerNotificationRoutes(app, () => {
  throw new Error('No email expected.');
});
const send = (path: string, body: unknown, method = 'POST') =>
  app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const today = londonDate(),
  year = ukTaxYear(today);
const invoiceInput = (clientId: string) => ({
  clientId,
  number: 'INV-001',
  issuedOn: '2026-04-06',
  dueOn: today,
  paidOn: null,
  amountPence: 2_500_000,
  status: 'sent',
  notes: null,
});
beforeAll(async () => {
  await client.exec(migrationSql());
  for (const id of ['owner', 'other']) {
    await db.insert(user).values({
      id,
      name: id,
      email: `${id}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await db
      .insert(clients)
      .values({ id: `${id}-client`, userId: id, name: `${id} client` });
    await db.insert(providers).values({
      id: `${id}-bank`,
      userId: id,
      name: 'Bank',
      colour: '#123456',
    });
    await db.insert(accounts).values({
      id: `${id}-pot`,
      userId: id,
      providerId: `${id}-bank`,
      name: 'Tax pot',
      type: 'easy_access',
      isIsa: false,
      isaType: null,
      openedOn: '2024-04-06',
    });
  }
});
beforeEach(async () => {
  await db.delete(contributions).where(eq(contributions.userId, 'owner'));
  await db.delete(balanceSnapshots).where(eq(balanceSnapshots.userId, 'owner'));
  await db.delete(invoices).where(eq(invoices.userId, 'owner'));
  await db.delete(businessExpenses).where(eq(businessExpenses.userId, 'owner'));
  await db.delete(taxPayments).where(eq(taxPayments.userId, 'owner'));
  await db.delete(userSettings).where(eq(userSettings.userId, 'owner'));
});
afterAll(async () => {
  await client.close();
});
describe('income API, ownership and backups', () => {
  it('reconciles tax-pot funding after the latest statement, excluding planned and future movements', async () => {
    await db
      .insert(balanceSnapshots)
      .values({
        id: 'pot-statement',
        userId: 'owner',
        accountId: 'owner-pot',
        recordedOn: addCalendarDays(today, -1),
        balancePence: 500_000,
      });
    await db.insert(contributions).values([
      {
        id: 'pot-funding',
        userId: 'owner',
        accountId: 'owner-pot',
        contributedOn: today,
        taxYear: year,
        amountPence: 100_000,
        kind: 'deposit',
        affectsBalance: true,
        isPlanned: false,
        isIsaSubscription: false,
      },
      {
        id: 'pot-planned',
        userId: 'owner',
        accountId: 'owner-pot',
        contributedOn: today,
        taxYear: year,
        amountPence: -900_000,
        kind: 'withdrawal',
        affectsBalance: true,
        isPlanned: true,
        isIsaSubscription: false,
      },
    ]);
    await send('/api/settings', { taxPotAccountId: 'owner-pot' }, 'PATCH');
    const data = incomeResponseSchema.parse(
      await (await app.request('/api/income')).json()
    );
    expect(data.summary.taxPot).toMatchObject({
      balancePence: 600_000,
      balanceOn: addCalendarDays(today, -1),
    });
  });
  it('creates a client and invoice, posts payment, deducts expenses and records HMRC payments', async () => {
    const added = await send('/api/clients', {
      name: 'Studio',
      notes: 'Development',
    });
    expect(added.status).toBe(201);
    const newClient = await added.json();
    const created = await send('/api/invoices', invoiceInput(newClient.id));
    expect(created.status).toBe(201);
    const row = await created.json();
    expect(
      incomeResponseSchema.parse(
        await (await app.request('/api/income')).json()
      ).summary.incomePence
    ).toBe(0);
    const paid = await send(`/api/invoices/${row.id}/paid`, { paidOn: today });
    expect(paid.status).toBe(200);
    expect(
      (await send(`/api/invoices/${row.id}/paid`, { paidOn: today })).status
    ).toBe(409);
    const expense = await send('/api/business-expenses', {
      spentOn: today,
      amountPence: 50_000,
      category: 'office',
      description: 'Software',
    });
    expect(expense.status).toBe(201);
    expect(
      (
        await send('/api/tax-payments', {
          taxYear: year,
          paidOn: today,
          kind: 'other',
          amountPence: 10_000,
        })
      ).status
    ).toBe(201);
    const data = incomeResponseSchema.parse(
      await (await app.request('/api/income')).json()
    );
    expect(data.summary).toMatchObject({
      incomePence: 2_500_000,
      expensesPence: 50_000,
      profitPence: 2_450_000,
      totalPence: 310_180,
      alreadyPaidPence: 10_000,
      stillDuePence: 300_180,
    });
    expect(data.clients.some((c) => c.id === 'other-client')).toBe(false);
    const psa = await (await app.request(`/api/psa?tax_year=${year}`)).json();
    expect(psa).toMatchObject({
      incomeSource: 'freelance',
      otherIncomePence: 2_450_000,
    });
  });
  it('prevents cross-user references and mutations, invalid status/date pairs and future cash', async () => {
    expect(
      (await send('/api/invoices', invoiceInput('other-client'))).status
    ).toBe(404);
    expect(
      (await send('/api/settings', { taxPotAccountId: 'other-pot' }, 'PATCH'))
        .status
    ).toBe(400);
    expect(
      (
        await send(
          '/api/clients/other-client',
          { name: 'Hijack', notes: null },
          'PATCH'
        )
      ).status
    ).toBe(404);
    expect(
      (await app.request('/api/clients/other-client', { method: 'DELETE' }))
        .status
    ).toBe(404);
    expect(
      (
        await send('/api/invoices', {
          ...invoiceInput('owner-client'),
          status: 'paid',
          paidOn: null,
        })
      ).status
    ).toBe(400);
    expect(
      (
        await send('/api/business-expenses', {
          spentOn: '2099-01-01',
          amountPence: 500,
          category: 'office',
          description: 'Future',
        })
      ).status
    ).toBe(400);
    await db.insert(invoices).values({
      id: 'other-invoice',
      userId: 'other',
      ...(invoiceInput('other-client') as typeof invoices.$inferInsert),
    });
    expect(
      (await send('/api/invoices/other-invoice/paid', { paidOn: today })).status
    ).toBe(404);
  });
  it('exports all income tables in version 4/CSV and restores with ownership remapped', async () => {
    await send('/api/invoices', invoiceInput('owner-client'));
    await send('/api/business-expenses', {
      spentOn: today,
      amountPence: 10_000,
      category: 'travel',
      description: 'Client travel',
    });
    await send('/api/tax-payments', {
      taxYear: year,
      paidOn: today,
      kind: 'other',
      amountPence: 5000,
    });
    await send(
      '/api/settings',
      {
        taxPotAccountId: 'owner-pot',
        previousYearLiabilityPenceByYear: {
          [adjacentTaxYear(year, -1)]: 200_000,
        },
      },
      'PATCH'
    );
    const backup = await (await app.request('/api/backup')).json();
    expect(backup.version).toBe(4);
    expect(backup.invoices).toHaveLength(1);
    expect(backup.businessExpenses).toHaveLength(1);
    expect(backup.taxPayments).toHaveLength(1);
    expect(
      backup.clients.every((r: { userId: string }) => r.userId === 'owner')
    ).toBe(true);
    const csv = await (await app.request('/api/export/csv')).arrayBuffer();
    const zipText = new TextDecoder().decode(csv);
    for (const name of [
      'clients.csv',
      'invoices.csv',
      'business_expenses.csv',
      'tax_payments.csv',
    ])
      expect(zipText).toContain(name);
    expect(zipText).not.toContain('other-client');
    backup.invoices[0].userId = 'not-the-restoring-user';
    const restored = await send('/api/backup/restore', {
      confirm: true,
      backup,
    });
    expect(restored.status).toBe(200);
    expect(
      (await db.select().from(invoices).where(eq(invoices.userId, 'owner')))[0]
        ?.userId
    ).toBe('owner');
    expect(
      (await db.select().from(clients).where(eq(clients.userId, 'other'))).some(
        (r) => r.id === 'other-client'
      )
    ).toBe(true);
    expect(
      (
        await db
          .select()
          .from(userSettings)
          .where(eq(userSettings.userId, 'owner'))
      )[0]?.taxPotAccountId
    ).toBe('owner-pot');
  });
  it('preserves income and new preferences when restoring an older backup, and rejects incomplete groups', async () => {
    await send('/api/invoices', invoiceInput('owner-client'));
    await send(
      '/api/settings',
      {
        taxPotAccountId: 'owner-pot',
        mtdQualifyingIncomePenceByYear: { '2024/25': 5_000_001 },
      },
      'PATCH'
    );
    const backup = await (await app.request('/api/backup')).json();
    const partial = { ...backup };
    delete partial.taxPayments;
    expect(
      (await send('/api/backup/restore', { confirm: true, backup: partial }))
        .status
    ).toBe(400);
    for (const key of [
      'clients',
      'invoices',
      'businessExpenses',
      'taxPayments',
    ])
      delete backup[key];
    backup.version = 3;
    for (const key of [
      'taxPotAccountId',
      'previousYearLiabilityPenceByYear',
      'taxCollectedAtSourcePenceByYear',
      'mtdQualifyingIncomePenceByYear',
    ])
      delete backup.userSettings[key];
    expect(
      (await send('/api/backup/restore', { confirm: true, backup })).status
    ).toBe(200);
    expect(
      await db.select().from(invoices).where(eq(invoices.userId, 'owner'))
    ).toHaveLength(1);
    const [settings] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, 'owner'));
    expect(settings).toMatchObject({
      taxPotAccountId: 'owner-pot',
      mtdQualifyingIncomePenceByYear: { '2024/25': 5_000_001 },
    });
  });
});
