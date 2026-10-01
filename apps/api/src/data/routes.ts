import {
  accounts,
  auditEvents,
  balanceSnapshots,
  contributions,
  providers,
  rateHistory,
} from '@finance/db';
import { auditListSchema, backupSchema, restoreRequestSchema } from '@finance/shared';
import { desc, eq, isNull, or } from 'drizzle-orm';
import type { Hono } from 'hono';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import {
  ACCOUNT_COLUMNS,
  AUDIT_COLUMNS,
  CONTRIBUTION_COLUMNS,
  PROVIDER_COLUMNS,
  RATE_COLUMNS,
  SNAPSHOT_COLUMNS,
  toCsv,
} from '../export/csv';
import { zipStore } from '../export/zip';
import { actor, parseInput, readJson, write } from '../savings/http';
import { accountJson, contributionJson, providerJson, rateJson, snapshotJson } from '../savings/rows';
import type { ApiEnv } from '../app';
import { replaceUserData } from './restore';

export function registerDataRoutes(app: Hono<ApiEnv>): void {
  app.get('/api/audit', async (c) => {
    const { db, userId } = actor(c);
    const rows = await db
      .select()
      .from(auditEvents)
      .where(or(eq(auditEvents.userId, userId), isNull(auditEvents.userId)))
      .orderBy(desc(auditEvents.createdAt))
      .limit(200);
    const body = auditListSchema.parse({
      events: rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        detail: parseDetail(row.detail),
        ip: row.ip,
        createdAt: row.createdAt.toISOString(),
      })),
    });
    return c.json(body);
  });

  app.get('/api/export/csv', async (c) => {
    const { db, userId } = actor(c);
    const owned = eq(providers.userId, userId);
    const [providerRows, accountRows, snapshotRows, rateRows, contributionRows, auditRows] = await Promise.all([
      db.select().from(providers).where(owned),
      db.select().from(accounts).where(eq(accounts.userId, userId)),
      db.select().from(balanceSnapshots).where(eq(balanceSnapshots.userId, userId)),
      db.select().from(rateHistory).where(eq(rateHistory.userId, userId)),
      db.select().from(contributions).where(eq(contributions.userId, userId)),
      db
        .select()
        .from(auditEvents)
        .where(or(eq(auditEvents.userId, userId), isNull(auditEvents.userId))),
    ]);
    const files = [
      csvFile('providers.csv', PROVIDER_COLUMNS, providerRows.map(providerJson)),
      csvFile('accounts.csv', ACCOUNT_COLUMNS, accountRows.map(accountJson)),
      csvFile('balance_snapshots.csv', SNAPSHOT_COLUMNS, snapshotRows.map(snapshotJson)),
      csvFile('rate_history.csv', RATE_COLUMNS, rateRows.map(rateJson)),
      csvFile('contributions.csv', CONTRIBUTION_COLUMNS, contributionRows.map(contributionJson)),
      csvFile(
        'audit_events.csv',
        AUDIT_COLUMNS,
        auditRows.map((row) => ({
          id: row.id,
          userId: row.userId,
          action: row.action,
          entity: row.entity,
          entityId: row.entityId,
          detail: row.detail,
          ip: row.ip,
          createdAt: row.createdAt.toISOString(),
        })),
      ),
    ];
    const zip = zipStore(files);
    const bytes = Uint8Array.from(zip);
    return c.body(bytes, 200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="finance-export.zip"',
    });
  });

  app.get('/api/backup', async (c) => {
    const { db, userId } = actor(c);
    const [providerRows, accountRows, snapshotRows, rateRows, contributionRows] = await Promise.all([
      db.select().from(providers).where(eq(providers.userId, userId)),
      db.select().from(accounts).where(eq(accounts.userId, userId)),
      db.select().from(balanceSnapshots).where(eq(balanceSnapshots.userId, userId)),
      db.select().from(rateHistory).where(eq(rateHistory.userId, userId)),
      db.select().from(contributions).where(eq(contributions.userId, userId)),
    ]);
    const backup = backupSchema.parse({
      version: 1,
      providers: providerRows.map(providerJson),
      accounts: accountRows.map(accountJson),
      balanceSnapshots: snapshotRows.map(snapshotJson),
      rateHistory: rateRows.map(rateJson),
      contributions: contributionRows.map(contributionJson),
    });
    return c.json(backup, 200, {
      'Content-Disposition': 'attachment; filename="finance-backup.json"',
    });
  });

  app.post('/api/backup/restore', async (c) => {
    const { db, userId } = actor(c);
    const body = parseInput(restoreRequestSchema, await readJson(c));
    await write(() => replaceUserData(db, userId, body.backup));
    await recordAudit(db, {
      userId,
      action: 'restore',
      entity: 'backup',
      detail: {
        providers: body.backup.providers.length,
        accounts: body.backup.accounts.length,
        balanceSnapshots: body.backup.balanceSnapshots.length,
        rateHistory: body.backup.rateHistory.length,
        contributions: body.backup.contributions.length,
      },
      ip: clientIp(c.req.raw.headers),
    });
    return c.json({
      providers: body.backup.providers.length,
      accounts: body.backup.accounts.length,
      balanceSnapshots: body.backup.balanceSnapshots.length,
      rateHistory: body.backup.rateHistory.length,
      contributions: body.backup.contributions.length,
    });
  });
}

function csvFile(
  name: string,
  columns: readonly string[],
  rows: readonly object[],
): { name: string; bytes: Uint8Array } {
  return { name, bytes: new TextEncoder().encode(toCsv(columns, rows as Record<string, unknown>[])) };
}

function parseDetail(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  return null;
}
