import { PGlite } from '@electric-sql/pglite';
import {
  accounts,
  auditEvents,
  billAllocations,
  bills,
  billAttention,
  creditCards,
  creditEntries,
  categories,
  providers,
  schema,
  setRlsContext,
  transactions,
  user,
} from '@finance/db';
import {
  addCalendarDays,
  addCalendarMonths,
  billChangeDate,
  billFromTemplate,
  billPlanProgress,
  cancelledBillCharges,
  backupSchema,
  billConfigSchema,
  billOccurrences,
  billsWorkspaceSchema,
  creditCardCreateSchema,
  creditEntryInputSchema,
  changeSelectedBillInstalments,
  londonDate,
} from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { HttpError } from '../savings/http';
import { registerSpendingRoutes } from '../spending/routes';
import { registerDataRoutes } from '../data/routes';
import { registerBillRoutes } from './routes';
import { registerCreditRoutes } from '../credit/routes';
const pg = new PGlite(),
  db = drizzle(pg, { schema }),
  app = new Hono<ApiEnv>(),
  today = londonDate();
app.use('*', async (c, next) => {
  c.set('db', db as never);
  c.set('user', { id: 'owner', name: 'Owner', email: 'owner@example.com' });
  await next();
});
app.onError((e, c) =>
  c.json({ error: e.message }, e instanceof HttpError ? e.status : 500)
);
registerBillRoutes(app);
registerDataRoutes(app);
registerSpendingRoutes(app);
registerCreditRoutes(app);
const send = (path: string, body?: unknown, method = 'POST') =>
  app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const workspace = async () =>
  billsWorkspaceSchema.parse(await (await app.request('/api/bills')).json());
async function add(patch: Record<string, unknown> = {}) {
  const response = await send('/api/bills', {
    name: 'Broadband',
    type: 'bill',
    config: {
      anchorOn: today,
      amountPence: 1000,
      source: { kind: 'account', id: 'owner-cash' },
      ...patch,
    },
  });
  expect(response.status).toBe(201);
  const { id } = await response.json();
  const d = await workspace();
  return {
    bill: d.bills.find((b) => b.id === id)!,
    row: billOccurrences(d, today, today, today).find((r) => r.billId === id)!,
  };
}
const pay = (id: string, patch: Record<string, unknown> = {}) =>
  send(`/api/bills/occurrences/${encodeURIComponent(id)}/pay`, {
    requestId: crypto.randomUUID(),
    kind: 'payment',
    amountPence: 1000,
    paidOn: today,
    source: { kind: 'account', id: 'owner-cash' },
    evidenceId: null,
    fullSettlement: true,
    ...patch,
  });
