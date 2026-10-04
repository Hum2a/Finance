import { referenceRates } from '@finance/db';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import {
  BOE_BASE_RATE_SERIES,
  ONS_CPI_SERIES,
  addCalendarDays,
  latestCpi,
  latestReferenceRate,
  londonDate,
  parseBoeBaseRateCsv,
  parseOnsCpiJson,
  referenceRateCreateSchema,
  referenceRateSchema,
  type BaseRateRefreshResponse,
  type ReferenceRateCreate,
} from '@finance/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import { HttpError, actor, parseInput, readJson, write } from '../savings/http';

const BOE_TIMEOUT_MS = 8_000;

/** Works with the request's pooled client and the cron's HTTP client. */
type ReferenceDb = Pick<PgDatabase<PgQueryResultHKT>, 'select' | 'insert'>;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function referenceRateJson(row: typeof referenceRates.$inferSelect) {
  return referenceRateSchema.parse({
    id: row.id,
    userId: row.userId,
    kind: row.kind,
    rateBps: row.rateBps,
    effectiveFrom: row.effectiveFrom,
  });
}

export function registerReferenceRoutes(app: Hono<ApiEnv>): void {
  app.get('/api/reference-rates', async (c) => {
    const { db, userId } = actor(c);
    const rows = await db
      .select()
      .from(referenceRates)
      .where(eq(referenceRates.userId, userId))
      .orderBy(asc(referenceRates.kind), asc(referenceRates.effectiveFrom));
    return c.json(rows.map(referenceRateJson));
  });

  app.post('/api/reference-rates', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(referenceRateCreateSchema, await readJson(c));
    if (input.effectiveFrom > londonDate()) throw new HttpError(400, 'The date cannot be in the future.');
    const row = await write(() => upsertReferenceRate(db, userId, input));
    return c.json(referenceRateJson(row), 201);
  });

  app.delete('/api/reference-rates/:id', async (c) => {
    const { db, userId } = actor(c);
    const id = c.req.param('id');
    const [row] = await db
      .delete(referenceRates)
      .where(and(eq(referenceRates.userId, userId), eq(referenceRates.id, id)))
      .returning();
    if (!row) throw new HttpError(404, 'Reference rate not found');
    await recordAudit(db, {
      userId,
      action: 'delete',
      entity: 'reference_rate',
      entityId: id,
      detail: { kind: row.kind, effectiveFrom: row.effectiveFrom },
      ip: clientIp(c.req.raw.headers),
    });
    return c.json(referenceRateJson(row));
  });

  /**
   * Pulls Bank Rate from the Bank of England database. A failed or blocked
   * fetch keeps the last stored value and reports `failed`; it never errors.
   */
  app.post('/api/reference-rates/refresh', async (c) => {
    const { db, userId } = actor(c);
    const today = londonDate();
    const body = await refreshBaseRate(db, userId, today);
    return c.json(body);
  });

  /** Pulls the last two years of ONS CPI annual rates. Failure keeps what is stored. */
  app.post('/api/reference-rates/refresh-cpi', async (c) => {
    const { db, userId } = actor(c);
    return c.json(await refreshCpi(db, userId, londonDate()));
  });
}

export async function refreshCpi(
  db: ReferenceDb,
  userId: string,
  today: string,
): Promise<BaseRateRefreshResponse> {
  const rows = await db
    .select()
    .from(referenceRates)
    .where(and(eq(referenceRates.userId, userId), eq(referenceRates.kind, 'cpi_annual')));
  const previous = latestCpi(rows, today);
  const fetched = (await fetchOnsCpi()).filter(
    (row) => row.effectiveFrom <= today && row.effectiveFrom >= addCalendarDays(today, -760),
  );
  if (fetched.length === 0) return { status: 'failed', rate: previous ? referenceRateJson(previous) : null };
  const known = new Map(rows.map((row) => [row.effectiveFrom, row.rateBps]));
  const changed = fetched.filter((row) => known.get(row.effectiveFrom) !== row.rateBps);
  for (const row of changed) await upsertReferenceRate(db, userId, { kind: 'cpi_annual', ...row });
  const latest = fetched[fetched.length - 1]!;
  const [stored] = await db
    .select()
    .from(referenceRates)
    .where(
      and(
        eq(referenceRates.userId, userId),
        eq(referenceRates.kind, 'cpi_annual'),
        eq(referenceRates.effectiveFrom, latest.effectiveFrom),
      ),
    );
  return { status: changed.length > 0 ? 'updated' : 'unchanged', rate: stored ? referenceRateJson(stored) : null };
}

