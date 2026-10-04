import { PGlite } from '@electric-sql/pglite';
import {
  accounts,
  auditEvents,
  notificationLog,
  providers,
  schema,
  user,
  userSettings,
} from '@finance/db';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  REMINDER_CHECKS,
} from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import { app as authenticatedApp } from '../app';
import type { ApiBindings, ApiEnv, AppDeps } from '../app';
import { registerDataRoutes } from '../data/routes';
import { HttpError } from '../savings/http';
import { registerNotificationRoutes } from './routes';
import { createScheduled } from './scheduled';
import {
  loadReminderContext,
  sendDailyReminders,
  withNotificationLease,
} from './service';

const client = new PGlite();
const db = drizzle(client, { schema });
const env: ApiBindings = {
  DATABASE_URL: 'unused-test-db',
  RESEND_API_KEY: 're_test',
  BETTER_AUTH_SECRET: 'test-only',
  WEB_ORIGIN: 'https://finance.example.com',
};
const fakeFetch = vi.fn<typeof fetch>();
// Reference-rate refreshes have their own tests; keep the fake Resend fetch for email only.
const scheduled = createScheduled(() => db as never, async () => {});
async function run(instant = '2026-10-04T06:00:00Z', bindings = env) {
  const work: Promise<unknown>[] = [];
  scheduled({ scheduledTime: Date.parse(instant) }, bindings, {
    waitUntil: (promise) => {
      work.push(promise);
    },
  });
  await Promise.all(work);
}
const testSend = vi.fn(async () => {});
const routes = new Hono<ApiEnv>();
routes.use('*', async (c, next) => {
  c.set('db', db as never);
  c.set('user', { id: 'owner', email: 'owner@example.com', name: 'Owner' });
  await next();
});
routes.onError((error, c) =>
  c.json(
    { error: error.message },
    error instanceof HttpError ? error.status : 500
  )
);
registerNotificationRoutes(
  routes,
  () =>
    ({
      resendApiKey: 're_test',
      webOrigin: env.WEB_ORIGIN!,
      sendNotification: testSend,
    } as AppDeps)
);
registerDataRoutes(routes);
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
  await db.insert(providers).values({
    id: 'bank',
    userId: 'owner',
    name: 'Nationwide',
    colour: '#123456',
  });
  await db.insert(accounts).values({
    id: 'saver',
    userId: 'owner',
    providerId: 'bank',
    name: '<Saver & friends>',
    type: 'regular_saver',
    openedOn: '2026-01-01',
    maturesOn: '2026-12-31',
    depositDay: 4,
    monthlyLimitPence: 25000,
  });
  await db.insert(providers).values({
    id: 'other-bank',
    userId: 'other',
    name: 'Other bank',
    colour: '#123456',
  });
  await db.insert(accounts).values({
    id: 'other-account',
    userId: 'other',
    providerId: 'other-bank',
    name: 'Private other saver',
    type: 'regular_saver',
    openedOn: '2026-01-01',
    depositDay: 4,
  });
});
beforeEach(async () => {
  await db.delete(notificationLog);
  await db.delete(userSettings);
  await db.delete(auditEvents);
  await db.insert(userSettings).values({
    userId: 'other',
    notifications: Object.fromEntries(Object.keys(DEFAULT_NOTIFICATION_SETTINGS).map((key) => [key, false])),
  });
  fakeFetch.mockReset();
  fakeFetch.mockResolvedValue(new Response('{"id":"email"}', { status: 200 }));
  testSend.mockClear();
  vi.stubGlobal('fetch', fakeFetch);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await client.close();
});

