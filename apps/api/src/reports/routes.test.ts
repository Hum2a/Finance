import { PGlite } from '@electric-sql/pglite';
import {
  accounts,
  balanceSnapshots,
  contributions,
  providers,
  schema,
  user,
} from '@finance/db';
import { taxYearReportSchema } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { HttpError } from '../savings/http';
import { registerReportRoutes } from './routes';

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
registerReportRoutes(app);
beforeAll(async () => {
  await client.exec(migrationSql());
  for (const id of ['owner', 'other']) {
    await db
      .insert(user)
      .values({
        id,
        name: id,
        email: `${id}@example.com`,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    await db
      .insert(providers)
      .values({
        id: `${id}-bank`,
        userId: id,
        name: id === 'owner' ? 'Bank, "plc"' : 'Private bank',
        colour: '#123456',
      });
    await db
      .insert(accounts)
      .values({
        id: `${id}-account`,
        userId: id,
        providerId: `${id}-bank`,
        name: id === 'owner' ? '=Recorded saver' : 'Private saver',
        type: 'easy_access',
        isIsa: false,
        isaType: null,
        openedOn: '2024-01-01',
        archivedAt: new Date('2026-06-01'),
      });
    await db
      .insert(contributions)
      .values({
        id: `${id}-interest`,
        userId: id,
        accountId: `${id}-account`,
        kind: 'interest',
        amountPence: id === 'owner' ? 12345 : 999999,
        contributedOn: '2026-04-05',
        taxYear: '2025/26',
      });
    await db
      .insert(balanceSnapshots)
      .values({
        id: `${id}-balance`,
        userId: id,
        accountId: `${id}-account`,
        balancePence: 100000,
        recordedOn: '2026-04-05',
      });
  }
});
afterAll(() => client.close());
describe('tax-year report API', () => {
  it('returns validated owned history, including archived accounts, with private caching disabled', async () => {
    const response = await app.request('/api/reports/2025-26');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const report = taxYearReportSchema.parse(await response.json());
    expect(report.taxableInterest.totalPence).toBe(12345);
    expect(report.taxableInterest.rows[0]?.archived).toBe(true);
    expect(report.balances).toHaveLength(1);
    expect(JSON.stringify(report)).not.toContain('Private');
    expect((await app.request('/api/reports/2025%2F26')).status).toBe(200);
  });
  it('downloads one CSV using the shared rows and existing quoting helper', async () => {
    const response = await app.request('/api/reports/2025-26.csv');
    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(response.headers.get('content-disposition')).toContain(
      'finance-tax-year-2025-26.csv'
    );
    const csv = await response.text();
    expect(csv).toContain(
      'section,tax_year,provider,account,metric,amount_pence'
    );
    expect(csv).toContain('"Bank, ""plc"""');
    expect(csv).toContain("'=Recorded saver");
    expect(csv).toContain('interest_received,12345');
    expect(csv).toContain('opening_balance,,');
    expect(csv).not.toContain('Private');
  });
  it('rejects malformed and mismatched years before building a report', async () => {
    for (const path of ['2025-27', '2025', 'nonsense.csv'])
      expect((await app.request(`/api/reports/${path}`)).status).toBe(400);
  });
});