beforeAll(async () => {
  await pg.exec(migrationSql());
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
      .values({ id: `${id}-bank`, userId: id, name: 'Bank', colour: '#333' });
    await db.insert(accounts).values({
      id: `${id}-cash`,
      userId: id,
      providerId: `${id}-bank`,
      name: 'Current',
      type: 'current_account',
      openedOn: '2020-01-01',
    });
  }
  const card = creditCardCreateSchema.parse({
    name: 'Card',
    issuer: 'American Express',
    creditLimitPence: 500000,
    openedOn: '2020-01-01',
    openingRecordedOn: today,
    openingBalancePence: 0,
    purchaseAprBps: 2000,
  });
  await db
    .insert(creditCards)
    .values({ ...card, id: 'owner-card', userId: 'owner' });
});
beforeEach(async () => {
  await pg.exec(
    'RESET ROLE; ALTER TABLE audit_events DROP CONSTRAINT IF EXISTS reject_bill_test;'
  );
  await db.delete(bills);
  await db.delete(billAttention);
  await db.delete(transactions);
  await db.delete(creditEntries);
  await db.delete(auditEvents);
  await pg.exec('SET ROLE finance_app');
  await setRlsContext(db, { userId: 'owner' });
});
afterAll(async () => {
  await pg.close();
});
describe('bills ownership, payment evidence and backups', () => {
  it('saves repeated selected installment changes as revisions while retaining paid history', async () => {
    const dates = [
      today,
      ...[1, 2, 3, 4].map((months) => addCalendarMonths(today, months)),
    ];
    const { bill, row } = await add({
      frequency: 'dates',
      dates: dates.map((dueOn) => ({ dueOn, amountPence: 1000 })),
    });
    expect((await pay(row.id)).status).toBe(201);
    const before = await workspace(),
      config = before.revisions.find(
        (revision) => revision.billId === bill.id
      )!.config;
    const first = changeSelectedBillInstalments(
      config.dates,
      [dates[1]!, dates[3]!],
      { method: 'decrease_percent', value: 1000 },
      addCalendarDays(today, 1)
    );
    const save = (version: number, offset: number, entries: typeof first) =>
      send(
        `/api/bills/${bill.id}`,
        {
          name: bill.name,
          type: bill.type,
          version,
          effectiveFrom: addCalendarDays(today, offset),
          config: { ...config, dates: entries },
        },
        'PATCH'
      );
    expect((await save(1, 1, first)).status).toBe(200);
    const afterFirst = await workspace(),
      savedDates = afterFirst.revisions
        .filter((revision) => revision.billId === bill.id)
        .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
        .at(-1)!.config.dates;
    const second = changeSelectedBillInstalments(
      savedDates,
      [dates[2]!, dates[3]!],
      { method: 'increase_amount', value: 50 },
      addCalendarDays(today, 2)
    );
    expect((await save(2, 2, second)).status).toBe(200);
    const after = await workspace();
    expect(
      billOccurrences(after, today, addCalendarMonths(today, 4), today)
        .filter((occurrence) => occurrence.billId === bill.id)
        .map((occurrence) => occurrence.amountPence)
    ).toEqual([1000, 900, 1050, 950, 1000]);
    expect(after.allocations).toEqual(before.allocations);
    expect(after.overrides).toEqual(before.overrides);
    expect(
      after.revisions.filter((revision) => revision.billId === bill.id)
    ).toHaveLength(3);
  });
  it('records cancellation follow-ups and reviews immediately without losing receipts or price terms', async () => {
    const { bill, row } = await add({
      priceStages: [
        { startsOn: addCalendarMonths(today, 1), amountPence: 2000 },
      ],
    });
    expect(
      (await pay(row.id, { amountPence: 400, fullSettlement: false })).status
    ).toBe(201);
    const before = await workspace(),
      config = before.revisions[0]!.config;
    const care = {
      ...config.care,
      requestedOn: today,
      followUpOn: addCalendarDays(today, 7),
      reference: 'ref-1',
      reviewEveryMonths: 3,
      reviewOn: addCalendarMonths(today, 3),
      exitFeePence: 0,
    };
    expect(
      (
        await send(
          `/api/bills/${bill.id}/manage`,
          { version: 1, care, cancellation: 'requested', cancellationOn: null },
          'PUT'
        )
      ).status
    ).toBe(200);
    expect((await workspace()).revisions[0]!.config).toMatchObject({
      ...config,
      care,
      cancellation: 'requested',
    });
    expect(
      (
        await send(
          `/api/bills/${bill.id}/manage`,
          {
            version: 2,
            care: { ...care, confirmedOn: today, followUpOn: null },
            cancellation: 'confirmed',
            cancellationOn: today,
          },
          'PUT'
        )
      ).status
    ).toBe(200);
    const after = await workspace();
    expect(after.allocations).toEqual(before.allocations);
    expect(after.overrides).toEqual(before.overrides);
    expect(
      billOccurrences(after, today, addCalendarMonths(today, 3), today)
    ).toHaveLength(1);
    expect(cancelledBillCharges(after)).toHaveLength(1);
    expect(
      (
        await send(
          `/api/bills/${bill.id}/manage`,
          { version: 2, care, cancellation: 'none', cancellationOn: null },
          'PUT'
        )
      ).status
    ).toBe(409);
  });
  it('checks lifecycle ownership, chronology and future confirmations and rolls back failed audits', async () => {
    const { bill } = await add(),
      config = (await workspace()).revisions[0]!.config;
    const body = {
      version: 1,
      care: config.care,
      cancellation: 'none',
      cancellationOn: null,
    };
    expect(
      (
        await send(
          `/api/bills/${bill.id}/manage`,
          {
            ...body,
            care: { ...body.care, confirmedOn: addCalendarDays(today, 1) },
          },
          'PUT'
        )
      ).status
    ).toBe(400);
    expect(
      (
        await send(
          `/api/bills/${bill.id}/manage`,
          {
            ...body,
            care: {
              ...body.care,
              requestedOn: today,
              followUpOn: addCalendarDays(today, -1),
            },
          },
          'PUT'
        )
      ).status
    ).toBe(400);
    await setRlsContext(db, { userId: 'other' });
    expect(
      (await send(`/api/bills/${bill.id}/manage`, body, 'PUT')).status
    ).toBe(404);
    expect(
      (
        await send(`/api/bills/${bill.id}/quick`, {
          version: 1,
          effectiveFrom: today,
          action: 'pause',
          pauseMonths: 1,
        })
      ).status
    ).toBe(404);
    expect(
      (
        await send(`/api/bills/${bill.id}/template`, {
          version: 1,
          name: 'Other',
        })
      ).status
    ).toBe(404);
    await setRlsContext(db, { userId: 'owner' });
    const before = await workspace();
    await pg.exec(
      "RESET ROLE; ALTER TABLE audit_events ADD CONSTRAINT reject_bill_test CHECK (entity <> 'bill_management'); SET ROLE finance_app;"
    );
    expect(
      (
        await send(
          `/api/bills/${bill.id}/manage`,
          {
            ...body,
            care: {
              ...body.care,
              reviewEveryMonths: 3,
              reviewOn: addCalendarMonths(today, 3),
            },
          },
          'PUT'
        )
      ).status
    ).toBe(500);
    expect(await workspace()).toEqual(before);
  });
  it('skips an eligible upcoming collection without creating a receipt and protects partial payments', async () => {
    const { bill, row } = await add();
    expect(
      (
        await send(`/api/bills/${bill.id}/quick`, {
          version: 1,
          effectiveFrom: today,
          action: 'skip',
          occurrenceId: row.id,
        })
      ).status
    ).toBe(200);
    const skipped = await workspace();
    expect(skipped.evidence).toEqual([]);
    expect(skipped.allocations).toEqual([]);
    expect(billOccurrences(skipped, today, today, today)[0]!.status).toBe(
      'skipped'
    );
    expect(
      (
        await send(`/api/bills/${bill.id}/quick`, {
          version: 1,
          effectiveFrom: today,
          action: 'skip',
          occurrenceId: row.id,
        })
      ).status
    ).toBe(409);
    const other = await add();
    await pay(other.row.id, { amountPence: 100, fullSettlement: false });
    expect(
      (
        await send(`/api/bills/${other.bill.id}/quick`, {
          version: 1,
          effectiveFrom: today,
          action: 'skip',
          occurrenceId: other.row.id,
        })
      ).status
    ).toBe(409);
    expect(
      (
        await send(`/api/bills/${bill.id}/quick`, {
          version: 2,
          effectiveFrom: today,
          action: 'skip',
          occurrenceId: other.row.id,
        })
      ).status
    ).toBe(400);
    expect((await workspace()).allocations).toHaveLength(1);
  });
  it('makes quick finite plans and pauses using revisions while protecting saved future occurrences', async () => {
    const { bill, row } = await add();
    await pay(row.id);
    const start = billChangeDate(await workspace(), bill.id, today);
    expect(
      (
        await send(`/api/bills/${bill.id}/quick`, {
          version: 1,
          effectiveFrom: start,
          action: 'end_after',
          count: 3,
        })
      ).status
    ).toBe(200);
    const finite = await workspace();
    expect(billPlanProgress(finite, bill.id, today)).toMatchObject({
      total: 4,
      paid: 1,
      remainingPence: 3000,
      finalOn: addCalendarMonths(today, 3),
    });
    const future = billOccurrences(
      finite,
      addCalendarMonths(today, 1),
      addCalendarMonths(today, 1),
      today
    ).find((r) => r.billId === bill.id)!;
    expect(
      (
        await send(
          `/api/bills/occurrences/${encodeURIComponent(future.id)}`,
          {
            dueOn: future.dueOn,
            amountPence: 1000,
            disposition: 'normal',
            note: null,
          },
          'PUT'
        )
      ).status
    ).toBe(200);
    expect(
      (
        await send(`/api/bills/${bill.id}/quick`, {
          version: 2,
          effectiveFrom: addCalendarDays(start, 1),
          action: 'pause',
          pauseMonths: 1,
        })
      ).status
    ).toBe(409);
    const resume = billChangeDate(await workspace(), bill.id, today);
    expect(
      (
        await send(`/api/bills/${bill.id}/quick`, {
          version: 2,
          effectiveFrom: resume,
          action: 'pause',
          pauseMonths: 1,
        })
      ).status
    ).toBe(200);
    const after = await workspace();
    expect(after.allocations).toEqual(finite.allocations);
    expect(after.revisions).toHaveLength(3);
  });
  it('changes collection days atomically, keeps cadence, rejects stale/foreign IDs and preserves ordinal materialization', async () => {
    const a = await add(),
      b = await add({ interval: 3 });
    const items = [a.bill, b.bill]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((b) => ({ id: b.id, version: b.version }));
    const effectiveFrom = addCalendarMonths(`${today.slice(0, 7)}-01`, 1),
      body = { items, effectiveFrom, day: 31, arranged: true };
    expect(
      (
        await send('/api/bills/collection-days', {
          ...body,
          items: [items[0], { ...items[1], version: 9 }],
        })
      ).status
    ).toBe(409);
    expect((await workspace()).revisions).toHaveLength(2);
    expect(
      (
        await send('/api/bills/collection-days', {
          ...body,
          effectiveFrom: addCalendarDays(effectiveFrom, 1),
        })
      ).status
    ).toBe(400);
    expect(
      (await send('/api/bills/collection-days', { ...body, arranged: false }))
        .status
    ).toBe(400);
    await setRlsContext(db, { userId: 'other' });
    expect((await send('/api/bills/collection-days', body)).status).toBe(404);
    await setRlsContext(db, { userId: 'owner' });
    expect((await send('/api/bills/collection-days', body)).status).toBe(200);
    const after = await workspace();
    expect(
      after.revisions
        .filter((r) => r.effectiveFrom === effectiveFrom)
        .map((r) => r.config.collectionDay)
    ).toEqual([31, 31]);
    const next = billOccurrences(
      after,
      effectiveFrom,
      addCalendarMonths(effectiveFrom, 6),
      today
    ).find((r) => r.billId === a.bill.id)!;
    expect(
      (
        await send(
          `/api/bills/occurrences/${encodeURIComponent(next.id)}`,
          {
            dueOn: next.dueOn,
            amountPence: next.amountPence,
            disposition: 'normal',
            note: null,
          },
          'PUT'
        )
      ).status
    ).toBe(200);
    expect((await workspace()).overrides[0]!.originalOn).toBe(next.dueOn);
    expect(
      after.revisions.find(
        (r) => r.billId === b.bill.id && r.effectiveFrom === effectiveFrom
      )!.config.anchorOn
    ).toBe(today);
  });
  it('saves and edits reusable templates, creates a fresh commitment and round-trips the new fields', async () => {
    const { bill, row } = await add({
      endOn: addCalendarMonths(today, 3),
      priceStages: [
        { startsOn: addCalendarMonths(today, 1), amountPence: 1500 },
      ],
      care: { reviewEveryMonths: 3, reviewOn: addCalendarMonths(today, 3) },
    });
    await pay(row.id);
    const response = await send(`/api/bills/${bill.id}/template`, {
      version: 1,
      name: 'Reusable setup',
    });
    expect(response.status).toBe(201);
    const { id } = await response.json(),
      data = await workspace(),
      template = data.revisions.find((r) => r.billId === id)!.config;
    expect(template).toMatchObject({
      template: true,
      source: null,
      care: { reviewEveryMonths: 0, requestedOn: null },
    });
    expect(
      billOccurrences(data, today, addCalendarMonths(today, 6), today).some(
        (r) => r.billId === id
      )
    ).toBe(false);
    expect(
      (
        await send(
          `/api/bills/${id}/template`,
          {
            name: 'Edited setup',
            type: 'subscription',
            version: 1,
            config: { ...template, amountPence: 700 },
          },
          'PUT'
        )
      ).status
    ).toBe(200);
    expect(
      (
        await send(
          `/api/bills/${id}`,
          {
            name: 'Bad',
            type: 'bill',
            config: { ...template, template: false },
            version: 2,
            effectiveFrom: addCalendarDays(today, 1),
          },
          'PATCH'
        )
      ).status
    ).toBe(400);
    expect(
      (
        await send('/api/bills/bulk', {
          items: [{ id, version: 2 }],
          effectiveFrom: addCalendarDays(today, 1),
          patch: { essential: true },
        })
      ).status
    ).toBe(400);
    expect(
      (
        await send(`/api/bills/${id}/quick`, {
          version: 2,
          effectiveFrom: today,
          action: 'pause',
          pauseMonths: 1,
        })
      ).status
    ).toBe(409);
    const used = await send('/api/bills', {
      name: 'Fresh commitment',
      type: 'subscription',
      config: billFromTemplate(template, addCalendarDays(today, 1)),
    });
    expect(used.status).toBe(201);
    const backup = backupSchema.parse(
      await (await app.request('/api/backup')).json()
    );
    expect(
      (await send('/api/backup/restore', { confirm: true, backup })).status
    ).toBe(200);
    const restored = await workspace();
    expect(
      restored.revisions.find((r) => r.billId === id)!.config
    ).toMatchObject({
      template: true,
      priceStages: template.priceStages,
      amountPence: 700,
    });
    expect(restored.allocations).toHaveLength(1);
    const invalid = {
      ...backup,
      billOccurrences: backup.billOccurrences!.map((o) => ({
        ...o,
        billId: id,
        revisionId: backup.billRevisions!.find((r) => r.billId === id)!.id,
        id: `${backup.billRevisions!.find((r) => r.billId === id)!.id}:${
          o.ordinal
        }`,
      })),
    };
    expect(
      (await send('/api/backup/restore', { confirm: true, backup: invalid }))
        .status
    ).toBe(400);
    expect((await workspace()).allocations).toHaveLength(1);
  });
  it('updates reminders immediately across revisions without altering schedules or receipts', async () => {
    const { bill, row } = await add({ cancelBy: addCalendarDays(today, 3) });
    await pay(row.id);
    const before = await workspace();
    expect(
      (
        await send(
          `/api/bills/${bill.id}`,
          {
            name: bill.name,
            type: bill.type,
            version: bill.version,
            effectiveFrom: addCalendarDays(today, 1),
            config: {
              ...before.revisions[0]!.config,
              amountPence: 1200,
              endOn: addCalendarDays(today, 90),
            },
          },
          'PATCH'
        )
      ).status
    ).toBe(200);
    const scheduled = await workspace();
    const reminders = {
      cancellationEnabled: true,
      cancellationOn: addCalendarDays(today, 2),
      cancellationLeadDays: 1,
      trialEnabled: false,
      renewalEnabled: false,
    };
    expect(
      (
        await send(
          `/api/bills/${bill.id}/reminders`,
          { version: 2, reminders },
          'PUT'
        )
      ).status
    ).toBe(200);
    const after = await workspace();
    expect(after.revisions).toHaveLength(2);
    for (const revision of after.revisions) {
      const { reminders: _reminders, ...config } = revision.config;
      const { reminders: _old, ...old } = scheduled.revisions.find(
        (r) => r.id === revision.id
      )!.config;
      expect(config).toEqual(old);
      expect(revision.config.reminders).toEqual(reminders);
    }
    expect(after.allocations).toEqual(scheduled.allocations);
    expect(after.overrides).toEqual(scheduled.overrides);
    expect(after.evidence).toEqual(scheduled.evidence);
    expect(after.bills[0]!.version).toBe(3);
    expect(
      (
        await send(
          `/api/bills/${bill.id}/reminders`,
          { version: 2, reminders },
          'PUT'
        )
      ).status
    ).toBe(409);
  });
  it('validates reminder preferences, enforces ownership and rolls back audit failures', async () => {
    const { bill } = await add();
    expect(
      (
        await send(
          `/api/bills/${bill.id}/reminders`,
          { version: 1, reminders: { cancellationLeadDays: 731 } },
          'PUT'
        )
      ).status
    ).toBe(400);
    await setRlsContext(db, { userId: 'other' });
    expect(
      (
        await send(
          `/api/bills/${bill.id}/reminders`,
          { version: 1, reminders: {} },
          'PUT'
        )
      ).status
    ).toBe(404);
    expect(await workspace()).toMatchObject({ bills: [], revisions: [] });
    await setRlsContext(db, { userId: 'owner' });
    const before = await workspace();
    await pg.exec(
      "RESET ROLE; ALTER TABLE audit_events ADD CONSTRAINT reject_bill_test CHECK (entity <> 'bill_reminders'); SET ROLE finance_app;"
    );
    expect(
      (
        await send(
          `/api/bills/${bill.id}/reminders`,
          { version: 1, reminders: { cancellationEnabled: false } },
          'PUT'
        )
      ).status
    ).toBe(500);
    expect(await workspace()).toEqual(before);
  });
  it('round-trips new preferences, end dates and finite amounts, and defaults old configs', async () => {
    await add({
      endOn: addCalendarDays(today, 60),
      frequency: 'dates',
      dates: [
        { dueOn: today, amountPence: 1001 },
        { dueOn: addCalendarDays(today, 30), amountPence: 901 },
      ],
      reminders: {
        cancellationEnabled: false,
        cancellationOn: addCalendarDays(today, 15),
        cancellationLeadDays: 4,
        trialEnabled: false,
      },
    });
    const before = await workspace();
    const backup = backupSchema.parse(
      await (await app.request('/api/backup')).json()
    );
    expect(
      (await send('/api/backup/restore', { confirm: true, backup })).status
    ).toBe(200);
    expect((await workspace()).revisions).toEqual(before.revisions);
    const csv = new TextDecoder().decode(
      await (await app.request('/api/export/csv')).arrayBuffer()
    );
    expect(csv).toContain('cancellationLeadDays');
    const older = {
      ...backup,
      billRevisions: backup.billRevisions!.map((r) => {
        const { reminders: _reminders, ...config } = r.config;
        return { ...r, config };
      }),
    };
    expect(
      (await send('/api/backup/restore', { confirm: true, backup: older }))
        .status
    ).toBe(200);
    expect((await workspace()).revisions[0]!.config.reminders).toEqual({
      cancellationEnabled: true,
      cancellationOn: null,
      cancellationLeadDays: null,
      trialEnabled: true,
      renewalEnabled: true,
    });
  });
  it('allows a future first collection’s terms to change before that collection', async () => {
    const anchor = addCalendarDays(today, 30);
    const response = await send('/api/bills', {
      name: 'Future bill',
      type: 'bill',
      config: { anchorOn: anchor, amountPence: 1000 },
    });
    expect(response.status).toBe(201);
    const { id } = await response.json();
    const d = await workspace();
    expect(d.revisions[0]!.effectiveFrom).toBe(today);
    expect(
      (
        await send(
          `/api/bills/${id}`,
          {
            name: 'Future bill',
            type: 'bill',
            version: 1,
            effectiveFrom: addCalendarDays(today, 1),
            config: billConfigSchema.parse({
              anchorOn: anchor,
              amountPence: 1500,
            }),
          },
          'PATCH'
        )
      ).status
    ).toBe(200);
    const updated = await workspace();
    expect(billOccurrences(updated, anchor, anchor, today)).toHaveLength(1);
    expect(
      billOccurrences(updated, anchor, anchor, today)[0]!.amountPence
    ).toBe(1500);
  });
  it('rejects inactive accounts and manual receipts dated before the account opened', async () => {
    const { row } = await add();
    try {
      await db
        .update(accounts)
        .set({ openedOn: today })
        .where(eq(accounts.id, 'owner-cash'));
      expect(
        (await pay(row.id, { paidOn: addCalendarDays(today, -1) })).status
      ).toBe(400);
      expect((await workspace()).evidence).toHaveLength(0);
      await db
        .update(accounts)
        .set({ status: 'matured' })
        .where(eq(accounts.id, 'owner-cash'));
      expect((await pay(row.id)).status).toBe(400);
    } finally {
      await db
        .update(accounts)
        .set({ status: 'active', openedOn: '2020-01-01' })
        .where(eq(accounts.id, 'owner-cash'));
    }
  });
  it('confirms batches atomically and only auto-links an opted-in unique exact receipt', async () => {
    const first = await add({ autoMatch: true });
    await db.insert(transactions).values({
      id: 'exact',
      userId: 'owner',
      accountId: 'owner-cash',
      postedOn: today,
      amountPence: -1000,
      description: 'Broadband',
      merchant: 'Broadband',
      source: 'monzo_csv',
    });
    expect((await send('/api/bills/reconcile')).status).toBe(200);
    expect((await workspace()).allocations).toHaveLength(1);
    await send('/api/bills/reconcile');
    expect((await workspace()).allocations).toHaveLength(1);
    const second = await add();
    await db.insert(transactions).values({
      id: 'other-exact',
      userId: 'owner',
      accountId: 'owner-cash',
      postedOn: today,
      amountPence: -1000,
      description: 'Broadband',
      source: 'monzo_csv',
    });
    const selections = [
      {
        occurrenceId: second.row.id,
        evidenceId: 'other-exact',
        kind: 'account',
      },
      { occurrenceId: first.row.id, evidenceId: 'missing', kind: 'account' },
    ];
    expect((await send('/api/bills/matches', { selections })).status).toBe(409);
    expect((await workspace()).allocations).toHaveLength(1);
    expect(
      (await send('/api/bills/matches', { selections: selections.slice(0, 1) }))
        .status
    ).toBe(200);
    expect((await workspace()).allocations).toHaveLength(2);
  });
  it('leaves ambiguous automatic matches for review and never creates evidence', async () => {
    await add({ autoMatch: true });
    await add({ autoMatch: true });
    await db.insert(transactions).values({
      id: 'ambiguous',
      userId: 'owner',
      accountId: 'owner-cash',
      postedOn: today,
      amountPence: -1000,
      description: 'Broadband',
      source: 'monzo_csv',
    });
    await send('/api/bills/reconcile');
    expect((await workspace()).allocations).toHaveLength(0);
    expect((await workspace()).evidence).toHaveLength(1);
  });
  it('treats a future collection in the matching window as ambiguity too', async () => {
    await add({ autoMatch: true, windowDays: 31 });
    await db.insert(transactions).values({
      id: 'wide-window',
      userId: 'owner',
      accountId: 'owner-cash',
      postedOn: today,
      amountPence: -1000,
      description: 'Broadband',
      source: 'monzo_csv',
    });
    await send('/api/bills/reconcile');
    expect((await workspace()).allocations).toHaveLength(0);
  });
  it('enforces composite ownership when an allocation references another user’s receipt', async () => {
    const { row } = await add();
    await pay(row.id, { amountPence: 100, fullSettlement: false });
    await pg.exec('RESET ROLE');
    await db.insert(transactions).values({
      id: 'other-receipt',
      userId: 'other',
      accountId: 'other-cash',
      postedOn: today,
      amountPence: -1000,
      description: 'Other bill',
      source: 'manual',
    });
    await pg.exec('SET ROLE finance_app');
    await setRlsContext(db, { userId: 'owner' });
    await expect(
      db.insert(billAllocations).values({
        id: 'foreign-allocation',
        userId: 'owner',
        occurrenceId: row.id,
        transactionId: 'other-receipt',
        amountPence: 100,
        kind: 'payment',
      })
    ).rejects.toThrow();
    expect((await workspace()).allocations).toHaveLength(1);
  });
  it('bulk changes future revisions together and rejects a stale version without partial writes', async () => {
    const first = await add(),
      second = await add();
    const body = {
      items: [
        { id: first.bill.id, version: first.bill.version },
        { id: second.bill.id, version: 99 },
      ],
      effectiveFrom: addCalendarDays(today, 1),
      patch: { essential: true },
    };
    expect((await send('/api/bills/bulk', body)).status).toBe(409);
    expect((await workspace()).revisions).toHaveLength(2);
    body.items[1]!.version = second.bill.version;
    expect((await send('/api/bills/bulk', body)).status).toBe(200);
    expect((await workspace()).revisions).toHaveLength(4);
  });
  it('reopens settlement when a canonical receipt is deleted, even with another partial receipt', async () => {
    const { row } = await add();
    await pay(row.id, { amountPence: 300, fullSettlement: false });
    await pay(row.id, { amountPence: 700 });
    const data = await workspace(),
      removed = data.allocations.find((a) => a.amountPence === 700)!;
    expect(
      (
        await send(
          `/api/transactions/${removed.transactionId}`,
          undefined,
          'DELETE'
        )
      ).status
    ).toBe(200);
    expect(
      billOccurrences(await workspace(), today, today, today)[0]
    ).toMatchObject({
      status: 'partial',
      remainingPence: 700,
    });
  });
  it('protects linked evidence against incompatible category and card corrections', async () => {
    const cash = await add();
    await pay(cash.row.id);
    await db.insert(categories).values({
      id: 'linked-transfer-category',
      userId: 'owner',
      name: 'Linked transfer',
      colour: '#333',
      kind: 'transfer',
    });
    const receipt = (await workspace()).allocations[0]!;
    expect(
      (
        await send(
          `/api/transactions/${receipt.transactionId}`,
          { categoryId: 'linked-transfer-category' },
          'PATCH'
        )
      ).status
    ).toBe(409);
    await db
      .delete(categories)
      .where(eq(categories.id, 'linked-transfer-category'));
    const card = await add({ source: { kind: 'card', id: 'owner-card' } });
    await pay(card.row.id, { source: { kind: 'card', id: 'owner-card' } });
    const [entry] = await db
      .select()
      .from(creditEntries)
      .where(eq(creditEntries.userId, 'owner'));
    expect(
      (
        await send(
          `/api/credit/entries/${entry!.id}`,
          { ...creditEntryInputSchema.parse(entry), status: 'pending' },
          'PATCH'
        )
      ).status
    ).toBe(409);
    expect(
      (
        await send(
          `/api/credit/entries/${entry!.id}`,
          { ...creditEntryInputSchema.parse(entry), amountPence: 100 },
          'PATCH'
        )
      ).status
    ).toBe(409);
  });
  it('clears optional deleted references and retains valid schedules in a backup', async () => {
    await db.insert(categories).values({
      id: 'deleted-bill-category',
      userId: 'owner',
      name: 'Temporary bill category',
      colour: '#333',
      kind: 'spending',
    });
    await add({ categoryId: 'deleted-bill-category' });
    await db
      .delete(categories)
      .where(eq(categories.id, 'deleted-bill-category'));
    expect((await workspace()).revisions[0]!.config.categoryId).toBeNull();
    const backup = await (await app.request('/api/backup')).json();
    expect(
      (await send('/api/backup/restore', { confirm: true, backup })).status
    ).toBe(200);
  });
  it('creates schedules without posting money and records one idempotent manual receipt', async () => {
    const { row } = await add();
    expect((await workspace()).evidence).toHaveLength(0);
    const requestId = crypto.randomUUID();
    expect((await pay(row.id, { requestId })).status).toBe(201);
    expect((await pay(row.id, { requestId })).status).toBe(201);
    const d = await workspace();
    expect(d.evidence).toHaveLength(1);
    expect(d.allocations).toHaveLength(1);
    expect(billOccurrences(d, today, today, today)[0]!.status).toBe('paid');
    expect(
      (
        await db
          .select()
          .from(transactions)
          .where(eq(transactions.userId, 'owner'))
      )[0]!.amountPence
    ).toBe(-1000);
  });
  it('allows partial allocations and prevents using the same funds twice', async () => {
    const first = await add(),
      second = await add();
    await db.insert(transactions).values({
      id: 'receipt',
      userId: 'owner',
      accountId: 'owner-cash',
      postedOn: today,
      amountPence: -1000,
      description: 'Bill',
      source: 'manual',
    });
    expect(
      (
        await pay(first.row.id, {
          evidenceId: 'receipt',
          amountPence: 700,
          fullSettlement: false,
        })
      ).status
    ).toBe(201);
    expect(
      (await pay(second.row.id, { evidenceId: 'receipt', amountPence: 400 }))
        .status
    ).toBe(409);
    expect(
      (await pay(second.row.id, { evidenceId: 'receipt', amountPence: 300 }))
        .status
    ).toBe(201);
    const d = await workspace();
    expect(
      billOccurrences(d, today, today, today).find(
        (r) => r.id === first.row.id
      )!.remainingPence
    ).toBe(300);
  });
  it('keeps refunds separate from settlement and unlinking removes paid evidence', async () => {
    const { row } = await add();
    await pay(row.id);
    await pay(row.id, { kind: 'refund', amountPence: 200 });
    let d = await workspace();
    expect(billOccurrences(d, today, today, today)[0]).toMatchObject({
      status: 'paid',
      refundsPence: 200,
    });
    await send(
      `/api/bills/allocations/${
        d.allocations.find((a) => a.kind === 'payment')!.id
      }`,
      undefined,
      'DELETE'
    );
    d = await workspace();
    expect(billOccurrences(d, today, today, today)[0]!.status).toBe('due');
    expect(d.evidence).toHaveLength(2);
  });
  it('uses posted card purchase evidence and creates no cash debit for a card bill', async () => {
    const { row } = await add({ source: { kind: 'card', id: 'owner-card' } });
    expect(
      (await pay(row.id, { source: { kind: 'card', id: 'owner-card' } })).status
    ).toBe(201);
    expect(
      await db
        .select()
        .from(transactions)
        .where(eq(transactions.userId, 'owner'))
    ).toHaveLength(0);
    await db.insert(creditEntries).values({
      id: 'pending',
      userId: 'owner',
      cardId: 'owner-card',
      kind: 'purchase',
      status: 'pending',
      amountPence: 1000,
      postedOn: today,
    });
    expect(
      (
        await pay(row.id, {
          source: { kind: 'card', id: 'owner-card' },
          evidenceId: 'pending',
        })
      ).status
    ).toBe(400);
  });
  it('rejects cross-user sources, future receipts and transfer evidence', async () => {
    const { row } = await add();
    expect(
      (await pay(row.id, { source: { kind: 'account', id: 'other-cash' } }))
        .status
    ).toBe(400);
    expect(
      (await pay(row.id, { paidOn: addCalendarDays(today, 1) })).status
    ).toBe(400);
    await db.insert(categories).values({
      id: 'transfer-category',
      userId: 'owner',
      name: 'Transfer test',
      colour: '#333',
      kind: 'transfer',
    });
    await db.insert(transactions).values({
      id: 'transfer',
      userId: 'owner',
      accountId: 'owner-cash',
      postedOn: today,
      amountPence: -1000,
      description: 'Transfer',
      source: 'manual',
      categoryId: 'transfer-category',
    });
    expect((await pay(row.id, { evidenceId: 'transfer' })).status).toBe(400);
    await setRlsContext(db, { userId: 'other' });
    expect(await db.select().from(bills)).toHaveLength(0);
    await setRlsContext(db, { userId: 'owner' });
    await db.delete(categories).where(eq(categories.id, 'transfer-category'));
  });
  it('retains old payment amounts when the future price changes and protects concurrent edits', async () => {
    const { row, bill } = await add();
    await pay(row.id);
    const body = {
      name: 'Broadband',
      type: 'bill',
      config: billConfigSchema.parse({ anchorOn: today, amountPence: 1500 }),
      effectiveFrom: addCalendarDays(today, 1),
      version: bill.version,
    };
    expect((await send(`/api/bills/${bill.id}`, body, 'PATCH')).status).toBe(
      200
    );
    expect((await send(`/api/bills/${bill.id}`, body, 'PATCH')).status).toBe(
      409
    );
    const d = await workspace();
    expect(d.overrides[0]!.amountPence).toBe(1000);
    expect(d.revisions).toHaveLength(2);
  });
  it('merges manual and imported evidence without creating duplicate spending', async () => {
    const { row } = await add();
    await pay(row.id);
    const d = await workspace(),
      manualId = d.evidence[0]!.id;
    await db.insert(transactions).values({
      id: 'imported',
      userId: 'owner',
      accountId: 'owner-cash',
      postedOn: today,
      amountPence: -1000,
      description: 'Broadband',
      source: 'monzo_csv',
      externalRef: 'bank-ref',
    });
    await db.insert(categories).values({
      id: 'bank-transfer',
      userId: 'owner',
      name: 'Transfer',
      colour: '#333',
      kind: 'transfer',
    });
    await db
      .update(transactions)
      .set({ categoryId: 'bank-transfer' })
      .where(eq(transactions.id, 'imported'));
    expect(
      (
        await send('/api/bills/merge-evidence', {
          manualId,
          importedId: 'imported',
        })
      ).status
    ).toBe(400);
    expect((await workspace()).allocations[0]!.transactionId).toBe(manualId);
    expect((await workspace()).evidence).toHaveLength(2);
    await db
      .update(transactions)
      .set({ categoryId: null })
      .where(eq(transactions.id, 'imported'));
    expect(
      (
        await send('/api/bills/merge-evidence', {
          manualId,
          importedId: 'imported',
        })
      ).status
    ).toBe(200);
    const updated = await workspace();
    expect(updated.evidence).toHaveLength(1);
    expect(updated.allocations[0]!.transactionId).toBe('imported');
    expect(billOccurrences(updated, today, today, today)[0]!.status).toBe(
      'paid'
    );
    const narrow = billsWorkspaceSchema.parse(
      await (
        await app.request(`/api/bills?from=${addCalendarDays(today, 1)}`)
      ).json()
    );
    expect(narrow.evidence.find((e) => e.id === 'imported')?.postedOn).toBe(
      today
    );
  });
  it('rolls back financial writes when the audit fails', async () => {
    const { row } = await add();
    await pg.exec(
      "RESET ROLE; ALTER TABLE audit_events ADD CONSTRAINT reject_bill_test CHECK (entity <> 'bill_payment'); SET ROLE finance_app;"
    );
    expect((await pay(row.id)).status).toBe(500);
    expect((await workspace()).evidence).toHaveLength(0);
    expect((await workspace()).allocations).toHaveLength(0);
  });
  it('round-trips the complete bills group and protects incompatible older restores', async () => {
    const { row } = await add();
    await pay(row.id);
    await send(
      '/api/bills/attention',
      { id: 'test-milestone', until: null, dismissed: true },
      'PUT'
    );
    const backup = backupSchema.parse(
      await (await app.request('/api/backup')).json()
    );
    expect(backup.version).toBe(5);
    expect(backup.billAllocations).toHaveLength(1);
    const csv = new TextDecoder().decode(
      await (await app.request('/api/export/csv')).arrayBuffer()
    );
    expect(csv).toContain('bill_revisions.csv');
    expect(
      (await send('/api/backup/restore', { confirm: true, backup })).status
    ).toBe(200);
    expect((await workspace()).allocations).toHaveLength(1);
    const {
      bills: _b,
      billRevisions: _r,
      billOccurrences: _o,
      billAllocations: _a,
      billAttention: _s,
      ...old
    } = backup;
    expect(
      (
        await send('/api/backup/restore', {
          confirm: true,
          backup: { ...old, version: 4 },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await send('/api/backup/restore', {
          confirm: true,
          backup: { ...old, version: 4, transactions: [] },
        })
      ).status
    ).toBe(400);
    expect((await workspace()).allocations).toHaveLength(1);
    expect(
      (
        await send('/api/backup/restore', {
          confirm: true,
          backup: { ...backup, billAllocations: undefined },
        })
      ).status
    ).toBe(400);
  });

  it('serves filtered bill occurrences, compact list, single-bill detail, and section selection', async () => {
    const { bill } = await add({ amountPence: 1500, tags: ['home'] });
    const occRes = await app.request(
      `/api/bills/occurrences?from=${today}&to=${today}&asOf=${today}&unpaidOnly=true`
    );
    expect(occRes.status).toBe(200);
    const occJson = (await occRes.json()) as {
      items: { billId: string; status: string; source: { name: string | null } | null }[];
      total: number;
      hasMore: boolean;
      nextOffset: number | null;
      summary: { remainingPence: number };
    };
    expect(occJson.total).toBeGreaterThanOrEqual(1);
    expect(occJson.items.some((i) => i.billId === bill.id)).toBe(true);
    expect(occJson.hasMore).toBe(false);
    expect(occJson.nextOffset).toBeNull();

    expect((await app.request('/api/bills/occurrences?bogus=1')).status).toBe(400);
    expect((await app.request('/api/bills/occurrences?limit=501')).status).toBe(400);

    const listRes = await app.request('/api/bills/list?tag=home');
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { items: { id: string }[]; total: number };
    expect(listJson.items.some((i) => i.id === bill.id)).toBe(true);

    const detailRes = await app.request(`/api/bills/${encodeURIComponent(bill.id)}?from=${today}&to=${today}&asOf=${today}`);
    expect(detailRes.status).toBe(200);
    const detailJson = (await detailRes.json()) as { bill: { id: string }; occurrences: unknown[] };
    expect(detailJson.bill.id).toBe(bill.id);
    expect(detailJson.occurrences.length).toBeGreaterThanOrEqual(1);
    expect((await app.request('/api/bills/does-not-exist')).status).toBe(404);

    const exclRes = await app.request('/api/bills?exclude=evidence');
    expect(exclRes.status).toBe(200);
    const exclJson = (await exclRes.json()) as Record<string, unknown>;
    expect(exclJson.sections).toEqual(['bills', 'revisions', 'overrides', 'allocations', 'attention']);
    expect('evidence' in exclJson).toBe(false);
    expect((await app.request('/api/bills?include=bills&exclude=evidence')).status).toBe(400);
  });
});
