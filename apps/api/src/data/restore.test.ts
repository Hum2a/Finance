import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { accounts, schema, user } from '@finance/db';
import type { Backup } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../savings/http';
import { replaceUserData } from './restore';

const sql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/db/migrations/0000_init.sql'),
  'utf8',
).replaceAll('--> statement-breakpoint', '');

async function open() {
  const client = new PGlite();
  await client.exec(sql);
  return drizzle(client, { schema });
}

function accountBackup(name: string): Backup {
  return {
    version: 1,
    providers: [
      {
        id: 'provider-1',
        userId: 'someone-else',
        name: 'E2E Bank',
        colour: '#3b82f6',
        notes: null,
        archivedAt: null,
      },
    ],
    accounts: [
      {
        id: 'account-1',
        userId: 'someone-else',
        providerId: 'provider-1',
        name,
        type: 'easy_access',
        isIsa: false,
        isaType: null,
        isFlexibleIsa: false,
        openedOn: '2026-01-01',
        maturesOn: null,
        noticeDays: null,
        monthlyLimitPence: null,
        depositDay: null,
        status: 'active',
        source: 'manual',
        externalId: null,
        sortOrder: 0,
        notes: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        archivedAt: null,
      },
    ],
    balanceSnapshots: [],
    rateHistory: [],
    contributions: [],
  };
}

describe('replaceUserData', () => {
  let db: Awaited<ReturnType<typeof open>>;

  beforeEach(async () => {
    db = await open();
    await db.insert(user).values({
      id: 'user-1',
      name: 'Owner',
      email: 'owner@humza.website',
      emailVerified: true,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  });

  it('rewrites user id and replaces a later empty backup', async () => {
    await replaceUserData(db as never, 'user-1', accountBackup('Saver'));
    const [row] = await db.select().from(accounts).where(eq(accounts.userId, 'user-1'));
    expect(row?.name).toBe('Saver');
    expect(row?.userId).toBe('user-1');

    await replaceUserData(db as never, 'user-1', {
      version: 1,
      providers: [],
      accounts: [],
      balanceSnapshots: [],
      rateHistory: [],
      contributions: [],
    });
    const left = await db.select().from(accounts).where(eq(accounts.userId, 'user-1'));
    expect(left).toEqual([]);
  });

  it('rejects an account whose provider is missing and keeps the current rows', async () => {
    await replaceUserData(db as never, 'user-1', accountBackup('Saver'));
    const backup = accountBackup('Other');
    backup.accounts[0] = { ...backup.accounts[0]!, providerId: 'missing' };
    await expect(replaceUserData(db as never, 'user-1', backup)).rejects.toBeInstanceOf(HttpError);
    const left = await db.select().from(accounts).where(eq(accounts.userId, 'user-1'));
    expect(left.map((row) => row.name)).toEqual(['Saver']);
  });
});