describe('scheduled notifications with PGlite and fake Resend', () => {
  it('sends one grouped daily email and Sunday digest; retries log nothing twice and other users stay private', async () => {
    await db.insert(notificationLog).values({
      userId: 'other',
      key: 'deposit:saver:2026-10',
      sentOn: '2026-10-04',
      channel: 'email',
    });
    await run();
    await run();
    expect(fakeFetch).toHaveBeenCalledTimes(2);
    const [, init] = fakeFetch.mock.calls[0]!;
    const message = JSON.parse(init!.body as string);
    expect(message.to).toEqual(['owner@example.com']);
    expect(message.subject).toContain('deposit due today');
    expect(message.html).toContain('&lt;Saver &amp; friends&gt;');
    expect(message.html).not.toContain('<Saver & friends>');
    expect(message.text).toContain('https://finance.example.com/activity');
    expect(message.text).not.toContain('Private other saver');
    expect(init!.headers).toHaveProperty('Idempotency-Key');
    const sent = await db
      .select()
      .from(notificationLog)
      .where(eq(notificationLog.userId, 'owner'));
    expect(sent.map((row) => row.key).sort()).toEqual([
      'deposit:saver:2026-10',
      'stale:saver:2026-09-28',
      'weekly:2026-10-04',
    ]);
    const audit = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, 'owner'));
    expect(audit).toHaveLength(2);
    expect(JSON.parse(audit[0]!.detail!)).toHaveProperty('keys');
    expect(
      audit.every(
        (event) =>
          event.action === 'notification_sent' &&
          !event.detail!.includes('html')
      )
    ).toBe(true);
  });
  it('does nothing at the alternate UTC hour', async () => {
    await run('2026-10-04T07:00:00Z');
    expect(fakeFetch).not.toHaveBeenCalled();
  });
  it('honours every toggle and sends no daily email with nothing new', async () => {
    await db.insert(userSettings).values({
      userId: 'owner',
      notifications: Object.fromEntries(
        Object.keys(DEFAULT_NOTIFICATION_SETTINGS).map((key) => [key, false])
      ),
    });
    await run();
    expect(fakeFetch).not.toHaveBeenCalled();
    await db
      .update(userSettings)
      .set({
        notifications: {
          ...DEFAULT_NOTIFICATION_SETTINGS,
          regularSaverDeposit: false,
          staleBalance: false,
          weeklyDigest: false,
        },
      })
      .where(eq(userSettings.userId, 'owner'));
    await run();
    expect(fakeFetch).not.toHaveBeenCalled();
  });
  it('lets the weekly digest succeed after a daily send failure and retries the failed reminders', async () => {
    fakeFetch.mockResolvedValueOnce(new Response('failed', { status: 503 }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await run();
    expect(
      (
        await db
          .select()
          .from(notificationLog)
          .where(eq(notificationLog.userId, 'owner'))
      ).map((row) => row.key)
    ).toEqual(['weekly:2026-10-04']);
    expect(error).toHaveBeenCalled();
    await run();
    expect(fakeFetch).toHaveBeenCalledTimes(3);
    expect(
      await db
        .select()
        .from(notificationLog)
        .where(eq(notificationLog.userId, 'owner'))
    ).toHaveLength(3);
    error.mockRestore();
  });
  it('serializes concurrent jobs and releases/reclaims leases', async () => {
    let unblock: () => void = () => {};
    let started: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    const first = withNotificationLease(db as never, 'owner', async () => {
      started();
      await new Promise<void>((resolve) => {
        unblock = resolve;
      });
      return 'first';
    });
    await ready;
    expect(
      await withNotificationLease(db as never, 'owner', async () => 'second')
    ).toBeNull();
    unblock();
    expect(await first).toBe('first');
    await db
      .update(userSettings)
      .set({
        notificationLeaseUntil: new Date(0),
        notificationLeaseToken: 'expired',
      })
      .where(eq(userSettings.userId, 'owner'));
    expect(
      await withNotificationLease(db as never, 'owner', async () => 'recovered')
    ).toBe('recovered');
  });
  it('isolates a failing check from the remaining checks', async () => {
    const check = vi
      .spyOn(REMINDER_CHECKS[0]!, 'check')
      .mockImplementation(() => {
        throw new Error('bad check');
      });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const context = await loadReminderContext(
      db as never,
      'owner',
      '2026-10-04'
    );
    const send = vi.fn(async () => {});
    await sendDailyReminders(
      db as never,
      'owner',
      context,
      DEFAULT_NOTIFICATION_SETTINGS,
      env.WEB_ORIGIN!,
      send
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]?.text).toContain('balance needs updating');
    check.mockRestore();
    error.mockRestore();
  });
});
describe('authenticated settings and exports', () => {
  it('rejects unauthenticated requests and merges a scoped partial setting while preserving future fields', async () => {
    expect((await authenticatedApp.request('/api/settings')).status).toBe(401);
    expect(
      (
        await authenticatedApp.request('/api/notifications/test', {
          method: 'POST',
        })
      ).status
    ).toBe(401);
    await db.delete(userSettings);
    await db.insert(userSettings).values([
      { userId: 'owner', notifications: { laterPreference: 'keep' } },
      { userId: 'other', notifications: { weeklyDigest: true } },
    ]);
    const response = await routes.request('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ weeklyDigest: false }),
    });
    expect(response.status).toBe(200);
    expect((await response.json()).settings).toMatchObject({
      weeklyDigest: false,
      maturity: true,
    });
    const rows = await db.select().from(userSettings);
    expect(
      rows.find((row) => row.userId === 'owner')?.notifications
    ).toMatchObject({ laterPreference: 'keep', weeklyDigest: false });
    expect(rows.find((row) => row.userId === 'other')?.notifications).toEqual({
      weeklyDigest: true,
    });
    expect(
      (
        await routes.request('/api/settings', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: '{"weeklyDigest":"no"}',
        })
      ).status
    ).toBe(400);
  });
  it('sends a test digest even with digest disabled, auditing keys without consuming Sunday delivery', async () => {
    await db
      .insert(userSettings)
      .values({ userId: 'owner', notifications: { weeklyDigest: false } });
    const response = await routes.request('/api/notifications/test', {
      method: 'POST',
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: true });
    expect(testSend).toHaveBeenCalledTimes(1);
    const sent = await db.select().from(notificationLog);
    expect(sent[0]?.key).toMatch(/^test-digest:/);
    const audit = await db.select().from(auditEvents);
    expect(JSON.parse(audit[0]!.detail!)).toEqual({
      keys: [sent[0]!.key],
      kind: 'weekly',
    });
  });
  it('exports scoped operational delivery records to CSV but leaves JSON savings backups unchanged', async () => {
    await db.insert(notificationLog).values([
      {
        userId: 'owner',
        key: 'own-delivery',
        sentOn: '2026-10-04',
        channel: 'email',
      },
      {
        userId: 'other',
        key: 'private-delivery',
        sentOn: '2026-10-04',
        channel: 'email',
      },
    ]);
    const archive = await routes.request('/api/export/csv');
    expect(archive.status).toBe(200);
    const csv = new TextDecoder().decode(await archive.arrayBuffer());
    expect(csv).toContain('notification_log.csv');
    expect(csv).toContain('own-delivery');
    expect(csv).not.toContain('private-delivery');
    const backup = await (await routes.request('/api/backup')).json();
    expect(backup).not.toHaveProperty('notificationLog');
    expect(JSON.stringify(backup)).not.toContain('own-delivery');
  });
});
