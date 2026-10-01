import { PGlite } from '@electric-sql/pglite';
import { accounts, schema, user } from '@finance/db';
import { contributionSchema, type Backup } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { HttpError } from '../savings/http';
import { assertBackupGraph, replaceUserData } from './restore';
import { migrationSql } from '../../../../scripts/migrations.mjs';

async function open() {
  const client = new PGlite();
  await client.exec(migrationSql());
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
  it('rejects incomplete transfers and preserves the linked fields in a valid backup', async () => {
    const backup = accountBackup('Saver');
    backup.accounts.push({ ...backup.accounts[0]!, id: 'destination', name: 'Destination' });
    const sent = contributionSchema.parse({
      id: 'sent',
      accountId: 'account-1',
      userId: 'someone-else',
      amountPence: -1000,
      contributedOn: '2026-09-01',
      taxYear: '2026/27',
      kind: 'transfer_out',
      transferId: 'linked',
      affectsBalance: true,
      isPlanned: false,
      isIsaSubscription: false,
      note: 'Bank transfer',
    });
    backup.contributions = [sent];
    expect(() => assertBackupGraph(backup)).toThrow('linked transfer');
    const received = contributionSchema.parse({
      ...sent,
      id: 'received',
      accountId: 'destination',
      kind: 'transfer_in',
      amountPence: 1000,
    });
    backup.contributions.push(received);
    expect(() => assertBackupGraph(backup)).not.toThrow();
    await replaceUserData(db as never, 'user-1', backup);
    const saved = await db.query.contributions.findMany();
    expect(saved).toHaveLength(2);
    expect(
      saved.every(
        (entry) => entry.transferId === 'linked' && entry.affectsBalance && !entry.isPlanned
      )
    ).toBe(true);
    backup.contributions[1] = { ...received, amountPence: 999 };
    expect(() => assertBackupGraph(backup)).toThrow('linked transfer');
  });
});
