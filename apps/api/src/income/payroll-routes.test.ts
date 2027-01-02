import { PGlite } from '@electric-sql/pglite';
import { auditEvents, clients, invoices, payrollPayments, payrollSources, schema, setRlsContext, user, userSettings } from '@finance/db';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { registerDataRoutes } from '../data/routes';
import { registerNotificationRoutes } from '../notifications/routes';
import { registerReportRoutes } from '../reports/routes';
import { registerPsaRoutes } from '../interest/psa-routes';
import { HttpError } from '../savings/http';
import { registerIncomeRoutes } from './routes';

const pg = new PGlite(), db = drizzle(pg, { schema }), app = new Hono<ApiEnv>();
app.use('*', async (c, next) => { c.set('db', db as never); c.set('user', { id: 'owner', email: 'owner@example.com', name: 'Owner' }); await next(); });
app.onError((e, c) => c.json({ error: e.message }, e instanceof HttpError ? e.status : 500));
registerIncomeRoutes(app); registerDataRoutes(app); registerReportRoutes(app); registerPsaRoutes(app);
registerNotificationRoutes(app, () => { throw Error('No email'); });
const send = (path: string, body: unknown, method = 'POST') => app.request(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const sourceInput = { name: 'August job', kind: 'job', startedOn: '2026-08-10', endedOn: null, schedule: 'monthly', payDay: 31, usualNetPence: 250000, usualGrossPence: 300000, usualPayePence: 25000 };
const payment = (sourceId: string, patch: Record<string, unknown> = {}) => ({ sourceId, paidOn: '2026-08-31', periodMonth: '2026-08', netPence: 200000, grossPence: 250000, payePence: 20000, notes: null, ...patch });
const save = (payments: unknown[], requestId = crypto.randomUUID()) => send('/api/payroll/payments/bulk', { requestId, payments });
async function source(patch: Record<string, unknown> = {}) { const response = await send('/api/payroll/sources', { ...sourceInput, ...patch }); expect(response.status).toBe(201); return await response.json() as { id: string }; }
const income = async () => await (await app.request('/api/income?tax_year=2026/27')).json();

beforeAll(async () => {
  await pg.exec(migrationSql());
  for (const id of ['owner', 'other']) await db.insert(user).values({ id, email: `${id}@example.com`, name: id, emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
  await db.insert(payrollSources).values({ ...sourceInput, id: 'private', userId: 'other', kind: 'job', schedule: 'monthly' });
});
beforeEach(async () => {
  await pg.exec('RESET ROLE; ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS reject_payroll_test;');
  await db.delete(payrollPayments).where(eq(payrollPayments.userId, 'owner'));
  await db.delete(payrollSources).where(eq(payrollSources.userId, 'owner'));
  await db.delete(invoices).where(eq(invoices.userId, 'owner'));
  await db.delete(clients).where(eq(clients.userId, 'owner'));
  await db.delete(userSettings).where(eq(userSettings.userId, 'owner'));
  await db.delete(auditEvents);
  await pg.exec('SET ROLE finance_app'); await setRlsContext(db, { userId: 'owner' });
});
afterAll(async () => { await pg.close(); });

describe('multiple payrolls, contracts and income compatibility', () => {
  it('persists annual salary settings and estimated months, then accepts individual actual overrides', async () => {
    const role = await source({ salaryEstimate: { annualGrossPence: 3600000, pensionBps: 500, studentLoan: 'plan_2' } });
    expect((await income()).payrollPayments).toHaveLength(0);
    expect((await income()).payrollSources[0].salaryEstimate).toMatchObject({ annualGrossPence: 3600000, pensionBps: 500, studentLoan: 'plan_2', pensionMethod: 'salary_sacrifice' });
    const response = await save([payment(role.id, { amountsEstimated: true })]); expect(response.status).toBe(201);
    const [paid] = await response.json();
    let data = await income(); expect(data.summary.salaryIncomplete).toBe(true);
    expect(data.summary.salaryGrossPence).toBeNull(); expect(data.summary.salaryPayePence).toBeNull();
    const report = await (await app.request('/api/reports/2026-27')).json(); expect(report.salary).toBeNull(); expect(report.notes.join(' ')).toContain('payslip details are incomplete');
    expect((await send(`/api/payroll/sources/${role.id}`, { ...sourceInput, salaryEstimate: { annualGrossPence: 4800000 } }, 'PATCH')).status).toBe(200);
    data = await income(); expect(data.payrollPayments[0]).toMatchObject({ netPence: 200000, grossPence: 250000, amountsEstimated: true });
    // An older client must not confirm estimates merely by omitting the new field.
    expect((await send(`/api/payroll/payments/${paid.id}`, payment(role.id), 'PATCH')).status).toBe(200);
    expect((await income()).summary.salaryIncomplete).toBe(true);
    expect((await send(`/api/payroll/payments/${paid.id}`, payment(role.id, { netPence: 201000, grossPence: 255000, payePence: 20500, amountsEstimated: false }), 'PATCH')).status).toBe(200);
    data = await income(); expect(data.summary).toMatchObject({ salaryIncomplete: false, salaryGrossPence: 255000, salaryPayePence: 20500 });
    expect((await send('/api/payroll/sources/private', { ...sourceInput, salaryEstimate: { annualGrossPence: 4800000 } }, 'PATCH')).status).toBe(404);
    expect((await send(`/api/payroll/sources/${role.id}`, { ...sourceInput, salaryEstimate: { annualGrossPence: -1 } }, 'PATCH')).status).toBe(400);
  });
  it('round trips annual settings and estimated provenance and restores old payroll records with defaults', async () => {
    const role = await source({ salaryEstimate: { annualGrossPence: 3600000 } }); await save([payment(role.id, { amountsEstimated: true })]);
    const backup = await (await app.request('/api/backup')).json();
    expect((await send('/api/backup/restore', { confirm: true, backup })).status).toBe(200);
    expect((await income()).payrollSources[0].salaryEstimate.annualGrossPence).toBe(3600000);
    expect((await income()).payrollPayments[0].amountsEstimated).toBe(true);
    const csv = new TextDecoder().decode(await (await app.request('/api/export/csv')).arrayBuffer());
    expect(csv).toContain('salaryEstimate'); expect(csv).toContain('3600000'); expect(csv).toContain('amountsEstimated');
    for (const row of backup.payrollSources) delete row.salaryEstimate;
    for (const row of backup.payrollPayments) delete row.amountsEstimated;
    expect((await send('/api/backup/restore', { confirm: true, backup })).status).toBe(200);
    expect((await income()).payrollSources[0].salaryEstimate).toBeNull();
    expect((await income()).payrollPayments[0].amountsEstimated).toBe(false);
  });
  it('keeps per-payment tax codes, preserves omitted fields and never recalculates actual PAYE', async () => {
    const role = await source({ usualTaxCode: ' 1257l ' }), requestId = crypto.randomUUID();
    const rows = [payment(role.id, { taxCode: '1257l m1' }), payment(role.id, { paidOn: '2026-09-30', periodMonth: '2026-09', taxCode: '1257L' })];
    const response = await save(rows, requestId); expect(response.status).toBe(201);
    const paid = await response.json(); expect(paid.map((p: { taxCode: string }) => p.taxCode)).toEqual(['1257L M1', '1257L']);
    expect((await save(rows, requestId)).status).toBe(201);
    expect((await save([{ ...rows[0], taxCode: 'BR' }, rows[1]], requestId)).status).toBe(409);
    expect((await send(`/api/payroll/sources/${role.id}`, { ...sourceInput, usualTaxCode: 'BR' }, 'PATCH')).status).toBe(200);
    expect((await send(`/api/payroll/sources/${role.id}`, sourceInput, 'PATCH')).status).toBe(200);
    let data = await income(); expect(data.payrollSources[0].usualTaxCode).toBe('BR');
    expect(data.payrollPayments.map((p: { taxCode: string }) => p.taxCode).sort()).toEqual(['1257L', '1257L M1']);
    expect((await send(`/api/payroll/payments/${paid[0].id}`, payment(role.id), 'PATCH')).status).toBe(200);
    data = await income(); expect(data.payrollPayments.find((p: { id: string }) => p.id === paid[0].id).taxCode).toBe('1257L M1');
    const before = data.summary;
    expect((await send(`/api/payroll/payments/${paid[0].id}`, payment(role.id, { taxCode: ' k475 ' }), 'PATCH')).status).toBe(200);
    data = await income(); expect(data.payrollPayments.find((p: { id: string }) => p.id === paid[0].id).taxCode).toBe('K475');
    expect(data.summary).toEqual(before);
    expect((await send(`/api/payroll/payments/${paid[0].id}`, payment(role.id, { taxCode: null }), 'PATCH')).status).toBe(200);
    expect((await income()).payrollPayments.find((p: { id: string }) => p.id === paid[0].id).taxCode).toBeNull();
    expect((await save([payment(role.id, { periodMonth: null, taxCode: 'bad/code' })])).status).toBe(400);
    expect((await send('/api/payroll/sources/private', { ...sourceInput, usualTaxCode: 'BR' }, 'PATCH')).status).toBe(404);
  });
  it('sums actual pay across roles, marks net-only payments incomplete and updates reports and PSA', async () => {
    const main = await source(), side = await source({ name: 'Second payroll', usualNetPence: 20000 });
    expect((await save([payment(main.id), payment(main.id, { paidOn: '2026-09-30', periodMonth: '2026-09', netPence: 250000, grossPence: 300000, payePence: 25000 }), payment(side.id, { netPence: 20000, grossPence: null, payePence: null })])).status).toBe(201);
    let data = await income();
    expect(data.summary.salaryGrossPence).toBe(550000);
    expect(data.summary.salaryPayePence).toBe(45000);
    expect(data.summary.salaryIncomplete).toBe(true);
    const incompleteReport = await (await app.request('/api/reports/2026-27')).json();
    expect(incompleteReport.salary).toMatchObject({ basis: 'records', incomplete: true });
    expect(incompleteReport.notes.join(' ')).toContain('known subtotals');
    const small = data.payrollPayments.find((p: { sourceId: string }) => p.sourceId === side.id);
    expect((await send(`/api/payroll/payments/${small.id}`, payment(side.id, { netPence: 20000, grossPence: 20000, payePence: 0 }), 'PATCH')).status).toBe(200);
    data = await income(); expect(data.summary.salaryGrossPence).toBe(570000); expect(data.summary.salaryIncomplete).toBe(false);
    const report = await (await app.request('/api/reports/2026-27')).json();
    expect(report.salary.grossPence).toBe(570000);
    expect(report.notes.join(' ')).toContain('dated received payments');
    const psa = await (await app.request('/api/psa?tax_year=2026/27')).json();
    expect(psa.incomeSource).toBe('salary'); expect(psa.otherIncomePence).toBe(570000);
  });
  it('exports tax codes in CSV while keeping them out of audits and enforcing database format', async () => {
    const role = await source({ usualTaxCode: 'SD3' }); await save([payment(role.id, { taxCode: 'C1257L M1' })]);
    const response = await app.request('/api/export/csv'); expect(response.status).toBe(200);
    // The archive uses ZIP STORE, so the CSV entries remain uncompressed UTF-8.
    const csv = new TextDecoder().decode(await response.arrayBuffer());
    expect(csv).toContain('usualPayePence,usualTaxCode,salaryEstimate,archivedAt\n');
    expect(csv).toContain('payePence,taxCode,amountsEstimated,notes\n');
    expect(csv).toContain(',SD3,'); expect(csv).toContain(',C1257L M1,');
    const audits = JSON.stringify(await db.select().from(auditEvents));
    expect(audits).not.toContain('SD3'); expect(audits).not.toContain('C1257L M1');
    await expect(db.insert(payrollPayments).values({ ...payment(role.id), id: 'invalid-code', userId: 'owner', periodMonth: null, taxCode: 'lowercase' })).rejects.toThrow();
    await expect(db.update(payrollSources).set({ usualTaxCode: 'A'.repeat(25) }).where(eq(payrollSources.id, role.id))).rejects.toThrow();
  });
  it('makes batch retries safe, rejects duplicate months atomically and retains actual overrides', async () => {
    const role = await source(), requestId = crypto.randomUUID();
    const rows = [payment(role.id)];
    const first = await (await save(rows, requestId)).json();
    const retry = await (await save(rows, requestId)).json(); expect(retry).toEqual(first);
    expect(await db.select().from(payrollPayments)).toHaveLength(1);
    expect((await save([payment(role.id, { paidOn: '2026-09-30', periodMonth: '2026-09' }), payment(role.id)])).status).toBe(409);
    expect(await db.select().from(payrollPayments)).toHaveLength(1);
    expect((await save([payment(role.id, { netPence: 3 })], requestId)).status).toBe(409);
  });
  it('rejects future pay and cross-user sources with both API ownership and forced RLS', async () => {
    const role = await source();
    expect((await save([payment(role.id, { paidOn: '2099-01-01' })])).status).toBe(400);
    expect((await save([payment('private')])).status).toBe(404);
    expect((await send('/api/payroll/sources/private', sourceInput, 'PATCH')).status).toBe(404);
    expect((await db.select().from(payrollSources)).map((r) => r.id)).toEqual([role.id]);
    await expect(db.insert(payrollPayments).values({ ...payment('private'), id: 'bad', userId: 'owner', netPence: 1, grossPence: null, payePence: null })).rejects.toThrow();
    await setRlsContext(db, {}); expect(await db.select().from(payrollSources)).toHaveLength(0);
  });
  it('archives and restores a role without losing income, and edits or deletes received payments', async () => {
    const role = await source(); const [paid] = await (await save([payment(role.id)])).json();
    expect((await app.request(`/api/payroll/sources/${role.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await income()).summary.salaryGrossPence).toBe(250000);
    expect((await save([payment(role.id, { periodMonth: '2026-09', paidOn: '2026-09-30' })])).status).toBe(400);
    expect((await app.request(`/api/payroll/sources/${role.id}/restore`, { method: 'POST' })).status).toBe(200);
    expect((await send(`/api/payroll/payments/${paid.id}`, payment(role.id, { grossPence: 260000 }), 'PATCH')).status).toBe(200);
    expect((await income()).summary.salaryGrossPence).toBe(260000);
    expect((await app.request(`/api/payroll/payments/${paid.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await income()).payrollPayments).toHaveLength(0);
  });
  it('retains manual salary mode and switches to records without double counting', async () => {
    expect((await send('/api/settings', { salaryGrossPenceByYear: { '2026/27': 3600000 }, salaryPayePenceByYear: { '2026/27': 480000 } }, 'PATCH')).status).toBe(200);
    const role = await source(); await save([payment(role.id)]);
    expect((await income()).summary.salaryGrossPence).toBe(3600000);
    await send('/api/settings', { salaryRecordModeByYear: { '2026/27': 'records' } }, 'PATCH');
    expect((await income()).summary.salaryGrossPence).toBe(250000);
    await send('/api/settings', { salaryRecordModeByYear: { '2026/27': 'annual' } }, 'PATCH');
    expect((await income()).summary.salaryGrossPence).toBe(3600000);
  });
  it('records a paid contract and new client together, reuses clients, and prevents retry duplicates', async () => {
    const body = { requestId: crypto.randomUUID(), clientId: null, clientName: 'Studio', paidOn: '2026-09-15', amountPence: 70000, notes: 'Website work' };
    expect((await send('/api/income/contract-payment', body)).status).toBe(201);
    expect((await send('/api/income/contract-payment', body)).status).toBe(201);
    expect((await send('/api/income/contract-payment', { ...body, clientName: 'Different studio' })).status).toBe(409);
    expect(await db.select().from(clients)).toHaveLength(1); expect(await db.select().from(invoices)).toHaveLength(1);
    expect((await income()).summary.incomePence).toBe(70000);
    expect((await send('/api/income/contract-payment', { ...body, requestId: crypto.randomUUID(), amountPence: 40000 })).status).toBe(201);
    expect(await db.select().from(clients)).toHaveLength(1);
  });
  it('round trips payroll, preserves it when old backups omit it and rejects incomplete groups', async () => {
    const role = await source({ usualTaxCode: 'BR' }); await save([payment(role.id, { taxCode: '1257L M1' })]);
    const backup = await (await app.request('/api/backup')).json();
    expect(backup.payrollPayments).toHaveLength(1);
    expect((await send('/api/backup/restore', { confirm: true, backup })).status).toBe(200);
    expect((await income()).summary.salaryGrossPence).toBe(250000);
    expect((await income()).payrollPayments[0].taxCode).toBe('1257L M1');
    expect((await income()).payrollSources[0].usualTaxCode).toBe('BR');
    const old = { ...backup }; delete old.payrollSources; delete old.payrollPayments;
    if (old.userSettings) delete old.userSettings.salaryRecordModeByYear;
    expect((await send('/api/backup/restore', { confirm: true, backup: old })).status).toBe(200);
    expect(await db.select().from(payrollPayments)).toHaveLength(1);
    expect((await send('/api/backup/restore', { confirm: true, backup: { ...old, payrollSources: backup.payrollSources } })).status).toBe(400);
    for (const row of backup.payrollSources) delete row.usualTaxCode;
    for (const row of backup.payrollPayments) delete row.taxCode;
    expect((await send('/api/backup/restore', { confirm: true, backup })).status).toBe(200);
    expect((await income()).payrollPayments[0].taxCode).toBeNull();
    expect((await income()).payrollSources[0].usualTaxCode).toBeNull();
  });
  it('rolls back payments and contract-client creation when audits fail', async () => {
    const role = await source();
    await pg.exec("RESET ROLE; ALTER TABLE audit_events ADD CONSTRAINT reject_payroll_test CHECK (entity NOT IN ('payroll_payment', 'invoice')); SET ROLE finance_app;");
    expect((await save([payment(role.id)])).status).toBe(500); expect(await db.select().from(payrollPayments)).toHaveLength(0);
    expect((await send('/api/income/contract-payment', { requestId: crypto.randomUUID(), clientId: null, clientName: 'Failing studio', paidOn: '2026-09-15', amountPence: 10000, notes: null })).status).toBe(500);
    expect(await db.select().from(clients)).toHaveLength(0); expect(await db.select().from(invoices)).toHaveLength(0);
  });
  it('accepts raw array and {items} bulk bodies idempotently (PRJ-2523)', async () => {
    const role = await source();
    const raw = [payment(role.id)];
    expect((await send('/api/payroll/payments/bulk', raw)).status).toBe(201);
    // Same raw array again: deterministic requestId makes the retry a no-op.
    expect((await send('/api/payroll/payments/bulk', raw)).status).toBe(201);
    expect(await db.select().from(payrollPayments)).toHaveLength(1);
    const sept = payment(role.id, { paidOn: '2026-09-30', periodMonth: '2026-09' });
    expect((await send('/api/payroll/payments/bulk', { requestId: crypto.randomUUID(), items: [sept] })).status).toBe(201);
    expect(await db.select().from(payrollPayments)).toHaveLength(2);
  });
});
