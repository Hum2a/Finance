import { PGlite } from '@electric-sql/pglite';
import { accounts, referenceRates, schema, transactions, user } from '@finance/db';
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
    creditBalanceSnapshots: [],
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

  it('restores reference rates from version 2 and keeps them for a version 1 backup', async () => {
    const backup: Backup = {
      ...accountBackup('Saver'),
      version: 2,
      referenceRates: [
        { id: 'base', userId: 'someone-else', kind: 'boe_base', rateBps: 375, effectiveFrom: '2026-08-07' },
        {
          id: 'easy',
          userId: 'someone-else',
          kind: 'benchmark_easy_access',
          rateBps: 455,
          effectiveFrom: '2026-09-20',
        },
      ],
    };
    await replaceUserData(db as never, 'user-1', backup);
    const saved = await db.select().from(referenceRates).where(eq(referenceRates.userId, 'user-1'));
    expect(saved.map((row) => [row.kind, row.rateBps]).sort()).toEqual([
      ['benchmark_easy_access', 455],
      ['boe_base', 375],
    ]);

    await replaceUserData(db as never, 'user-1', accountBackup('Saver'));
    const kept = await db.select().from(referenceRates).where(eq(referenceRates.userId, 'user-1'));
    expect(kept).toHaveLength(2);

    const duplicate: Backup = { ...backup, referenceRates: [backup.referenceRates![0]!, { ...backup.referenceRates![0]!, id: 'again' }] };
    expect(() => assertBackupGraph(duplicate)).toThrow('Duplicate reference rate day');
  });

  it('keeps transactions through an older backup and replaces them from a full one', async () => {
    await replaceUserData(db as never, 'user-1', accountBackup('Saver'));
    await db.insert(transactions).values({
      id: 't1',
      userId: 'user-1',
      accountId: 'account-1',
      postedOn: '2026-09-01',
      amountPence: -425,
      description: 'Pret',
      source: 'manual',
    });
    await replaceUserData(db as never, 'user-1', accountBackup('Saver'));
    expect((await db.select().from(transactions)).map((row) => row.id)).toEqual(['t1']);

    const full: Backup = {
      ...accountBackup('Saver'),
      version: 2,
      categories: [{ id: 'c1', userId: 'x', name: 'Groceries', colour: '#0f0', parentId: null, kind: 'spending' }],
      categoryRules: [],
      budgets: [{ id: 'b1', userId: 'x', categoryId: 'c1', month: '2026-09', amountPence: 20_000 }],
      imports: [],
      importPresets: [],
      transactions: [
        {
          id: 't2',
          userId: 'x',
          accountId: 'account-1',
          postedOn: '2026-09-02',
          amountPence: -5_610,
          description: 'Tesco',
          merchant: 'Tesco',
          categoryId: 'c1',
          source: 'emma_csv',
          externalRef: null,
          importId: null,
          contributionId: null,
          notes: null,
        },
      ],
    };
    await replaceUserData(db as never, 'user-1', full);
    const rows = await db.select().from(transactions);
    expect(rows.map((row) => [row.id, row.userId, row.categoryId])).toEqual([['t2', 'user-1', 'c1']]);
    expect(() => assertBackupGraph({ ...full, budgets: undefined })).toThrow('every spending section');
  });
});
