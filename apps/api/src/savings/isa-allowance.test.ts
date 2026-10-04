import { PGlite } from '@electric-sql/pglite';
import {
  accounts,
  contributions,
  providers,
  schema,
  user,
  userSettings,
} from '@finance/db';
import { backupSchema, londonDate, taxYearEndDate, ukTaxYear } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { registerNotificationRoutes } from '../notifications/routes';
import { registerPsaRoutes } from '../interest/psa-routes';
import { registerDataRoutes } from '../data/routes';
import { registerSavingsRoutes } from './routes';
import { registerActivityRoutes } from './activity-routes';
import { HttpError } from './http';

const client = new PGlite();
const db = drizzle(client, { schema });
const app = new Hono<ApiEnv>();
app.use('*', async (c, next) => {
  c.set('db', db as never);
  c.set('user', { id: 'owner', email: 'owner@example.com', name: 'Owner' });
  await next();
});
app.onError((error, c) =>
  c.json(
    { error: error.message },
    error instanceof HttpError ? error.status : 500
  )
);
registerSavingsRoutes(app);
registerActivityRoutes(app);
registerPsaRoutes(app);
registerDataRoutes(app);
registerNotificationRoutes(app, () => {
  throw new Error('No email expected in ISA tests');
});
const patchSettings = (input: unknown) =>
  app.request('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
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
        name: 'Bank',
        colour: '#123456',
      });
    await db
      .insert(accounts)
      .values({
        id: `${id}-cash`,
        userId: id,
        providerId: `${id}-bank`,
        name: 'Cash ISA',
        type: 'cash_isa',
        isIsa: true,
        isaType: 'cash',
        isFlexibleIsa: true,
        openedOn: '2022-03-08',
      });
  }
  await db
    .insert(accounts)
    .values({
      id: 'owner-stocks',
      userId: 'owner',
      providerId: 'owner-bank',
      name: 'Stocks ISA',
      type: 'stocks_shares_isa',
      isIsa: true,
      isaType: 'stocks_shares',
      openedOn: '2022-03-08',
    });
  await db
    .insert(accounts)
    .values({
      id: 'owner-savings',
      userId: 'owner',
      providerId: 'owner-bank',
      name: 'Taxable saver',
      type: 'easy_access',
      openedOn: '2022-03-08',
    });
});
beforeEach(async () => {
  for (const id of ['owner', 'other']) {
    await db.delete(contributions).where(eq(contributions.userId, id));
    await db.delete(userSettings).where(eq(userSettings.userId, id));
  }
});
afterAll(async () => {
  await client.close();
});
async function seedSubscription(userId = 'owner', isPlanned = false) {
  await db
    .insert(contributions)
    .values({
      id: crypto.randomUUID(),
      userId,
      accountId: `${userId}-cash`,
      kind: 'deposit',
      contributedOn: '2027-04-06',
      taxYear: '2027/28',
      amountPence: 500_000,
      isPlanned,
      isIsaSubscription: true,
      isaTreatment: 'subscription',
      affectsBalance: false,
    });
}
describe('tax-year ISA API and age preferences', () => {
  it('saves a LISA contribution and planned bonus atomically, posts the bonus, and preserves attribution in backups', async () => {
    await db.insert(accounts).values({ id: 'owner-lisa', userId: 'owner', providerId: 'owner-bank', name: 'Skipton LISA',
      type: 'lifetime_isa', isIsa: true, isaType: 'lifetime', openedOn: '2022-03-08' });
    const today = londonDate();
    const year = ukTaxYear(today);
    const deposit = { accountId: 'owner-lisa', amountPence: 10_000, kind: 'deposit', contributedOn: today,
      taxYear: year, isIsaSubscription: true, isaTreatment: 'subscription', affectsBalance: true, isPlanned: false };
    const bonus = { ...deposit, amountPence: 2500, kind: 'government_bonus', bonusForTaxYear: year,
      isaTreatment: 'none', isIsaSubscription: false, isPlanned: true };
    const save = (entries: unknown[]) => app.request('/api/contributions/bulk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entries }) });
    const input = [{ id: crypto.randomUUID(), entry: deposit }, { id: crypto.randomUUID(), entry: bonus }];
    expect((await save(input)).status).toBe(201);
    expect((await save(input)).status).toBe(201); // Safe retry creates neither side twice.
    const pending = await (await app.request('/api/isa/allowance')).json();
    expect(pending).toMatchObject({ lifetimeBonusPendingPence: 2500, lifetime: { usedPence: 10_000 } });
    const paid = await app.request(`/api/contributions/${input[1]!.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isPlanned: false, contributedOn: today }) });
    expect(paid.status).toBe(200);
    const allowance = await (await app.request('/api/isa/allowance')).json();
    expect(allowance).toMatchObject({ lifetimeBonusPendingPence: 0, overall: { usedPence: 10_000 } });
    const backup = backupSchema.parse(await (await app.request('/api/backup')).json());
    expect(backup.contributions.find((e) => e.id === input[1]!.id)).toMatchObject({ kind: 'government_bonus', bonusForTaxYear: year, affectsBalance: true });
    expect((await save([{ id: crypto.randomUUID(), entry: { ...bonus, accountId: 'owner-cash' } }])).status).toBe(400);
    expect((await save([{ id: crypto.randomUUID(), entry: { ...bonus, accountId: 'other-cash' } }])).status).toBe(404);
    const invalid = await save([{ id: crypto.randomUUID(), entry: deposit }, { id: crypto.randomUUID(), entry: { ...bonus, accountId: 'owner-cash' } }]);
    expect(invalid.status).toBe(400);
    const activity = await (await app.request('/api/activity')).json();
    expect(activity.entries).toHaveLength(2);
    const restored = await app.request('/api/backup/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true, backup }) });
    expect(restored.status).toBe(200);
    const restoredActivity = await (await app.request('/api/activity')).json();
    expect(restoredActivity.entries.find((e: { id: string }) => e.id === input[1]!.id)).toMatchObject({ bonusForTaxYear: year, kind: 'government_bonus' });
    expect((await patchSettings({ lisaBonus: false, lisaAllowance: false })).status).toBe(200);
    expect(await (await app.request('/api/settings')).json()).toMatchObject({ settings: { lisaBonus: false, lisaAllowance: false } });
  });
  it('returns the cash bucket for selected 2027/28 posted subscriptions and excludes plans and other owners', async () => {
    await seedSubscription();
    await seedSubscription('owner', true);
    await seedSubscription('other');
    const currentYear = ukTaxYear(londonDate());
    await db.insert(contributions).values({
      id: crypto.randomUUID(), userId: 'owner', accountId: 'owner-cash', kind: 'deposit',
      contributedOn: taxYearEndDate(currentYear), taxYear: currentYear, amountPence: 500_000,
      isIsaSubscription: true, isaTreatment: 'subscription', affectsBalance: false,
    });
    const result = await (
      await app.request('/api/isa/allowance?tax_year=2027/28')
    ).json();
    expect(result).toMatchObject({
      taxYear: '2027/28',
      assumed: false,
      cashLimitAssumesUnder65: true,
      cash: {
        usedPence: 500_000,
        limitPence: 1_200_000,
        remainingPence: 700_000,
      },
      overall: { usedPence: 500_000, remainingPence: 1_500_000 },
    });
    expect(
      await (await app.request('/api/isa/allowance?tax_year=2026/27')).json()
    ).toMatchObject({ cash: null });
    expect(await (await app.request(`/api/isa/allowance?tax_year=${currentYear}`)).json())
      .toMatchObject({ overall: { usedPence: 0 } });
  });
  it('saves, clears and scopes date of birth without replacing notification preferences', async () => {
    await db
      .insert(userSettings)
      .values({ userId: 'other', dateOfBirth: '1960-01-01' });
    expect(
      (await patchSettings({ maturity: false, psaAllowance: false })).status
    ).toBe(200);
    expect(
      await (await patchSettings({ dateOfBirth: '1963-04-05' })).json()
    ).toMatchObject({
      dateOfBirth: '1963-04-05',
      settings: { maturity: false, psaAllowance: false },
    });
    expect(
      await (await app.request('/api/isa/allowance?tax_year=2027/28')).json()
    ).toMatchObject({ cash: null, cashLimitAssumesUnder65: false });
    expect(await (await app.request('/api/activity')).json()).toMatchObject({
      dateOfBirth: '1963-04-05',
    });
    await patchSettings({ dateOfBirth: null });
    expect(
      await (await app.request('/api/isa/allowance?tax_year=2027/28')).json()
    ).toMatchObject({ cash: { limitPence: 1_200_000 } });
    const other = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, 'other'));
    expect(other[0]?.dateOfBirth).toBe('1960-01-01');
  });
  it('rejects invalid or future birth dates and flags unconfirmed future limits', async () => {
    expect((await patchSettings({ dateOfBirth: '2000-02-30' })).status).toBe(
      400
    );
    expect(
      (
        await patchSettings({
          dateOfBirth: `${Number(londonDate().slice(0, 4)) + 1}-01-01`,
        })
      ).status
    ).toBe(400);
    expect(
      await (await app.request('/api/isa/allowance?tax_year=2030/31')).json()
    ).toMatchObject({ assumed: true, cash: { limitPence: 1_200_000 } });
  });
  it('rejects prohibited formal transfers and permits a saver turning 65 during that tax year', async () => {
    const input = {
      id: crypto.randomUUID(),
      fromAccountId: 'owner-stocks',
      toAccountId: 'owner-cash',
      amountPence: 10000,
      sentOn: '2027-04-06',
      receivedOn: '2027-04-06',
      isIsaTransfer: true,
      isPlanned: true,
    };
    const send = () =>
      app.request('/api/transfers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
    const rejected = await send();
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({
      error: expect.stringContaining('not permitted'),
    });
    await patchSettings({ dateOfBirth: '1963-04-05' });
    expect((await send()).status).toBe(201);
    expect(
      await (await app.request('/api/isa/allowance?tax_year=2027/28')).json()
    ).toMatchObject({ overall: { usedPence: 0 } });
  });
  it('merges tax settings per year and scopes taxable interest to the signed-in owner', async () => {
    const date = londonDate(),
      taxYear = ukTaxYear(date);
    await patchSettings({
      taxBandByYear: { '2025/26': 'basic' },
      otherIncomePenceByYear: { '2025/26': 2_000_000 },
    });
    await patchSettings({
      taxBandByYear: { [taxYear]: 'higher' },
      otherIncomePenceByYear: { [taxYear]: 6_000_000 },
    });
    await db
      .insert(contributions)
      .values({
        id: crypto.randomUUID(),
        userId: 'owner',
        accountId: 'owner-savings',
        kind: 'interest',
        contributedOn: date,
        taxYear,
        amountPence: 60_000,
        affectsBalance: false,
      });
    await db
      .insert(contributions)
      .values({
        id: crypto.randomUUID(),
        userId: 'owner',
        accountId: 'owner-cash',
        kind: 'interest',
        contributedOn: date,
        taxYear,
        amountPence: 900_000,
        affectsBalance: false,
      });
    expect(await (await app.request('/api/psa')).json()).toMatchObject({
      taxBand: 'higher',
      usedPence: 60_000,
      allowancePence: 50_000,
      projectedExcessPence: 10_000,
      estimatedTaxPence: 4000,
    });
    expect(await (await app.request('/api/settings')).json()).toMatchObject({
      taxBandByYear: { '2025/26': 'basic', [taxYear]: 'higher' },
    });
    expect(
      (await patchSettings({ otherIncomePenceByYear: { [taxYear]: -1 } }))
        .status
    ).toBe(400);
  });
  it('exports version 4 payment timing and tax settings, restores them, and preserves operational email preferences', async () => {
    await patchSettings({
      dateOfBirth: '1990-01-01',
      taxBandByYear: { '2026/27': 'higher' },
      psaAllowance: false,
    });
    await db
      .update(accounts)
      .set({ interestPayment: 'annually' })
      .where(eq(accounts.id, 'owner-savings'));
    const backup = backupSchema.parse(
      await (await app.request('/api/backup')).json()
    );
    expect(backup.version).toBe(4);
    expect(
      backup.accounts.find((row) => row.id === 'owner-savings')?.interestPayment
    ).toBe('annually');
    expect(backup.userSettings?.taxBandByYear['2026/27']).toBe('higher');
    expect(backup).not.toHaveProperty('notificationLog');
    await patchSettings({
      taxBandByYear: { '2026/27': 'basic' },
      psaAllowance: true,
    });
    const restore = await app.request('/api/backup/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true, backup }),
    });
    expect(restore.status).toBe(200);
    expect(await (await app.request('/api/settings')).json()).toMatchObject({
      taxBandByYear: { '2026/27': 'higher' },
      settings: { psaAllowance: true },
    });
    expect((await app.request('/api/export/csv')).status).toBe(200);
  });
});
