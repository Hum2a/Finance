import { accounts, contributions, latestBalancesForUser, upsertBalanceSnapshot, type FinanceAuthDb } from '@finance/db';
import { addCalendarDays, pennyChallengeCatchUp, pennyChallengeEligible, pennyChallengeSchema, pennyChallengeSummary, ukTaxYear, type PennyChallenge, type PennyChallengeConfig } from '@finance/shared';
import { and, asc, eq, isNotNull, isNull, lte } from 'drizzle-orm';
import { recordAudit } from '../audit';
import { HttpError } from '../savings/http';

type Tx = Parameters<Parameters<FinanceAuthDb['transaction']>[0]>[0];
type Account = typeof accounts.$inferSelect;

/** Account row locks serialize configuration and catch-up across concurrent sessions. */
export async function catchUpPennyChallenges(db: FinanceAuthDb, userId: string, today: string) {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(accounts).where(and(
      eq(accounts.userId, userId), eq(accounts.status, 'active'), isNull(accounts.archivedAt), isNotNull(accounts.pennyChallenge),
    )).orderBy(asc(accounts.id)).for('update');
    const updates = [];
    for (const row of rows) {
      if (!pennyChallengeEligible(row)) continue;
      const challenge = pennyChallengeSchema.parse(row.pennyChallenge);
      if (!challenge.enabled) continue;
      const update = await applyChallenge(tx, userId, row, challenge, today);
      if (update.days) updates.push(update);
    }
    return { checkedOn: today, updates };
  });
}

export async function configurePennyChallenge(db: FinanceAuthDb, userId: string, accountId: string, input: PennyChallengeConfig, today: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.id, accountId))).for('update');
    if (!row) throw new HttpError(404, 'Account not found');
    if (row.archivedAt) throw new HttpError(400, 'Restore this account before changing its challenge.');
    if (input.enabled && !pennyChallengeEligible(row)) throw new HttpError(400, 'Choose an active manual cash account outside an ISA.');
    if (input.startOn < row.openedOn) throw new HttpError(400, 'The challenge cannot start before the account opened.');
    const previous = row.pennyChallenge == null ? null : pennyChallengeSchema.parse(row.pennyChallenge);
    if (previous?.processedThrough && previous.processedThrough >= previous.startOn &&
      ['startOn', 'lengthDays', 'incrementPence', 'openingBalancePence'].some((key) =>
        previous[key as keyof PennyChallengeConfig] !== input[key as keyof PennyChallengeConfig])) {
      throw new HttpError(409, 'This challenge has started. Pause it or use a new account for a different challenge; its recorded payments are retained.');
    }
    const challenge: PennyChallenge = { ...input, processedThrough: previous?.processedThrough ?? null };
    if (previous && !previous.processedThrough) challenge.processedThrough = null;
    await tx.update(accounts).set({ pennyChallenge: challenge }).where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)));
    if (input.enabled) await applyChallenge(tx, userId, row, challenge, today);
    await recordAudit(tx as unknown as FinanceAuthDb, { userId, action: 'bulk_update', entity: 'penny_challenge', entityId: accountId, detail: { enabled: input.enabled } });
    const [saved] = await tx.select().from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)));
    if (!saved) throw new Error('Account disappeared');
    return saved;
  });
}

async function applyChallenge(tx: Tx, userId: string, account: Account, challenge: PennyChallenge, today: string) {
  const empty = { accountId: account.id, days: 0, amountPence: 0 };
  const summary = pennyChallengeSummary(challenge, today);
  if (today < challenge.startOn || (challenge.processedThrough && challenge.processedThrough >= summary.endOn)) return empty;
  const statement = (await latestBalancesForUser(tx, userId, today)).find((row) => row.accountId === account.id);
  // A statement already includes that day's deposits. Never overwrite a confirmed balance.
  let checkpoint = challenge.processedThrough ?? addCalendarDays(challenge.startOn, -1);
  if (statement && statement.recordedOn > checkpoint) checkpoint = statement.recordedOn < summary.endOn ? statement.recordedOn : summary.endOn;
  if (!statement) {
    await upsertBalanceSnapshot(tx, { id: crypto.randomUUID(), userId, accountId: account.id,
      recordedOn: addCalendarDays(challenge.startOn, -1), balancePence: challenge.openingBalancePence,
      note: 'Opening balance supplied for the calculated 1p challenge.' });
  }
  const due = pennyChallengeCatchUp(challenge, checkpoint, today);
  const existing = await tx.select().from(contributions).where(and(eq(contributions.userId, userId), eq(contributions.accountId, account.id), lte(contributions.contributedOn, today)));
  const logged = new Set(existing.filter((entry) => entry.kind === 'deposit' && !entry.isPlanned && entry.affectsBalance)
    .map((entry) => `${entry.contributedOn}:${entry.amountPence}`));
  const values = due.filter((entry) => !logged.has(`${entry.date}:${entry.amountPence}`)).map((entry) => ({
    id: `penny:${account.id}:${entry.date}`, userId, accountId: account.id, contributedOn: entry.date,
    amountPence: entry.amountPence, taxYear: ukTaxYear(entry.date), kind: 'deposit' as const,
    affectsBalance: true, isPlanned: false, isIsaSubscription: false, isaTreatment: 'none' as const,
    note: `Calculated 1p challenge, day ${entry.day}. Assumes the daily bank deposit succeeded.`,
  }));
  const inserted = values.length ? await tx.insert(contributions).values(values).onConflictDoNothing().returning() : [];
  const through = today < summary.endOn ? today : summary.endOn;
  await tx.update(accounts).set({ pennyChallenge: { ...challenge, processedThrough: through } }).where(and(eq(accounts.userId, userId), eq(accounts.id, account.id)));
  const amountPence = inserted.reduce((sum, entry) => sum + entry.amountPence, 0);
  if (inserted.length) await recordAudit(tx as unknown as FinanceAuthDb, { userId, action: 'bulk_update', entity: 'penny_challenge', entityId: account.id,
    detail: { count: inserted.length, amountPence, through, method: 'calculated' } });
  return { accountId: account.id, days: inserted.length, amountPence };
}
