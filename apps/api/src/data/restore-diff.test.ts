import { PGlite } from '@electric-sql/pglite';
import { schema, setRlsContext, type FinanceAuthDb, type RlsContext } from '@finance/db';
import type { Backup } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import { createApp } from '../app';
import type { LoginEmail } from '../auth/email';
import { memoryRateLimitStore } from '../auth/rate-limit';
import { diffBackups } from './restore-diff';

const origin = 'http://127.0.0.1:8787';
const secret = 'restore-diff-secret-at-least-32-characters-long';
const client = new PGlite();
const db = drizzle(client, { schema });
const sent: LoginEmail[] = [];
const app = createApp(() => ({
  openDb: () => ({ db: db as unknown as FinanceAuthDb, setContext: (ctx: RlsContext) => setRlsContext(db, ctx) }),
  secret,
  resendApiKey: 're_test',
  webOrigin: origin,
  secureCookies: false,
  rateLimit: memoryRateLimitStore(100),
  sendEmail: async (message) => { sent.push(message); },
}));

async function signIn(email: string): Promise<string> {
  await app.request('/api/auth/login/request', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const res = await app.request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email, otp: sent.at(-1)?.otp ?? '' }),
  });
  expect(res.status).toBe(200);
  return res.headers.getSetCookie().map((v) => v.split(';')[0]).find((v) => v?.includes('session_token'))!;
}

beforeAll(async () => {
  await client.exec(migrationSql());
  await client.exec('SET ROLE finance_app');
});

describe('restore preview/diff & pre-restore snapshot (PRJ-2063)', () => {
  it('computes added, removed, changed, and destructive flags cleanly', () => {
    const base = {
      version: 5,
      providers: [
        { id: 'p-1', userId: 'u1', name: 'Monzo', licenceGroup: null, archivedAt: null },
        { id: 'p-2', userId: 'u1', name: 'Starling', licenceGroup: null, archivedAt: null },
      ],
      accounts: [],
      balanceSnapshots: [],
      rateHistory: [],
      contributions: [],
    } as unknown as Backup;

    const incoming = {
      version: 5,
      providers: [
        { id: 'p-1', userId: 'u1', name: 'Monzo Bank', licenceGroup: null, archivedAt: null },
        { id: 'p-3', userId: 'u1', name: 'Chase', licenceGroup: null, archivedAt: null },
      ],
      accounts: [],
      balanceSnapshots: [],
      rateHistory: [],
      contributions: [],
    } as unknown as Backup;

    const diff = diffBackups(base, incoming);
    expect(diff.collections.providers).toEqual({ before: 2, after: 2, added: 1, removed: 1, changed: 1, delta: 0 });
    expect(diff.totalAdded).toBe(1);
    expect(diff.totalRemoved).toBe(1);
    expect(diff.totalChanged).toBe(1);
    expect(diff.destructive).toBe(true);
  });

  it('previews restore without mutating and returns preRestoreSnapshot for one-click undo', async () => {
    const cookie = await signIn('restore-preview@example.com');
    const headers = { cookie, origin, 'content-type': 'application/json' };

    const g1 = await app.request('/api/goals', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'Original Goal', targetPence: 100_000, targetDate: '2028-12-31', accountIds: [] }),
    });
    expect(g1.status).toBe(201);

    const beforeBackup = await (await app.request('/api/backup', { headers })).json() as Backup;
    expect(beforeBackup.goals?.length).toBe(1);

    // Build an incoming backup that removes the goal.
    const emptyIncoming = { ...beforeBackup, goals: [] };

    const preview = await app.request('/api/backup/restore/preview', {
      method: 'POST',
      headers,
      body: JSON.stringify({ confirm: true, backup: emptyIncoming }),
    });
    expect(preview.status).toBe(200);
    const previewBody = await preview.json() as { dryRun: boolean; diff: { totalRemoved: number; destructive: boolean; collections: Record<string, { removed: number }> } };
    expect(previewBody.dryRun).toBe(true);
    expect(previewBody.diff.destructive).toBe(true);
    expect(previewBody.diff.collections.goals?.removed).toBe(1);

    // Confirm preview did NOT mutate data.
    const stillThere = await (await app.request('/api/backup', { headers })).json() as Backup;
    expect(stillThere.goals?.length).toBe(1);

    // Execute restore and receive preRestoreSnapshot for one-click undo.
    const restored = await app.request('/api/backup/restore', {
      method: 'POST',
      headers,
      body: JSON.stringify({ confirm: true, backup: emptyIncoming }),
    });
    expect(restored.status).toBe(200);
    const restoredBody = await restored.json() as { undoAvailable: boolean; preRestoreSnapshot: Backup; diff: { totalRemoved: number } };
    expect(restoredBody.undoAvailable).toBe(true);
    expect(restoredBody.preRestoreSnapshot.goals?.length).toBe(1);
    expect(restoredBody.diff.totalRemoved).toBe(1);

    // Confirm goal is gone after restore.
    const afterRestore = await (await app.request('/api/backup', { headers })).json() as Backup;
    expect(afterRestore.goals?.length).toBe(0);

    // One-click undo using preRestoreSnapshot restores the original goal.
    const undone = await app.request('/api/backup/restore', {
      method: 'POST',
      headers,
      body: JSON.stringify({ confirm: true, backup: restoredBody.preRestoreSnapshot }),
    });
    expect(undone.status).toBe(200);
    const afterUndo = await (await app.request('/api/backup', { headers })).json() as Backup;
    expect(afterUndo.goals?.length).toBe(1);
  });
});