/** Daily cron step. Each fetch fails on its own and keeps the last stored value. */
export async function refreshReferenceRates(db: ReferenceDb, userId: string, today: string): Promise<void> {
  for (const [name, run] of [
    ['base rate', () => refreshBaseRate(db, userId, today)],
    ['cpi', () => refreshCpi(db, userId, today)],
  ] as const) {
    try {
      await run();
    } catch (error) {
      console.error(`${name} refresh failed`, error instanceof Error ? error.name : 'error');
    }
  }
}

export async function fetchOnsCpi(): Promise<{ rateBps: number; effectiveFrom: string }[]> {
  try {
    const response = await fetch(
      `https://www.ons.gov.uk/economy/inflationandpriceindices/timeseries/${ONS_CPI_SERIES.series.toLowerCase()}/${ONS_CPI_SERIES.dataset.toLowerCase()}/data`,
      {
        headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; finance.humza.website)' },
        signal: AbortSignal.timeout(BOE_TIMEOUT_MS),
      },
    );
    if (!response.ok) return [];
    return parseOnsCpiJson(await response.json());
  } catch (error) {
    console.error('cpi fetch failed', error instanceof Error ? error.name : 'error');
    return [];
  }
}

export async function refreshBaseRate(
  db: ReferenceDb,
  userId: string,
  today: string,
): Promise<BaseRateRefreshResponse> {
  const rows = await db
    .select()
    .from(referenceRates)
    .where(and(eq(referenceRates.userId, userId), eq(referenceRates.kind, 'boe_base')));
  const previous = latestReferenceRate(rows, 'boe_base', today);
  const fetched = await fetchBoeBaseRate(today);
  if (!fetched || fetched.effectiveFrom > today) {
    return { status: 'failed', rate: previous ? referenceRateJson(previous) : null };
  }
  if (previous && previous.rateBps === fetched.rateBps && previous.effectiveFrom <= fetched.effectiveFrom) {
    return { status: 'unchanged', rate: referenceRateJson(previous) };
  }
  const row = await upsertReferenceRate(db, userId, { kind: 'boe_base', ...fetched });
  return { status: 'updated', rate: referenceRateJson(row) };
}

export async function fetchBoeBaseRate(today: string): Promise<{ rateBps: number; effectiveFrom: string } | null> {
  const params = new URLSearchParams({
    'csv.x': 'yes',
    Datefrom: boeDate(addCalendarDays(today, -730)),
    Dateto: 'now',
    SeriesCodes: BOE_BASE_RATE_SERIES,
    CSVF: 'TN',
    UsingCodes: 'Y',
    VPD: 'Y',
    VFD: 'N',
  });
  try {
    const response = await fetch(
      `https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?${params}`,
      {
        headers: { Accept: 'text/csv', 'User-Agent': 'Mozilla/5.0 (compatible; finance.humza.website)' },
        signal: AbortSignal.timeout(BOE_TIMEOUT_MS),
      },
    );
    if (!response.ok) return null;
    return parseBoeBaseRateCsv(await response.text());
  } catch (error) {
    console.error('base rate fetch failed', error instanceof Error ? error.name : 'error');
    return null;
  }
}

async function upsertReferenceRate(db: ReferenceDb, userId: string, input: ReferenceRateCreate) {
  const [row] = await db
    .insert(referenceRates)
    .values({ id: crypto.randomUUID(), userId, ...input })
    .onConflictDoUpdate({
      target: [referenceRates.userId, referenceRates.kind, referenceRates.effectiveFrom],
      set: { rateBps: input.rateBps },
    })
    .returning();
  if (!row) throw new HttpError(409, 'Could not save the rate');
  return row;
}

function boeDate(iso: string): string {
  return `${iso.slice(8, 10)}/${MONTHS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(0, 4)}`;
}
