import type { accounts, balanceSnapshots, contributions, providers, rateHistory } from '@finance/db';
import { contributionSchema, pennyChallengeSchema } from '@finance/shared';

type ProviderRow = typeof providers.$inferSelect;
type AccountRow = typeof accounts.$inferSelect;
type SnapshotRow = typeof balanceSnapshots.$inferSelect;
type RateRow = typeof rateHistory.$inferSelect;
type ContributionRow = typeof contributions.$inferSelect;

export function providerJson(row: ProviderRow) {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    colour: row.colour,
    notes: row.notes,
    licenceGroup: row.licenceGroup,
    archivedAt: timestamp(row.archivedAt),
  };
}

export function accountJson(row: AccountRow) {
  return {
    id: row.id,
    userId: row.userId,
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
    fundingAccountId: row.fundingAccountId,
    status: row.status,
    source: row.source,
    externalId: row.externalId,
    syncSource: row.syncSource as 'emma' | 'enable_banking' | 'manual' | 'api' | null,
    lastSyncedAt: timestamp(row.lastSyncedAt),
    connectionStatus: row.connectionStatus as 'working' | 'bank_down' | 'needs_renewal' | 'manual',
    connectionCheckedAt: timestamp(row.connectionCheckedAt),
    rolledIntoAccountId: row.rolledIntoAccountId,
    staleAfterDays: row.staleAfterDays,
    aprBps: row.aprBps,
    monthlyPaymentPence: row.monthlyPaymentPence,
    endsOn: row.endsOn,
    pennyChallenge: row.pennyChallenge == null ? null : pennyChallengeSchema.parse(row.pennyChallenge),
    sortOrder: row.sortOrder,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    archivedAt: timestamp(row.archivedAt),
  };
}

export function accountWrite(row: AccountRow) {
  const json = accountJson(row);
  return {
    providerId: json.providerId,
    name: json.name,
    type: json.type,
    isIsa: json.isIsa,
    isaType: json.isaType,
    isFlexibleIsa: json.isFlexibleIsa,
    openedOn: json.openedOn,
    interestPayment: json.interestPayment,
    maturesOn: json.maturesOn,
    noticeDays: json.noticeDays,
    monthlyLimitPence: json.monthlyLimitPence,
    depositDay: json.depositDay,
    fundingAccountId: json.fundingAccountId,
    status: json.status,
    source: json.source,
    externalId: json.externalId,
    syncSource: json.syncSource,
    lastSyncedAt: json.lastSyncedAt,
    connectionStatus: json.connectionStatus,
    connectionCheckedAt: json.connectionCheckedAt,
    rolledIntoAccountId: json.rolledIntoAccountId,
    staleAfterDays: json.staleAfterDays,
    aprBps: json.aprBps,
    monthlyPaymentPence: json.monthlyPaymentPence,
    endsOn: json.endsOn,
    sortOrder: json.sortOrder,
    notes: json.notes,
    archivedAt: json.archivedAt,
  };
}

export function snapshotJson(row: SnapshotRow) {
  return {
    id: row.id,
    userId: row.userId,
    accountId: row.accountId,
    balancePence: row.balancePence,
    recordedOn: row.recordedOn,
    source: row.source,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

export function rateJson(row: RateRow) {
  return {
    id: row.id,
    userId: row.userId,
    accountId: row.accountId,
    aerBps: row.aerBps,
    effectiveFrom: row.effectiveFrom,
    isBonus: row.isBonus,
    bonusEndsOn: row.bonusEndsOn,
  };
}

export function rateWrite(row: RateRow) {
  const json = rateJson(row);
  return {
    accountId: json.accountId,
    aerBps: json.aerBps,
    effectiveFrom: json.effectiveFrom,
    isBonus: json.isBonus,
    bonusEndsOn: json.bonusEndsOn,
  };
}

export function contributionJson(row: ContributionRow) {
  return contributionSchema.parse({
    id: row.id,
    userId: row.userId,
    accountId: row.accountId,
    amountPence: row.amountPence,
    contributedOn: row.contributedOn,
    taxYear: row.taxYear,
    bonusForTaxYear: row.bonusForTaxYear,
    isIsaSubscription: row.isIsaSubscription,
    note: row.note,
    kind: row.kind,
    affectsBalance: row.affectsBalance,
    isPlanned: row.isPlanned,
    transferId: row.transferId,
    isaTreatment: row.isaTreatment,
  });
}

export function contributionWrite(row: ContributionRow) {
  const json = contributionJson(row);
  return {
    accountId: json.accountId,
    amountPence: json.amountPence,
    contributedOn: json.contributedOn,
    taxYear: json.taxYear,
    bonusForTaxYear: json.bonusForTaxYear ?? null,
    isIsaSubscription: json.isIsaSubscription,
    note: json.note,
    kind: json.kind,
    affectsBalance: json.affectsBalance,
    isPlanned: json.isPlanned,
    transferId: json.transferId,
    isaTreatment: json.isaTreatment,
  };
}

export function asDate(value: string | null): Date | null {
  return value ? new Date(value) : null;
}

function timestamp(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}
