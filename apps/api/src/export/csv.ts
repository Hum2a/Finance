export function toCsv(columns: readonly string[], rows: Record<string, unknown>[]): string {
  const lines = [columns.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(columns.map((column) => escapeCell(cell(row[column]))).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function cell(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return /^[=+@\-\t\r]/.test(value) ? `'${value}` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function escapeCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

export const PROVIDER_COLUMNS = ['id', 'userId', 'name', 'colour', 'notes', 'licenceGroup', 'archivedAt'] as const;
export const ACCOUNT_COLUMNS = [
  'id',
  'userId',
  'providerId',
  'name',
  'type',
  'isIsa',
  'isaType',
  'isFlexibleIsa',
  'openedOn',
  'interestPayment',
  'maturesOn',
  'noticeDays',
  'monthlyLimitPence',
  'depositDay',
  'status',
  'source',
  'externalId',
  'rolledIntoAccountId',
  'staleAfterDays',
  'aprBps',
  'monthlyPaymentPence',
  'endsOn',
  'pennyChallenge',
  'sortOrder',
  'notes',
  'createdAt',
  'archivedAt',
] as const;
export const SNAPSHOT_COLUMNS = ['id', 'userId', 'accountId', 'balancePence', 'recordedOn', 'note', 'createdAt'] as const;
export const RATE_COLUMNS = ['id', 'userId', 'accountId', 'aerBps', 'effectiveFrom', 'isBonus', 'bonusEndsOn'] as const;
export const CONTRIBUTION_COLUMNS = [
  'id',
  'userId',
  'accountId',
  'amountPence',
  'contributedOn',
  'taxYear',
  'isIsaSubscription',
  'bonusForTaxYear',
  'kind',
  'affectsBalance',
  'isPlanned',
  'transferId',
  'isaTreatment',
  'note',
] as const;
export const GOAL_COLUMNS = [
  'id',
  'userId',
  'name',
  'targetPence',
  'targetDate',
  'manualPence',
  'accountIds',
  'notes',
  'createdAt',
  'archivedAt',
] as const;
export const FORECAST_SETTINGS_COLUMNS = ['monthlyPence', 'monthlyAccountId', 'destinations'] as const;
export const REFERENCE_RATE_COLUMNS = ['id', 'userId', 'kind', 'rateBps', 'effectiveFrom'] as const;
export const AUDIT_COLUMNS = ['id', 'userId', 'action', 'entity', 'entityId', 'detail', 'ip', 'createdAt'] as const;
export const NOTIFICATION_LOG_COLUMNS = ['userId', 'key', 'sentOn', 'channel'] as const;
