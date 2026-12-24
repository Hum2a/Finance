import { PGlite } from '@electric-sql/pglite';
import {
  accounts,
  balanceSnapshots,
  contributions,
  creditBalanceSnapshots,
  creditCards,
  creditEntries,
  creditStatements,
  providers,
  schema,
  user,
} from '@finance/db';
import {
  addCalendarDays,
  backupSchema,
  creditCardCreateSchema,
  creditEntryInputSchema,
  creditTotals,
  creditRepaymentPlanningSchema,
  londonDate,
} from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { registerSavingsRoutes } from '../savings/routes';
import { registerDataRoutes } from '../data/routes';
import { assertBackupGraph, replaceUserData } from '../data/restore';
import { HttpError } from '../savings/http';
import { registerCreditRoutes } from './routes';
import { creditCardJson, creditEntryJson } from './rows';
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
registerCreditRoutes(app);
registerDataRoutes(app);
const today = londonDate();
const yesterday = addCalendarDays(today, -1);
const body = (input: unknown, method = 'POST') => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(input),
});
const cardInput = creditCardCreateSchema.parse({
  name: 'Everyday',
  issuer: 'American Express',
  creditLimitPence: 500000,
  openedOn: '2020-01-01',
  openingRecordedOn: yesterday,
  openingBalancePence: 100000,
  purchaseAprBps: 2490,
});
const movement = (patch: Record<string, unknown> = {}) =>
  creditEntryInputSchema.parse({
    cardId: 'card',
    kind: 'payment',
    amountPence: -25000,
    postedOn: today,
    fundingAccountId: 'cash',
    debitedOn: today,
    ...patch,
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
      .insert(providers)
      .values({ id: `bank-${id}`, userId: id, name: id, colour: '#123456' });
    await db.insert(accounts).values({
      id: id === 'owner' ? 'cash' : 'other-cash',
      userId: id,
      providerId: `bank-${id}`,
      name: 'Cash',
      type: 'current_account',
      openedOn: '2020-01-01',
    });
  }
});
beforeEach(async () => {
  await db.delete(creditEntries);
  await db.delete(creditBalanceSnapshots);
  await db.delete(creditStatements);
  await db.delete(creditCards);
  await db.delete(contributions);
  await db.delete(balanceSnapshots);
  await db.insert(balanceSnapshots).values({
    id: 'cash-opening',
    userId: 'owner',
    accountId: 'cash',
    recordedOn: yesterday,
    balancePence: 200000,
  });
  for (const [id, userId, amount] of [
    ['card', 'owner', 100000],
    ['destination', 'owner', 0],
    ['other-card', 'other', 0],
  ] as const)
    await db
      .insert(creditCards)
      .values({ id, userId, ...cardInput, name: id, openingBalancePence: amount });
});
afterAll(async () => {
  await client.close();
});
describe('credit-card routes', () => {
  it('saves versioned plans without changing debt, preserves them on card edits and restores them', async () => {
    const planning = creditRepaymentPlanningSchema.parse({
      regularMonthlyPence: 2500,
      payoffOn: '2028-01-01',
      payoffAmountPence: 85000,
      installments: [
        {
          id: crypto.randomUUID(),
          name: 'Flex',
          dates: [{ dueOn: '2026-11-01', amountPence: 10000 }],
        },
      ],
    });
    const save = () =>
      app.request('/api/credit/cards/card/planning', body({ version: 1, planning }, 'PUT'));
    expect((await save()).status).toBe(200);
    expect((await save()).status).toBe(409);
    expect(
      (
        await app.request(
          '/api/credit/cards/other-card/planning',
          body({ version: 1, planning }, 'PUT')
        )
      ).status
    ).toBe(404);
    expect(
      (
        await app.request(
          '/api/credit/cards/card',
          body({ ...cardInput, repaymentPlanning: null }, 'PATCH')
        )
      ).status
    ).toBe(200);
    const [saved] = await db.select().from(creditCards).where(eq(creditCards.id, 'card'));
    expect(saved).toMatchObject({
      openingBalancePence: 100000,
      repaymentPlanning: planning,
      repaymentVersion: 2,
    });
    expect(await db.select().from(creditEntries)).toHaveLength(0);
    expect(await db.select().from(contributions)).toHaveLength(0);
    const backup = backupSchema.parse(await (await app.request('/api/backup')).json());
    await replaceUserData(db as never, 'owner', backup);
    expect(
      (await db.select().from(creditCards).where(eq(creditCards.id, 'card')))[0]?.repaymentPlanning
    ).toEqual(planning);
    const legacy = backupSchema.parse({
      ...backup,
      creditCards: backup.creditCards!.map(
        ({ repaymentPlanning: _planning, repaymentVersion: _version, ...row }) => row
      ),
    });
    await replaceUserData(db as never, 'owner', legacy);
    expect(
      (await db.select().from(creditCards).where(eq(creditCards.id, 'card')))[0]
    ).toMatchObject({ repaymentPlanning: null, repaymentVersion: 1 });
  });
  it('rejects invalid dates and archived plans and rolls back when the audit fails', async () => {
    const planning = creditRepaymentPlanningSchema.parse({ regularMonthlyPence: 2500 });
    expect(
      (
        await app.request(
          '/api/credit/cards/card/planning',
          body(
            { version: 1, planning: { ...planning, payoffOn: '2019-01-01', payoffAmountPence: 1 } },
            'PUT'
          )
        )
      ).status
    ).toBe(400);
    await db.update(creditCards).set({ archivedAt: new Date() }).where(eq(creditCards.id, 'card'));
    expect(
      (await app.request('/api/credit/cards/card/planning', body({ version: 1, planning }, 'PUT')))
        .status
    ).toBe(409);
    await db.update(creditCards).set({ archivedAt: null }).where(eq(creditCards.id, 'card'));
    await client.exec(
      "CREATE FUNCTION reject_planning_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.entity = 'credit_planning' THEN RAISE EXCEPTION 'test audit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER reject_planning_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION reject_planning_audit();"
    );
    try {
      expect(
        (
          await app.request(
            '/api/credit/cards/card/planning',
            body({ version: 1, planning }, 'PUT')
          )
        ).status
      ).toBe(500);
      expect(
        (await db.select().from(creditCards).where(eq(creditCards.id, 'card')))[0]
      ).toMatchObject({ repaymentPlanning: null, repaymentVersion: 1 });
    } finally {
      await client.exec(
        'DROP TRIGGER reject_planning_audit ON audit_events; DROP FUNCTION reject_planning_audit();'
      );
    }
  });
  it('enforces existing forced row security on newly added planning fields', async () => {
    await client.exec("SET ROLE finance_app; SELECT set_config('app.user_id', 'owner', false);");
    try {
      expect(
        (
          await app.request(
            '/api/credit/cards/card/planning',
            body(
              {
                version: 1,
                planning: creditRepaymentPlanningSchema.parse({ spendingLimitPence: 10000 }),
              },
              'PUT'
            )
          )
        ).status
      ).toBe(200);
      expect(
        await db.select().from(creditCards).where(eq(creditCards.id, 'other-card'))
      ).toHaveLength(0);
      expect(
        (
          await app.request(
            '/api/credit/cards/other-card/planning',
            body({ version: 1, planning: null }, 'PUT')
          )
        ).status
      ).toBe(404);
    } finally {
      await client.exec('RESET ROLE;');
    }
  });
  it('saves linked repayments once, updates both sides and removes them together without changing new funding', async () => {
    const id = crypto.randomUUID();
    const payload = { entries: [{ id, entry: movement() }] };
    expect((await app.request('/api/credit/entries/bulk', body(payload))).status).toBe(201);
    expect((await app.request('/api/credit/entries/bulk', body(payload))).status).toBe(201);
    expect(await db.select().from(creditEntries)).toHaveLength(1);
    const [cash] = await db.select().from(contributions);
    expect(cash).toMatchObject({
      kind: 'card_payment',
      amountPence: -25000,
      affectsBalance: true,
      isIsaSubscription: false,
    });
    expect((await app.request(`/api/contributions/${cash!.id}`, { method: 'DELETE' })).status).toBe(
      400
    );
    expect(
      (
        await app.request(
          `/api/credit/entries/${id}`,
          body(movement({ amountPence: -30000 }), 'PATCH')
        )
      ).status
    ).toBe(200);
    expect((await db.select().from(contributions))[0]?.amountPence).toBe(-30000);
    const overview = (await (await app.request('/api/accounts/overview')).json()) as {
      accounts: { latestBalancePence: number }[];
    };
    expect(overview.accounts[0]?.latestBalancePence).toBe(170000);
    expect((await app.request(`/api/credit/entries/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await db.select().from(contributions)).toHaveLength(0);
  });
  it('isolates all card data and rolls back a bulk write with another owner’s card or cash account', async () => {
    const credit = (await (await app.request('/api/credit')).json()) as { cards: { id: string }[] };
    expect(credit.cards.map((row) => row.id)).not.toContain('other-card');
    expect(
      (await app.request('/api/credit/cards/other-card', body(cardInput, 'PATCH'))).status
    ).toBe(404);
    const invalid = {
      entries: [
        { id: crypto.randomUUID(), entry: movement() },
        { id: crypto.randomUUID(), entry: movement({ cardId: 'other-card' }) },
      ],
    };
    expect((await app.request('/api/credit/entries/bulk', body(invalid))).status).toBe(404);
    expect(await db.select().from(creditEntries)).toHaveLength(0);
    expect(await db.select().from(contributions)).toHaveLength(0);
    expect(
      (
        await app.request(
          '/api/credit/entries/bulk',
          body({
            entries: [
              { id: crypto.randomUUID(), entry: movement({ fundingAccountId: 'other-cash' }) },
            ],
          })
        )
      ).status
    ).toBe(404);
    expect(
      (
        await app.request(
          '/api/credit/entries/bulk',
          body({
            entries: [
              { id: crypto.randomUUID(), entry: movement({ postedOn: addCalendarDays(today, 1) }) },
            ],
          })
        )
      ).status
    ).toBe(400);
    const id = crypto.randomUUID();
    await app.request('/api/credit/entries/bulk', body({ entries: [{ id, entry: movement() }] }));
    expect(
      (
        await app.request(
          '/api/credit/entries/bulk',
          body({ entries: [{ id, entry: movement({ amountPence: -1 }) }] })
        )
      ).status
    ).toBe(409);
  });
  it('saves and corrects paired balance transfers with fees and prevents one-sided edits', async () => {
    const id = crypto.randomUUID();
    const transfer = {
      id,
      fromCardId: 'card',
      toCardId: 'destination',
      amountPence: 50000,
      feePence: 1500,
      sentOn: today,
      receivedOn: today,
    };
    expect((await app.request('/api/credit/transfers', body(transfer))).status).toBe(201);
    expect((await app.request('/api/credit/transfers', body(transfer))).status).toBe(201);
    expect(await db.select().from(creditEntries)).toHaveLength(3);
    expect((await app.request(`/api/credit/entries/${id}:out`, { method: 'DELETE' })).status).toBe(
      400
    );
    expect(
      (
        await app.request(
          `/api/credit/transfers/${id}`,
          body({ ...transfer, amountPence: 40000, feePence: 1000 }, 'PATCH')
        )
      ).status
    ).toBe(200);
    const totals = creditTotals(
      (await db.select().from(creditCards))
        .filter((row) => row.userId === 'owner')
        .map(creditCardJson),
      (await db.select().from(creditEntries)).map(creditEntryJson),
      [],
      today
    );
    expect(totals.debtPence).toBe(101000);
    expect((await app.request(`/api/credit/transfers/${id}`, { method: 'DELETE' })).status).toBe(
      204
    );
    expect(await db.select().from(creditEntries)).toHaveLength(0);
  });
  it('upserts balance snapshots in bulk, rejects other users and invalid dates, and backs them up', async () => {
    const bulk = (items: unknown) => app.request('/api/credit/balances/bulk', body(items));
    const first = await bulk([
      { card_id: 'card', recorded_on: today, balance_pence: 90000, source: 'emma', note: 'Emma' },
      { card_id: 'destination', recorded_on: today, balance_pence: 5000 },
    ]);
    expect(first.status).toBe(200);
    const saved = (await first.json()) as { id: string; source: string }[];
    expect(saved.map((row) => row.source)).toEqual(['emma', 'manual']);
    // Same card/day replaces the balance and keeps omitted source/note.
    const again = await bulk([{ card_id: 'card', recorded_on: today, balance_pence: 85000 }]);
    expect(again.status).toBe(200);
    const rows = await db.select().from(creditBalanceSnapshots);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.cardId === 'card')).toMatchObject({
      id: saved[0]!.id,
      balancePence: 85000,
      source: 'emma',
      note: 'Emma',
      userId: 'owner',
    });
    // Cross-user and invalid rows write nothing, even beside a valid row.
    expect(
      (await bulk([{ card_id: 'other-card', recorded_on: today, balance_pence: 1 }])).status
    ).toBe(404);
    expect(
      (
        await bulk([
          { card_id: 'card', recorded_on: yesterday, balance_pence: 1 },
          { card_id: 'other-card', recorded_on: today, balance_pence: 1 },
        ])
      ).status
    ).toBe(404);
    expect(
      (await bulk([{ card_id: 'card', recorded_on: addCalendarDays(today, 1), balance_pence: 1 }]))
        .status
    ).toBe(400);
    expect(
      (await bulk([{ card_id: 'card', recorded_on: '2019-12-31', balance_pence: 1 }])).status
    ).toBe(400);
    expect(await db.select().from(creditBalanceSnapshots)).toHaveLength(2);
    await app.request('/api/credit/cards/destination', { method: 'DELETE' });
    expect(
      (await bulk([{ card_id: 'destination', recorded_on: today, balance_pence: 1 }])).status
    ).toBe(400);
    const overview = (await (await app.request('/api/credit')).json()) as {
      balanceSnapshots: { cardId: string; balancePence: number }[];
    };
    expect(overview.balanceSnapshots).toHaveLength(2);
    expect(
      overview.balanceSnapshots.find((row) => row.cardId === 'card')?.balancePence
    ).toBe(85000);
    const backup = backupSchema.parse(await (await app.request('/api/backup')).json());
    expect(backup.creditBalanceSnapshots).toHaveLength(2);
    await replaceUserData(db as never, 'owner', backup);
    expect(await db.select().from(creditBalanceSnapshots)).toHaveLength(2);
    // An older backup without the section defaults to no snapshots.
    const { creditBalanceSnapshots: _snapshots, ...old } = backup;
    const parsedOld = backupSchema.parse(old);
    expect(parsedOld.creditBalanceSnapshots).toEqual([]);
    await replaceUserData(db as never, 'owner', parsedOld);
    expect(await db.select().from(creditBalanceSnapshots)).toHaveLength(0);
  });
  it('preserves statement-linked cash repayments in backups and rejects old or broken restore graphs', async () => {
    const statementId = crypto.randomUUID();
    const statement = {
      cardId: 'card',
      statementOn: yesterday,
      dueOn: addCalendarDays(today, 20),
      balancePence: 100000,
      minimumPence: 2500,
    };
    expect(
      (await app.request('/api/credit/statements', body({ id: statementId, statement }))).status
    ).toBe(200);
    expect(
      (
        await app.request(
          '/api/credit/statements',
          body({ id: crypto.randomUUID(), statement: { ...statement, minimumPence: 3000 } })
        )
      ).status
    ).toBe(200);
    expect(await db.select().from(creditStatements)).toHaveLength(1);
    await app.request(
      '/api/credit/entries/bulk',
      body({ entries: [{ id: crypto.randomUUID(), entry: movement({ statementId }) }] })
    );
    const backup = backupSchema.parse(await (await app.request('/api/backup')).json());
    expect(backup.creditEntries?.[0]?.contributionId).toBeTruthy();
    assertBackupGraph(backup);
    await replaceUserData(db as never, 'owner', backup);
    expect((await db.select().from(creditEntries))[0]?.statementId).toBe(statementId);
    expect((await db.select().from(contributions))[0]?.amountPence).toBe(-25000);
    expect(() => assertBackupGraph({ ...backup, contributions: [] })).toThrow('repayment');
    const {
      creditCards: _cards,
      creditEntries: _entries,
      creditStatements: _statements,
      ...old
    } = backup;
    await expect(
      replaceUserData(db as never, 'owner', { ...old, contributions: [] })
    ).rejects.toThrow('predates credit cards');
    expect(
      (await app.request(`/api/credit/statements/${statementId}`, { method: 'DELETE' })).status
    ).toBe(204);
    expect((await db.select().from(creditEntries))[0]?.statementId).toBeNull();
  });
});
