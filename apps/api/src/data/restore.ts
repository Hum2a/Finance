import { assertIncomeBackup, restoreIncome } from './income-restore';
import { assertBillsBackup, saveBills, restoreBills } from './bills-restore';
import { categories, goals } from '@finance/db';
import { loadGoals } from '../planning/routes';
import {
  accounts,
  balanceSnapshots,
  contributions,
  creditBalanceSnapshots,
  creditCards,
  creditEntries,
  creditStatements,
  providers,
  rateHistory,
  referenceRates,
  userSettings,
  type FinanceAuthDb,
} from '@finance/db';
import { categorySchema, transactionSchema, pennyChallengeEligible, type Backup } from '@finance/shared';
import { eq } from 'drizzle-orm';
import { HttpError } from '../savings/http';
import { assertPlanningBackup, restorePlanning, savePlanning } from './planning-restore';
import { assertSpendingBackup, restoreSpending, saveSpending } from './spending-restore';

export function assertBackupGraph(backup: Backup): void {
  const providerIds = uniqueIds(
    backup.providers.map((row) => row.id),
    'provider'
  );
  const accountIds = uniqueIds(
    backup.accounts.map((row) => row.id),
    'account'
  );
  uniqueIds(
    backup.balanceSnapshots.map((row) => row.id),
    'balance'
  );
  uniqueIds(
    backup.rateHistory.map((row) => row.id),
    'rate'
  );
  uniqueIds(
    backup.contributions.map((row) => row.id),
    'contribution'
  );
  const days = new Set<string>();
  for (const account of backup.accounts) {
    if (account.pennyChallenge && (account.pennyChallenge.startOn < account.openedOn ||
      (account.pennyChallenge.enabled && account.status === 'active' && !account.archivedAt && !pennyChallengeEligible(account))))
      throw new HttpError(400, 'Daily challenge requires a manual non-ISA cash account and a valid start date.');
    if (!providerIds.has(account.providerId))
      throw new HttpError(400, 'Account provider is missing');
    if (account.rolledIntoAccountId && !accountIds.has(account.rolledIntoAccountId))
      throw new HttpError(400, 'Rollover account is missing');
  }
  for (const snapshot of backup.balanceSnapshots) {
    if (!accountIds.has(snapshot.accountId)) throw new HttpError(400, 'Balance account is missing');
    const key = `${snapshot.accountId}:${snapshot.recordedOn}`;
    if (days.has(key)) throw new HttpError(400, 'Duplicate balance day');
    days.add(key);
  }
  for (const rate of backup.rateHistory) {
    if (!accountIds.has(rate.accountId)) throw new HttpError(400, 'Rate account is missing');
  }
  for (const contribution of backup.contributions) {
    if (!accountIds.has(contribution.accountId))
      throw new HttpError(400, 'Contribution account is missing');
    if (contribution.kind === 'government_bonus' && !backup.accounts.some((a) => a.id === contribution.accountId && a.isIsa && a.isaType === 'lifetime'))
      throw new HttpError(400, 'Government bonus account must be a Lifetime ISA');
  }
  const transfers = new Map<string, Backup['contributions']>();
  for (const entry of backup.contributions) {
    if (entry.transferId)
      transfers.set(entry.transferId, [...(transfers.get(entry.transferId) ?? []), entry]);
  }
  for (const pair of transfers.values()) {
    const sent = pair.find((entry) => entry.amountPence < 0);
    const received = pair.find((entry) => entry.amountPence > 0);
    if (
      pair.length !== 2 ||
      !sent ||
      !received ||
      sent.accountId === received.accountId ||
      sent.amountPence + received.amountPence !== 0 ||
      sent.contributedOn > received.contributedOn ||
      sent.isPlanned !== received.isPlanned ||
      !sent.affectsBalance ||
      !received.affectsBalance
    )
      throw new HttpError(
        400,
        'A linked transfer must contain matching outgoing and incoming payments.'
      );
  }
  uniqueIds(
    (backup.referenceRates ?? []).map((row) => row.id),
    'reference rate'
  );
  const referenceDays = new Set<string>();
  for (const rate of backup.referenceRates ?? []) {
    const key = `${rate.kind}:${rate.effectiveFrom}`;
    if (referenceDays.has(key)) throw new HttpError(400, 'Duplicate reference rate day');
    referenceDays.add(key);
  }
  assertIncomeBackup(backup);
  assertBillsBackup(backup);
  assertPlanningBackup(backup, accountIds);
  assertSpendingBackup(backup, accountIds);
  const cardIds = uniqueIds(
    (backup.creditCards ?? []).map((row) => row.id),
    'credit card'
  );
  const statementIds = uniqueIds(
    (backup.creditStatements ?? []).map((row) => row.id),
    'credit statement'
  );
  uniqueIds(
    (backup.creditEntries ?? []).map((row) => row.id),
    'credit movement'
  );
  if (
    [backup.creditCards, backup.creditEntries, backup.creditStatements].some(
      (rows) => rows !== undefined
    ) &&
    [backup.creditCards, backup.creditEntries, backup.creditStatements].some(
      (rows) => rows === undefined
    )
  )
    throw new HttpError(400, 'Include all three credit-card sections in the backup.');
  const statementDays = new Set<string>();
  for (const statement of backup.creditStatements ?? []) {
    if (!cardIds.has(statement.cardId)) throw new HttpError(400, 'Statement card is missing');
    const key = `${statement.cardId}:${statement.statementOn}`;
    if (statementDays.has(key)) throw new HttpError(400, 'Duplicate credit statement day');
    statementDays.add(key);
  }
  uniqueIds(
    (backup.creditBalanceSnapshots ?? []).map((row) => row.id),
    'credit balance snapshot'
  );
  const snapshotDays = new Set<string>();
  for (const snapshot of backup.creditBalanceSnapshots ?? []) {
    if (!cardIds.has(snapshot.cardId))
      throw new HttpError(400, 'Credit balance snapshot card is missing');
    const key = `${snapshot.cardId}:${snapshot.recordedOn}`;
    if (snapshotDays.has(key)) throw new HttpError(400, 'Duplicate credit balance snapshot day');
    snapshotDays.add(key);
  }
  const linkedCash = new Set<string>();
  const cardTransfers = new Map<string, NonNullable<Backup['creditEntries']>>();
  for (const entry of backup.creditEntries ?? []) {
    if (!cardIds.has(entry.cardId)) throw new HttpError(400, 'Credit movement card is missing');
    if (
      entry.statementId &&
      (!statementIds.has(entry.statementId) ||
        !backup.creditStatements?.some(
          (statement) =>
            statement.id === entry.statementId &&
            statement.cardId === entry.cardId &&
            statement.statementOn < entry.postedOn
        ))
    )
      throw new HttpError(400, 'Credit repayment statement is missing or invalid');
    if (entry.fundingAccountId && !accountIds.has(entry.fundingAccountId))
      throw new HttpError(400, 'Credit repayment cash account is missing');
    if (entry.contributionId) {
      const cash = backup.contributions.find((row) => row.id === entry.contributionId);
      if (
        linkedCash.has(entry.contributionId) ||
        !cash ||
        cash.kind !== 'card_payment' ||
        cash.accountId !== entry.fundingAccountId ||
        cash.amountPence !== entry.amountPence ||
        cash.contributedOn !== entry.debitedOn ||
        !cash.affectsBalance ||
        cash.isPlanned ||
        cash.isaTreatment !== 'none' ||
        entry.kind !== 'payment' ||
        entry.status !== 'posted'
      )
        throw new HttpError(400, 'Linked card repayment does not match its cash movement');
      linkedCash.add(entry.contributionId);
    } else if (entry.fundingAccountId)
      throw new HttpError(400, 'Linked card repayment cash movement is missing');
    if (entry.transferId)
      cardTransfers.set(entry.transferId, [...(cardTransfers.get(entry.transferId) ?? []), entry]);
  }
  if (backup.contributions.some((row) => row.kind === 'card_payment' && !linkedCash.has(row.id)))
    throw new HttpError(400, 'A card repayment has no linked card movement');
  for (const pair of cardTransfers.values()) {
    const sent = pair.filter((row) => row.kind === 'transfer_out');
    const received = pair.filter((row) => row.kind === 'transfer_in');
    const fees = pair.filter((row) => row.kind === 'fee');
    if (
      sent.length !== 1 ||
      received.length !== 1 ||
      fees.length > 1 ||
      pair.length !== 2 + fees.length ||
      sent[0]!.cardId === received[0]!.cardId ||
      sent[0]!.amountPence + received[0]!.amountPence !== 0 ||
      sent[0]!.postedOn > received[0]!.postedOn ||
      pair.some((row) => row.status !== sent[0]!.status) ||
      fees.some(
        (row) => row.cardId !== received[0]!.cardId || row.postedOn !== received[0]!.postedOn
      )
    )
      throw new HttpError(400, 'A card balance transfer is incomplete or inconsistent');
  }
}

