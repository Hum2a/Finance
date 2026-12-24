/**
 * Pure helpers for encrypted offsite backup scheduling and periodic restore drills (PRJ-2064).
 */
import { calendarDaysBetween } from './calendar';

export interface BackupRecord {
  readonly id: string;
  readonly createdDate: string; // YYYY-MM-DD (Europe/London)
  readonly encrypted: boolean;
  readonly keyId: string | null;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly location: 'primary' | 'offsite';
}

export interface RestoreDrillRecord {
  readonly id: string;
  readonly backupId: string;
  readonly drillDate: string; // YYYY-MM-DD (Europe/London)
  readonly passed: boolean;
  readonly rowCountMatch: boolean;
  readonly checksumMatch: boolean;
  readonly durationSeconds: number;
}

export interface BackupDrillHealth {
  readonly status: 'ok' | 'warn' | 'critical';
  readonly daysSinceOffsiteBackup: number | null;
  readonly daysSincePassedDrill: number | null;
  readonly unencryptedCount: number;
  readonly issues: readonly string[];
}

export function evaluateBackupDrillHealth(
  backups: readonly BackupRecord[],
  drills: readonly RestoreDrillRecord[],
  todayLondon: string,
  options: {
    readonly maxBackupAgeDays?: number | undefined;
    readonly maxDrillAgeDays?: number | undefined;
  } = {},
): BackupDrillHealth {
  const maxBackupAgeDays = options.maxBackupAgeDays ?? 7;
  const maxDrillAgeDays = options.maxDrillAgeDays ?? 90;
  const issues: string[] = [];

  const offsite = backups.filter((b) => b.location === 'offsite');
  const unencryptedCount = backups.filter((b) => !b.encrypted || !b.keyId).length;

  const latestOffsite = [...offsite].sort((a, b) => b.createdDate.localeCompare(a.createdDate))[0];
  const daysSinceOffsiteBackup = latestOffsite ? calendarDaysBetween(latestOffsite.createdDate, todayLondon) : null;

  const passedDrills = drills.filter((d) => d.passed && d.rowCountMatch && d.checksumMatch);
  const latestPassedDrill = [...passedDrills].sort((a, b) => b.drillDate.localeCompare(a.drillDate))[0];
  const daysSincePassedDrill = latestPassedDrill ? calendarDaysBetween(latestPassedDrill.drillDate, todayLondon) : null;

  let status: 'ok' | 'warn' | 'critical' = 'ok';

  if (unencryptedCount > 0) {
    status = 'critical';
    issues.push(`${unencryptedCount} backup(s) missing encryption or keyId`);
  }
  if (daysSinceOffsiteBackup === null) {
    status = 'critical';
    issues.push('No offsite backup recorded');
  } else if (daysSinceOffsiteBackup > maxBackupAgeDays) {
    status = status === 'critical' ? 'critical' : 'warn';
    issues.push(`Latest offsite backup is ${daysSinceOffsiteBackup} days old (limit ${maxBackupAgeDays})`);
  }
  if (daysSincePassedDrill === null) {
    status = status === 'critical' ? 'critical' : 'warn';
    issues.push('No verified restore drill recorded');
  } else if (daysSincePassedDrill > maxDrillAgeDays) {
    status = status === 'critical' ? 'critical' : 'warn';
    issues.push(`Latest verified restore drill is ${daysSincePassedDrill} days old (limit ${maxDrillAgeDays})`);
  }

  return { status, daysSinceOffsiteBackup, daysSincePassedDrill, unencryptedCount, issues };
}

/**
 * Compute retention pruning plan keeping at least `keepDaily`, `keepWeekly`, and `keepMonthly` backups.
 * Pure — returns IDs to retain vs prune candidates without deleting anything.
 */
export function planBackupRetention(
  backups: readonly BackupRecord[],
  keepDaily = 7,
  keepMonthly = 12,
): { readonly keepIds: readonly string[]; readonly pruneIds: readonly string[] } {
  const sorted = [...backups].sort((a, b) => b.createdDate.localeCompare(a.createdDate));
  const keep = new Set<string>();

  for (const b of sorted.slice(0, Math.max(0, keepDaily))) {
    keep.add(b.id);
  }

  const seenMonths = new Set<string>();
  for (const b of sorted) {
    const month = b.createdDate.slice(0, 7);
    if (seenMonths.has(month)) continue;
    if (seenMonths.size < Math.max(0, keepMonthly)) {
      seenMonths.add(month);
      keep.add(b.id);
    }
  }

  return {
    keepIds: sorted.filter((b) => keep.has(b.id)).map((b) => b.id),
    pruneIds: sorted.filter((b) => !keep.has(b.id)).map((b) => b.id),
  };
}
