/**
 * Replaces savings rows for one user with fake accounts.
 * Default user id is `seed-user` (email seed@finance.local).
 * Set SEED_USER_ID to attach the rows to an existing user; that user's
 * providers, accounts, balances, rates, and contributions are deleted first.
 *
 * Money is integer pence. AER is integer basis points (5.25% = 525).
 * Tax years come from ukTaxYear (6 April, Europe/London).
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { ukTaxYear } from '../shared/src/tax-year.ts';
import { createAuthDb } from './src/index.ts';
import { user } from './src/schema/auth.ts';
import {
  accounts,
  balanceSnapshots,
  contributions,
  providers,
  rateHistory,
} from './src/schema/savings.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

loadEnvFile(resolve(root, '.env'));
loadEnvFile(resolve(root, 'apps/api/.dev.vars'));

const userId = process.env.SEED_USER_ID ?? 'seed-user';
const recordedOn = '2026-09-30';

const providerRows = [
  { id: 'prov-chase', name: 'Chase', colour: '#005EB8', notes: null },
  { id: 'prov-nationwide', name: 'Nationwide', colour: '#011638', notes: null },
  { id: 'prov-t212', name: 'Trading 212', colour: '#00A878', notes: null },
  { id: 'prov-coventry', name: 'Coventry Building Society', colour: '#5C2D91', notes: null },
  { id: 'prov-skipton', name: 'Skipton Building Society', colour: '#E4002B', notes: null },
  { id: 'prov-paragon', name: 'Paragon', colour: '#002855', notes: null },
  { id: 'prov-monzo', name: 'Monzo', colour: '#FF4F40', notes: null },
];

const accountRows = [
  {
    id: 'acct-chase-saver',
    providerId: 'prov-chase',
    name: 'Chase Saver',
    type: 'easy_access' as const,
    isIsa: false,
    isaType: null,
    isFlexibleIsa: false,
    openedOn: '2024-03-18',
    maturesOn: null,
    noticeDays: null,
    monthlyLimitPence: null,
    depositDay: null,
    notes: null,
    sortOrder: 0,
    balancePence: 842050,
    rates: [
      { aerBps: 450, effectiveFrom: '2024-03-18', isBonus: false, bonusEndsOn: null },
      { aerBps: 410, effectiveFrom: '2026-02-01', isBonus: false, bonusEndsOn: null },
    ],
  },
  {
    id: 'acct-nationwide-flex',
    providerId: 'prov-nationwide',
    name: 'Flex Regular Saver',
    type: 'regular_saver' as const,
    isIsa: false,
    isaType: null,
    isFlexibleIsa: false,
    openedOn: '2025-05-01',
    maturesOn: null,
    noticeDays: null,
    monthlyLimitPence: 25000,
    depositDay: 1,
    notes: '£250 a month. Bonus rate for 12 months.',
    sortOrder: 1,
    balancePence: 425000,
    rates: [
      {
        aerBps: 650,
        effectiveFrom: '2025-05-01',
        isBonus: true,
        bonusEndsOn: '2026-05-01',
      },
    ],
  },
  {
    id: 'acct-t212-cash-isa',
    providerId: 'prov-t212',
    name: 'Cash ISA',
    type: 'cash_isa' as const,
    isIsa: true,
    isaType: 'cash' as const,
    isFlexibleIsa: true,
    openedOn: '2025-04-06',
    maturesOn: null,
    noticeDays: null,
    monthlyLimitPence: null,
    depositDay: null,
    notes: 'Flexible cash ISA.',
    sortOrder: 2,
    balancePence: 1542050,
    rates: [{ aerBps: 475, effectiveFrom: '2025-04-06', isBonus: false, bonusEndsOn: null }],
  },
  {
    id: 'acct-coventry-fixed-isa',
    providerId: 'prov-coventry',
    name: '1 Year Fixed ISA',
    type: 'fixed_term' as const,
    isIsa: true,
    isaType: 'cash' as const,
    isFlexibleIsa: false,
    openedOn: '2026-04-06',
    maturesOn: '2027-04-06',
    noticeDays: null,
    monthlyLimitPence: null,
    depositDay: null,
    notes: null,
    sortOrder: 3,
    balancePence: 800000,
    rates: [{ aerBps: 430, effectiveFrom: '2026-04-06', isBonus: false, bonusEndsOn: null }],
  },
  {
    id: 'acct-skipton-lisa',
    providerId: 'prov-skipton',
    name: 'Lifetime ISA',
    type: 'lifetime_isa' as const,
    isIsa: true,
    isaType: 'lifetime' as const,
    isFlexibleIsa: false,
    openedOn: '2022-06-15',
    maturesOn: null,
    noticeDays: null,
    monthlyLimitPence: null,
    depositDay: null,
    notes: null,
    sortOrder: 4,
    balancePence: 1645000,
    rates: [{ aerBps: 325, effectiveFrom: '2022-06-15', isBonus: false, bonusEndsOn: null }],
  },
  {
    id: 'acct-t212-ss-isa',
    providerId: 'prov-t212',
    name: 'Stocks & Shares ISA',
    type: 'stocks_shares_isa' as const,
    isIsa: true,
    isaType: 'stocks_shares' as const,
    isFlexibleIsa: false,
    openedOn: '2024-11-01',
    maturesOn: null,
    noticeDays: null,
    monthlyLimitPence: null,
    depositDay: null,
    notes: 'Balance is the latest valuation in pence.',
    sortOrder: 5,
    balancePence: 2378900,
    rates: [{ aerBps: 0, effectiveFrom: '2024-11-01', isBonus: false, bonusEndsOn: null }],
  },
  {
    id: 'acct-paragon-notice',
    providerId: 'prov-paragon',
    name: '120 Day Notice',
    type: 'notice' as const,
    isIsa: false,
    isaType: null,
    isFlexibleIsa: false,
    openedOn: '2023-09-01',
    maturesOn: null,
    noticeDays: 120,
    monthlyLimitPence: null,
    depositDay: null,
    notes: null,
    sortOrder: 6,
    balancePence: 2500000,
    rates: [{ aerBps: 460, effectiveFrom: '2023-09-01', isBonus: false, bonusEndsOn: null }],
  },
  {
    id: 'acct-monzo-current',
    providerId: 'prov-monzo',
    name: 'Current Account',
    type: 'current_account' as const,
    isIsa: false,
    isaType: null,
    isFlexibleIsa: false,
    openedOn: '2021-08-20',
    maturesOn: null,
    noticeDays: null,
    monthlyLimitPence: null,
    depositDay: null,
    notes: null,
    sortOrder: 7,
    balancePence: 31842,
    rates: [{ aerBps: 0, effectiveFrom: '2021-08-20', isBonus: false, bonusEndsOn: null }],
  },
];

const contributionInputs = [
  {
    id: 'contrib-flex-2026-04-01',
    accountId: 'acct-nationwide-flex',
    amountPence: 25000,
    contributedOn: '2026-04-01',
    isIsaSubscription: false,
    note: 'Monthly regular saver, still in 2025/26',
  },
  {
    id: 'contrib-flex-2026-05-01',
    accountId: 'acct-nationwide-flex',
    amountPence: 25000,
    contributedOn: '2026-05-01',
    isIsaSubscription: false,
    note: null,
  },
  {
    id: 'contrib-t212-cash-2026-04-06',
    accountId: 'acct-t212-cash-isa',
    amountPence: 1000000,
    contributedOn: '2026-04-06',
    isIsaSubscription: true,
    note: null,
  },
  {
    id: 'contrib-coventry-2026-04-06',
    accountId: 'acct-coventry-fixed-isa',
    amountPence: 800000,
    contributedOn: '2026-04-06',
    isIsaSubscription: true,
    note: null,
  },
  {
    id: 'contrib-lisa-2026-04-10',
    accountId: 'acct-skipton-lisa',
    amountPence: 400000,
    contributedOn: '2026-04-10',
    isIsaSubscription: true,
    note: 'Lifetime ISA annual subscription',
  },
  {
    id: 'contrib-ss-2026-05-01',
    accountId: 'acct-t212-ss-isa',
    amountPence: 200000,
    contributedOn: '2026-05-01',
    isIsaSubscription: true,
    note: null,
  },
];

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required. Put it in .env or apps/api/.dev.vars.');
  }

  const { db, setContext, end } = await createAuthDb(connectionString);
  console.log(`Replacing savings rows for user ${userId}`);

  try {
    await setContext({ userId, loginEmail: 'seed@finance.local' });
    await db.transaction(async (tx) => {
      const now = new Date();
      await tx
        .insert(user)
        .values({
          id: userId,
          name: 'Seed',
          email: 'seed@finance.local',
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();

      await tx.delete(contributions).where(eq(contributions.userId, userId));
      await tx.delete(rateHistory).where(eq(rateHistory.userId, userId));
      await tx.delete(balanceSnapshots).where(eq(balanceSnapshots.userId, userId));
      await tx.delete(accounts).where(eq(accounts.userId, userId));
      await tx.delete(providers).where(eq(providers.userId, userId));

      await tx.insert(providers).values(providerRows.map((row) => ({ ...row, userId })));

      await tx.insert(accounts).values(
        accountRows.map((row) => ({
          id: row.id,
          userId,
          providerId: row.providerId,
          name: row.name,
          type: row.type,
          isIsa: row.isIsa,
          isaType: row.isaType,
          isFlexibleIsa: row.isFlexibleIsa,
          openedOn: row.openedOn,
          maturesOn: row.maturesOn,
          noticeDays: row.noticeDays,
          monthlyLimitPence: row.monthlyLimitPence,
          depositDay: row.depositDay,
          status: 'active' as const,
          source: 'manual' as const,
          externalId: null,
          sortOrder: row.sortOrder,
          notes: row.notes,
        })),
      );

      await tx.insert(balanceSnapshots).values(
        accountRows.map((row) => ({
          id: `snap-${row.id}-${recordedOn}`,
          userId,
          accountId: row.id,
          balancePence: row.balancePence,
          recordedOn,
          note: null,
        })),
      );

      await tx.insert(rateHistory).values(
        accountRows.flatMap((row) =>
          row.rates.map((rate) => ({
            id: `rate-${row.id}-${rate.effectiveFrom}`,
            userId,
            accountId: row.id,
            aerBps: rate.aerBps,
            effectiveFrom: rate.effectiveFrom,
            isBonus: rate.isBonus,
            bonusEndsOn: rate.bonusEndsOn,
          })),
        ),
      );

      await tx.insert(contributions).values(
        contributionInputs.map((row) => ({
          ...row,
          userId,
          taxYear: ukTaxYear(row.contributedOn),
        })),
      );
    });
  } finally {
    await end();
  }

  console.log(`Seeded ${accountRows.length} accounts`);
}

function loadEnvFile(path: string) {
  if (!existsSync(path)) {
    return;
  }
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const separator = trimmed.indexOf('=');
    if (separator === -1) {
      continue;
    }
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

main().catch((error: unknown) => {
  console.error(safeMessage(error));
  process.exitCode = 1;
});

function safeMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Seed failed';
  return message.replace(/postgres(?:ql)?:\/\/\S+/gi, 'postgresql://[redacted]');
}
