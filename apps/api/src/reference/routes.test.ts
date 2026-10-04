import { PGlite } from '@electric-sql/pglite';
import { referenceRates, schema, user } from '@finance/db';
import { addCalendarDays, londonDate, referenceRateSchema } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import type { ApiEnv } from '../app';
import { HttpError } from '../savings/http';
import { registerReferenceRoutes } from './routes';

const client = new PGlite();
const db = drizzle(client, { schema });
const app = new Hono<ApiEnv>();
app.use('*', async (c, next) => {
  c.set('db', db as never);
  c.set('user', { id: 'owner', email: 'owner@example.com', name: 'Owner' });
  await next();
});
app.onError((error, c) => c.json({ error: error.message }, error instanceof HttpError ? error.status : 500));
registerReferenceRoutes(app);

const today = londonDate();
const post = (input: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(input),
});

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
});

beforeEach(async () => {
  await db.delete(referenceRates);
  await db.insert(referenceRates).values({
    id: 'other-base',
    userId: 'other',
    kind: 'boe_base',
    rateBps: 999,
    effectiveFrom: '2026-01-01',
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reference rate routes', () => {
  it('saves a benchmark, replaces the same day, and lists only my rows', async () => {
    const first = await app.request('/api/reference-rates', post({ kind: 'benchmark_easy_access', rateBps: 450, effectiveFrom: today }));
    expect(first.status).toBe(201);
    const again = await app.request('/api/reference-rates', post({ kind: 'benchmark_easy_access', rateBps: 465, effectiveFrom: today }));
    expect(again.status).toBe(201);
    const list = referenceRateSchema.array().parse(await (await app.request('/api/reference-rates')).json());
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ userId: 'owner', kind: 'benchmark_easy_access', rateBps: 465 });
  });

  it('rejects future dates, unknown kinds, and deleting another user’s row', async () => {
    const future = await app.request(
      '/api/reference-rates',
      post({ kind: 'boe_base', rateBps: 400, effectiveFrom: addCalendarDays(today, 1) }),
    );
    expect(future.status).toBe(400);
    const unknown = await app.request('/api/reference-rates', post({ kind: 'libor', rateBps: 400, effectiveFrom: today }));
    expect(unknown.status).toBe(400);
    const stolen = await app.request('/api/reference-rates/other-base', { method: 'DELETE' });
    expect(stolen.status).toBe(404);
    expect(await db.select().from(referenceRates).where(eq(referenceRates.id, 'other-base'))).toHaveLength(1);
  });

  it('stores the fetched base rate, then reports unchanged', async () => {
    const csv = `DATE,IUDBEDR\n06 Aug 2026,4\n07 Aug 2026,3.75\n${boe(today)},3.75\n`;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(csv, { status: 200 })));
    const first = await (await app.request('/api/reference-rates/refresh', { method: 'POST' })).json();
    expect(first).toMatchObject({ status: 'updated', rate: { kind: 'boe_base', rateBps: 375, effectiveFrom: '2026-08-07' } });
    const second = await (await app.request('/api/reference-rates/refresh', { method: 'POST' })).json();
    expect(second).toMatchObject({ status: 'unchanged', rate: { rateBps: 375 } });
  });

  it('keeps the last value when the Bank of England blocks the request', async () => {
    await app.request('/api/reference-rates', post({ kind: 'boe_base', rateBps: 400, effectiveFrom: '2026-05-08' }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Forbidden</html>', { status: 403 })));
    const blocked = await (await app.request('/api/reference-rates/refresh', { method: 'POST' })).json();
    expect(blocked).toMatchObject({ status: 'failed', rate: { rateBps: 400, effectiveFrom: '2026-05-08' } });
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('network'))));
    const offline = await app.request('/api/reference-rates/refresh', { method: 'POST' });
    expect(offline.status).toBe(200);
    expect(await offline.json()).toMatchObject({ status: 'failed' });
  });
});

describe('CPI refresh', () => {
  it('stores ONS monthly CPI, including negative months, and reports unchanged on repeat', async () => {
    const month = `${today.slice(0, 7)}-01`;
    const ons = {
      months: [
        { date: `${today.slice(0, 4)} ${['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][Number(today.slice(5, 7)) - 1]}`, value: '-0.1' },
      ],
    };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(ons)));
    const first = await (await app.request('/api/reference-rates/refresh-cpi', { method: 'POST' })).json();
    expect(first).toMatchObject({ status: 'updated', rate: { kind: 'cpi_annual', rateBps: -10, effectiveFrom: month } });
    const second = await (await app.request('/api/reference-rates/refresh-cpi', { method: 'POST' })).json();
    expect(second).toMatchObject({ status: 'unchanged' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 503 })));
    expect(await (await app.request('/api/reference-rates/refresh-cpi', { method: 'POST' })).json()).toMatchObject({
      status: 'failed',
      rate: { rateBps: -10 },
    });
  });
});

function boe(iso: string): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${iso.slice(8, 10)} ${months[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}
