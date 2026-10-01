export function toCsv(columns: readonly string[], rows: Record<string, unknown>[]): string {
  const lines = [columns.map(escapeCell).join(',')];
  for (const row of rows) {
    lines.push(columns.map((column) => escapeCell(cell(row[column]))).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function cell(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function escapeCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

export const PROVIDER_COLUMNS = ['id', 'userId', 'name', 'colour', 'notes', 'archivedAt'] as const;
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
  'maturesOn',
  'noticeDays',
  'monthlyLimitPence',
  'depositDay',
  'status',
  'source',
  'externalId',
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
  'kind',
  'affectsBalance',
  'isPlanned',
  'transferId',
  'isaTreatment',
  'note',
] as const;
export const AUDIT_COLUMNS = ['id', 'userId', 'action', 'entity', 'entityId', 'detail', 'ip', 'createdAt'] as const;