function uniqueIds(ids: string[], label: string): Set<string> {
  const set = new Set(ids);
  if (set.size !== ids.length) throw new HttpError(400, `Duplicate ${label} id`);
  return set;
}

function at(value: string | null): Date | null {
  return value == null ? null : new Date(value);
}

/** Replaces the signed-in user's savings rows. Auth tables are left alone. */
export async function replaceUserData(
  db: FinanceAuthDb,
  userId: string,
  backup: Backup
): Promise<void> {
  assertBackupGraph(backup);
  await db.transaction(async (tx) => {
    const [priorSettings] = await tx.select().from(userSettings).where(eq(userSettings.userId, userId));
    if (!backup.creditCards) {
      const current = await tx
        .select({ id: creditCards.id })
        .from(creditCards)
        .where(eq(creditCards.userId, userId))
        .limit(1);
      if (current.length)
        throw new HttpError(
          409,
          'This backup predates credit cards. Restore a full backup that includes card history.'
        );
    }
    // Backups from before reference rates leave the current rates in place.
    if (backup.referenceRates) {
      await tx.delete(referenceRates).where(eq(referenceRates.userId, userId));
      if (backup.referenceRates.length > 0)
        await tx
          .insert(referenceRates)
          .values(backup.referenceRates.map((row) => ({ ...row, userId })));
    }
    const planning = await savePlanning(tx, userId);
    const spending = await saveSpending(tx, userId);
    const retainedCategories = await tx.select().from(categories).where(eq(categories.userId, userId));
    const retainedGoals = await loadGoals(tx, userId, true);
    const savedBills = await saveBills(tx, userId);
    await tx.delete(creditEntries).where(eq(creditEntries.userId, userId));
    await tx.delete(creditStatements).where(eq(creditStatements.userId, userId));
    await tx.delete(creditBalanceSnapshots).where(eq(creditBalanceSnapshots.userId, userId));
    await tx.delete(creditCards).where(eq(creditCards.userId, userId));
    await tx.delete(contributions).where(eq(contributions.userId, userId));
    await tx.delete(rateHistory).where(eq(rateHistory.userId, userId));
    await tx.delete(balanceSnapshots).where(eq(balanceSnapshots.userId, userId));
    await tx.delete(accounts).where(eq(accounts.userId, userId));
    await tx.delete(providers).where(eq(providers.userId, userId));
    if (backup.providers.length > 0) {
      await tx.insert(providers).values(
        backup.providers.map((row) => ({
          id: row.id,
          userId,
          name: row.name,
          colour: row.colour,
          notes: row.notes,
          licenceGroup: row.licenceGroup,
          archivedAt: at(row.archivedAt),
        }))
      );
    }
    if (backup.accounts.length > 0) {
      await tx.insert(accounts).values(
        backup.accounts.map((row) => ({
          id: row.id,
          userId,
          providerId: row.providerId,
          name: row.name,
          type: row.type,
          isIsa: row.isIsa,
          isaType: row.isaType,
          isFlexibleIsa: row.isFlexibleIsa,
          openedOn: row.openedOn,
          interestPayment: row.interestPayment,
          maturesOn: row.maturesOn,
          noticeDays: row.noticeDays,
          monthlyLimitPence: row.monthlyLimitPence,
          depositDay: row.depositDay,
          status: row.status,
          source: row.source,
          externalId: row.externalId,
          rolledIntoAccountId: row.rolledIntoAccountId,
          staleAfterDays: row.staleAfterDays,
          aprBps: row.aprBps,
          monthlyPaymentPence: row.monthlyPaymentPence,
          endsOn: row.endsOn,
          pennyChallenge: row.pennyChallenge ?? null,
          sortOrder: row.sortOrder,
          notes: row.notes,
          createdAt: new Date(row.createdAt),
          archivedAt: at(row.archivedAt),
        }))
      );
    }
    if (backup.balanceSnapshots.length > 0) {
      await tx.insert(balanceSnapshots).values(
        backup.balanceSnapshots.map((row) => ({
          id: row.id,
          userId,
          accountId: row.accountId,
          balancePence: row.balancePence,
          recordedOn: row.recordedOn,
          note: row.note,
          createdAt: new Date(row.createdAt),
        }))
      );
    }
    if (backup.rateHistory.length > 0) {
      await tx.insert(rateHistory).values(
        backup.rateHistory.map((row) => ({
          id: row.id,
          userId,
          accountId: row.accountId,
          aerBps: row.aerBps,
          effectiveFrom: row.effectiveFrom,
          isBonus: row.isBonus,
          bonusEndsOn: row.bonusEndsOn,
        }))
      );
    }
    if (backup.contributions.length > 0) {
      await tx.insert(contributions).values(
        backup.contributions.map((row) => ({
          id: row.id,
          userId,
          accountId: row.accountId,
          amountPence: row.amountPence,
          contributedOn: row.contributedOn,
          taxYear: row.taxYear,
          bonusForTaxYear: row.bonusForTaxYear ?? null,
          isIsaSubscription: row.isIsaSubscription,
          note: row.note,
          kind: row.kind,
          affectsBalance: row.affectsBalance,
          isPlanned: row.isPlanned,
          transferId: row.transferId,
          isaTreatment: row.isaTreatment,
        }))
      );
    }
    if (backup.creditCards?.length)
      await tx
        .insert(creditCards)
        .values(
          backup.creditCards.map((row) => ({
            ...row,
            userId,
            createdAt: new Date(row.createdAt),
            archivedAt: at(row.archivedAt),
            lastSyncedAt: at(row.lastSyncedAt ?? null),
            connectionCheckedAt: at(row.connectionCheckedAt ?? null),
          }))
        );
    if (backup.creditBalanceSnapshots?.length)
      await tx
        .insert(creditBalanceSnapshots)
        .values(
          backup.creditBalanceSnapshots.map((row) => ({
            ...row,
            userId,
            createdAt: new Date(row.createdAt),
          }))
        );
    if (backup.creditStatements?.length)
      await tx
        .insert(creditStatements)
        .values(
          backup.creditStatements.map((row) => ({
            ...row,
            userId,
            createdAt: new Date(row.createdAt),
          }))
        );
    if (backup.creditEntries?.length)
      await tx
        .insert(creditEntries)
        .values(
          backup.creditEntries.map((row) => ({
            ...row,
            userId,
            createdAt: new Date(row.createdAt),
          }))
        );
    const restoredAccounts = new Set(backup.accounts.map((row) => row.id));
    await restorePlanning(tx, userId, backup, planning, restoredAccounts);
    await restoreSpending(tx, userId, backup, spending, restoredAccounts);
    await restoreBills(tx, userId, backup, savedBills, { categories: retainedCategories.map((r) => categorySchema.parse(r)), transactions: spending.filter((r) => restoredAccounts.has(r.accountId)).map((r) => transactionSchema.parse(r)), goals: retainedGoals });
    await restoreIncome(tx, userId, backup);
    const candidatePot = backup.userSettings?.taxPotAccountId !== undefined ? backup.userSettings.taxPotAccountId : priorSettings?.taxPotAccountId;
    const taxPotAccountId = candidatePot && restoredAccounts.has(candidatePot) ? candidatePot : null;
    if (priorSettings || backup.userSettings) await tx.insert(userSettings).values({ userId, taxPotAccountId }).onConflictDoUpdate({ target: userSettings.userId, set: { taxPotAccountId } });
    if (backup.userSettings) {
      const settings = backup.userSettings;
      await tx.insert(userSettings).values({ userId, ...settings }).onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          ...(settings.previousYearLiabilityPenceByYear !== undefined ? { previousYearLiabilityPenceByYear: settings.previousYearLiabilityPenceByYear } : {}),
          ...(settings.taxCollectedAtSourcePenceByYear !== undefined ? { taxCollectedAtSourcePenceByYear: settings.taxCollectedAtSourcePenceByYear } : {}),
          ...(settings.mtdQualifyingIncomePenceByYear !== undefined ? { mtdQualifyingIncomePenceByYear: settings.mtdQualifyingIncomePenceByYear } : {}),
          ...(settings.salaryGrossPenceByYear !== undefined ? { salaryGrossPenceByYear: settings.salaryGrossPenceByYear } : {}),
          ...(settings.salaryPayePenceByYear !== undefined ? { salaryPayePenceByYear: settings.salaryPayePenceByYear } : {}),
          ...(settings.salaryEntryByYear !== undefined ? { salaryEntryByYear: settings.salaryEntryByYear } : {}),
          ...(settings.salaryRecordModeByYear !== undefined ? { salaryRecordModeByYear: settings.salaryRecordModeByYear } : {}),
          taxBandByYear: settings.taxBandByYear, otherIncomePenceByYear: settings.otherIncomePenceByYear,
          ...(settings.dateOfBirth !== undefined ? { dateOfBirth: settings.dateOfBirth } : {}) },
      });
    }
  });
}
