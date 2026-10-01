import { PGlite } from '@electric-sql/pglite';
import { accounts, balanceSnapshots, contributions, providers, schema, user } from '@finance/db';
import { activityEntrySchema, londonDate, ukTaxYear } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { registerActivityRoutes } from './activity-routes';
import { registerSavingsRoutes } from './routes';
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
  c.json({ error: error.message }, error instanceof HttpError ? error.status : 500)
);
registerSavingsRoutes(app);
registerActivityRoutes(app);
const today = londonDate();
const body = (input: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(input),
});
function payment(patch: Record<string, unknown> = {}) {
  return activityEntrySchema.parse({
    accountId: 'saver',
    contributedOn: today,
    taxYear: ukTaxYear(today),
    kind: 'deposit',
    amountPence: 25000,
    isIsaSubscription: false,
    affectsBalance: true,
    note: null,
    ...patch,
  });
}
beforeAll(async () => {
  await client.exec(migrationSql());
  for (const id of ['owner', 'other'])
    await db.insert(user).values({
      id,
      name: id,
      email: `${id}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  await db
    .insert(providers)
    .values({ id: 'bank', userId: 'owner', name: 'Bank', colour: '#123456' });
  await db
    .insert(providers)
    .values({ id: 'other-bank', userId: 'other', name: 'Other bank', colour: '#123456' });
  for (const id of ['saver', 'destination', 'isa'])
    await db.insert(accounts).values({
      id,
      userId: 'owner',
      providerId: 'bank',
      name: id,
      type: id === 'isa' ? 'cash_isa' : 'regular_saver',
      isIsa: id === 'isa',
      isaType: id === 'isa' ? 'cash' : null,
      isFlexibleIsa: id === 'isa',
      openedOn: '2020-01-01',
      depositDay: 1,
    });
  await db.insert(accounts).values({
    id: 'other-account',
    userId: 'other',
    providerId: 'other-bank',
    name: 'Other',
    type: 'easy_access',
    openedOn: '2020-01-01',
  });
});
beforeEach(async () => {
  await db.delete(contributions);
  await db.delete(balanceSnapshots);
});
afterAll(async () => {
  await client.close();
});
describe('activity persistence and analytics', () => {
  it('saves a batch atomically and makes retries idempotent', async () => {
    const id = crypto.randomUUID();
    const input = { entries: [{ id, entry: payment() }] };
    expect((await app.request('/api/contributions/bulk', body(input))).status).toBe(201);
    expect((await app.request('/api/contributions/bulk', body(input))).status).toBe(201);
    expect(await db.select().from(contributions)).toHaveLength(1);
    const invalid = {
      entries: [
        { id: crypto.randomUUID(), entry: payment() },
        { id: crypto.randomUUID(), entry: payment({ accountId: 'other-account' }) },
      ],
    };
    expect((await app.request('/api/contributions/bulk', body(invalid))).status).toBe(404);
    expect(await db.select().from(contributions)).toHaveLength(1);
  });
  it('rejects reusing an identifier with different money', async () => {
    const id = crypto.randomUUID();
    await app.request('/api/contributions/bulk', body({ entries: [{ id, entry: payment() }] }));
    expect(
      (
        await app.request(
          '/api/contributions/bulk',
          body({ entries: [{ id, entry: payment({ amountPence: 100 }) }] })
        )
      ).status
    ).toBe(409);
  });
  it('scopes history, edits, deletes and transfer destinations to the signed-in user', async () => {
    await db
      .insert(contributions)
      .values({ id: 'other-entry', userId: 'other', ...payment({ accountId: 'other-account' }) });
    const activity = (await (await app.request('/api/activity')).json()) as {
      accounts: { id: string }[];
      entries: unknown[];
    };
    expect(activity.accounts.some((row) => row.id === 'other-account')).toBe(false);
    expect(activity.entries).toHaveLength(0);
    expect(
      (await app.request('/api/contributions/other-entry', { ...body(payment()), method: 'PATCH' }))
        .status
    ).toBe(404);
    expect((await app.request('/api/contributions/other-entry', { method: 'DELETE' })).status).toBe(
      404
    );
    expect(
      (
        await app.request(
          '/api/transfers',
          body({
            id: crypto.randomUUID(),
            fromAccountId: 'saver',
            toAccountId: 'other-account',
            amountPence: 100,
            sentOn: today,
            receivedOn: today,
          })
        )
      ).status
    ).toBe(404);
  });
  it('saves and edits both transfer sides together and prevents single-sided deletion', async () => {
    const id = crypto.randomUUID();
    const input = {
      id,
      fromAccountId: 'saver',
      toAccountId: 'destination',
      amountPence: 10000,
      sentOn: today,
      receivedOn: today,
    };
    expect((await app.request('/api/transfers', body(input))).status).toBe(201);
    expect((await app.request('/api/transfers', body(input))).status).toBe(201);
    expect(await db.select().from(contributions)).toHaveLength(2);
    expect(
      (await app.request('/api/accounts/destination?confirm=true', { method: 'DELETE' })).status
    ).toBe(409);
    expect(
      (await app.request('/api/providers/bank?confirm=true', { method: 'DELETE' })).status
    ).toBe(409);
    expect(await db.select().from(contributions)).toHaveLength(2);
    expect((await app.request(`/api/contributions/${id}:0`, { method: 'DELETE' })).status).toBe(
      400
    );
    expect(
      (
        await app.request(`/api/transfers/${id}`, {
          ...body({ ...input, amountPence: 15000 }),
          method: 'PATCH',
        })
      ).status
    ).toBe(200);
    expect(
      (await db.select().from(contributions)).map((row) => row.amountPence).sort((a, b) => a - b)
    ).toEqual([-15000, 15000]);
    expect((await app.request(`/api/transfers/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await db.select().from(contributions)).toHaveLength(0);
  });
  it('updates balances, chart history and the monthly deposited state from posted movements', async () => {
    await app.request(
      '/api/checkpoints',
      body({ accountId: 'saver', recordedOn: '2026-01-01', balancePence: 100000 })
    );
    await app.request(
      '/api/contributions/bulk',
      body({ entries: [{ id: crypto.randomUUID(), entry: payment() }] })
    );
    const overview = (await (await app.request('/api/accounts/overview')).json()) as {
      accounts: {
        account: { id: string };
        latestBalancePence: number;
        regularSaverDeposit: string;
      }[];
    };
    expect(overview.accounts.find((row) => row.account.id === 'saver')).toMatchObject({
      latestBalancePence: 125000,
      regularSaverDeposit: 'deposited',
    });
    const history = (await (
      await app.request(`/api/balances/history?from=${today}&to=${today}&account_id=saver`)
    ).json()) as { account: { balancePence: number }[] };
    expect(history.account[0]?.balancePence).toBe(125000);
  });
  it('keeps plans and interest out of funding status and plans out of balances', async () => {
    await app.request(
      '/api/checkpoints',
      body({ accountId: 'saver', recordedOn: '2026-01-01', balancePence: 100000 })
    );
    for (const entry of [
      payment({ isPlanned: true }),
      payment({ kind: 'interest', amountPence: 100 }),
    ])
      await app.request(
        '/api/contributions/bulk',
        body({ entries: [{ id: crypto.randomUUID(), entry }] })
      );
    const overview = (await (await app.request('/api/accounts/overview')).json()) as {
      accounts: {
        account: { id: string };
        latestBalancePence: number;
        regularSaverDeposit: string;
      }[];
    };
    expect(overview.accounts.find((row) => row.account.id === 'saver')).toMatchObject({
      latestBalancePence: 100100,
    });
    expect(
      overview.accounts.find((row) => row.account.id === 'saver')?.regularSaverDeposit
    ).not.toBe('deposited');
  });
  it('validates ISA treatments and derives a corrected tax year from the payment date', async () => {
    const id = crypto.randomUUID();
    const entry = payment({
      accountId: 'isa',
      isaTreatment: 'subscription',
      contributedOn: '2026-04-05',
      taxYear: '2025/26',
    });
    await app.request('/api/contributions/bulk', body({ entries: [{ id, entry }] }));
    const result = await app.request(`/api/contributions/${id}`, {
      ...body({ contributedOn: '2026-04-06' }),
      method: 'PATCH',
    });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ taxYear: '2026/27' });
    expect(
      (
        await app.request(
          '/api/contributions/bulk',
          body({
            entries: [
              { id: crypto.randomUUID(), entry: payment({ isaTreatment: 'subscription' }) },
            ],
          })
        )
      ).status
    ).toBe(400);
    const allowance = (await (await app.request('/api/isa/allowance?tax_year=2026/27')).json()) as {
      overall: { usedPence: number };
    };
    expect(allowance.overall.usedPence).toBe(25000);
  });
  it('requires a recorded flexible withdrawal before a replacement, and retries a replacement safely', async () => {
    const entry = payment({
      accountId: 'isa',
      isaTreatment: 'flexible_replacement',
      amountPence: 1000,
    });
    const id = crypto.randomUUID();
    expect(
      (await app.request('/api/contributions/bulk', body({ entries: [{ id, entry }] }))).status
    ).toBe(400);
    await app.request(
      '/api/contributions/bulk',
      body({
        entries: [
          {
            id: crypto.randomUUID(),
            entry: payment({
              accountId: 'isa',
              kind: 'withdrawal',
              amountPence: -1000,
              isaTreatment: 'flexible_withdrawal',
            }),
          },
        ],
      })
    );
    const payload = body({ entries: [{ id, entry }] });
    expect((await app.request('/api/contributions/bulk', payload)).status).toBe(201);
    expect((await app.request('/api/contributions/bulk', payload)).status).toBe(201);
  });
  it('replaces same-day statement balances and supports deleting a wrong checkpoint', async () => {
    const input = { accountId: 'saver', recordedOn: today, balancePence: 100000 };
    await app.request('/api/checkpoints', body(input));
    const response = await app.request(
      '/api/checkpoints',
      body({ ...input, balancePence: 150000 })
    );
    const saved = (await response.json()) as { id: string };
    expect(await db.select().from(balanceSnapshots)).toHaveLength(1);
    expect((await app.request(`/api/checkpoints/${saved.id}`, { method: 'DELETE' })).status).toBe(
      204
    );
    expect(await db.select().from(balanceSnapshots)).toHaveLength(0);
  });
  it('rejects future balances, archived activity and invalid bulk balances before writing', async () => {
    expect(
      (
        await app.request(
          '/api/checkpoints',
          body({ accountId: 'saver', recordedOn: '2099-01-01', balancePence: 100 })
        )
      ).status
    ).toBe(400);
    expect(
      (
        await app.request(
          '/api/balances/bulk',
          body([{ account_id: 'saver', recorded_on: today, balance_pence: 2_147_483_648 }])
        )
      ).status
    ).toBe(400);
    await db.update(accounts).set({ archivedAt: new Date() }).where(eq(accounts.id, 'destination'));
    try {
      expect(
        (
          await app.request(
            '/api/checkpoints',
            body({ accountId: 'destination', recordedOn: today, balancePence: 100 })
          )
        ).status
      ).toBe(400);
      expect(
        (
          await app.request(
            '/api/contributions/bulk',
            body({
              entries: [{ id: crypto.randomUUID(), entry: payment({ accountId: 'destination' }) }],
            })
          )
        ).status
      ).toBe(400);
    } finally {
      await db.update(accounts).set({ archivedAt: null }).where(eq(accounts.id, 'destination'));
    }
    expect(await db.select().from(balanceSnapshots)).toHaveLength(0);
  });
});
