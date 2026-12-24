import {
  accounts, clients, invoices, businessExpenses, taxPayments, payrollSources, payrollPayments,
  auditEvents,
  balanceSnapshots,
  contributions,
  creditBalanceSnapshots,
  creditCards,
  creditEntries,
  creditStatements,
  providers,
  rateHistory,
  notificationLog,
  referenceRates,
  goals,
  budgets,
  categories,
  categoryRules,
  importPresets,
  imports,
  transactions,
  userSettings,
} from '@finance/db';
import { auditListSchema, backupSchema, restoreRequestSchema } from '@finance/shared';
import { and, count, desc, eq, isNull, or, type SQL } from 'drizzle-orm';
import type { Hono } from 'hono';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import {
  ACCOUNT_COLUMNS,
  AUDIT_COLUMNS,
  NOTIFICATION_LOG_COLUMNS,
  CONTRIBUTION_COLUMNS,
  PROVIDER_COLUMNS,
  RATE_COLUMNS,
  REFERENCE_RATE_COLUMNS,
  GOAL_COLUMNS,
  FORECAST_SETTINGS_COLUMNS,
  SNAPSHOT_COLUMNS,
  toCsv,
} from '../export/csv';
import { zipStore } from '../export/zip';
import { actor, parseInput, readJson, requireFreshSession, write } from '../savings/http';
import {
  accountJson,
  contributionJson,
  providerJson,
  rateJson,
  snapshotJson,
} from '../savings/rows';
import type { ApiEnv } from '../app';
import { assertBackupGraph, replaceUserData } from './restore';
import { diffBackups } from './restore-diff';
import { billsBackup } from '../bills/routes';
import {
  creditBalanceSnapshotJson,
  creditCardJson,
  creditEntryJson,
  creditStatementJson,
} from '../credit/rows';
import { referenceRateJson } from '../reference/routes';
import { loadForecastSettings, loadGoals } from '../planning/routes';
import { budgetJson, categoryJson, importJson, presetJson, ruleJson, transactionJson } from '../spending/routes';

export function registerDataRoutes(app: Hono<ApiEnv>): void {
  app.get('/api/audit', async (c) => {
    const { db, userId } = actor(c);
    const rawLimit = Number(c.req.query('limit') ?? 50);
    const rawOffset = Number(c.req.query('offset') ?? 0);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 50;
    const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;
    const action = c.req.query('action')?.trim() || '';
    const entity = c.req.query('entity')?.trim() || '';
    const conditions: SQL[] = [or(eq(auditEvents.userId, userId), isNull(auditEvents.userId))!];
    if (action) conditions.push(eq(auditEvents.action, action as typeof auditEvents.$inferSelect.action));
    if (entity) conditions.push(eq(auditEvents.entity, entity));
    const whereClause = and(...conditions);
    const [rows, totalRows] = await Promise.all([
      db.select().from(auditEvents).where(whereClause).orderBy(desc(auditEvents.createdAt)).limit(limit).offset(offset),
      db.select({ value: count() }).from(auditEvents).where(whereClause),
    ]);
    const total = Number(totalRows[0]?.value ?? 0);
    const body = auditListSchema.parse({
      events: rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        action: row.action,
        entity: row.entity,
        entityId: row.entityId,
        detail: parseDetail(row.detail),
        ip: row.ip,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      limit,
      offset,
      hasMore: offset + rows.length < total,
    });
    return c.json(body);
  });

  app.get('/api/export/csv', async (c) => {
    const { db, userId } = actor(c);
    const owned = eq(providers.userId, userId);
    const [providerRows, accountRows, snapshotRows, rateRows, contributionRows, auditRows, notificationRows] =
      await Promise.all([
        db.select().from(providers).where(owned),
        db.select().from(accounts).where(eq(accounts.userId, userId)),
        db.select().from(balanceSnapshots).where(eq(balanceSnapshots.userId, userId)),
        db.select().from(rateHistory).where(eq(rateHistory.userId, userId)),
        db.select().from(contributions).where(eq(contributions.userId, userId)),
        db
          .select()
          .from(auditEvents)
          .where(or(eq(auditEvents.userId, userId), isNull(auditEvents.userId))),
        db.select().from(notificationLog).where(eq(notificationLog.userId, userId)),
      ]);
    const files = [
      csvFile('notification_log.csv', NOTIFICATION_LOG_COLUMNS, notificationRows),
      csvFile('providers.csv', PROVIDER_COLUMNS, providerRows.map(providerJson)),
      csvFile('accounts.csv', ACCOUNT_COLUMNS, accountRows.map(accountJson)),
      csvFile('balance_snapshots.csv', SNAPSHOT_COLUMNS, snapshotRows.map(snapshotJson)),
      csvFile('rate_history.csv', RATE_COLUMNS, rateRows.map(rateJson)),
      csvFile('contributions.csv', CONTRIBUTION_COLUMNS, contributionRows.map(contributionJson)),
      csvFile(
        'audit_events.csv',
        AUDIT_COLUMNS,
        auditRows.map((row) => ({
          id: row.id,
          userId: row.userId,
          action: row.action,
          entity: row.entity,
          entityId: row.entityId,
          detail: row.detail,
          ip: row.ip,
          createdAt: row.createdAt.toISOString(),
        }))
      ),
    ];
    const settingsRows = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
    files.push(csvFile('user_settings.csv', ['userId', 'dateOfBirth', 'taxBandByYear', 'otherIncomePenceByYear', 'taxPotAccountId', 'previousYearLiabilityPenceByYear', 'taxCollectedAtSourcePenceByYear', 'mtdQualifyingIncomePenceByYear', 'salaryGrossPenceByYear', 'salaryPayePenceByYear', 'salaryEntryByYear', 'salaryRecordModeByYear'], settingsRows));
    const incomeRows = await incomeBackup(db, userId);
    files.push(csvFile('clients.csv', ['id', 'userId', 'name', 'notes', 'archivedAt'], incomeRows.clients));
    files.push(csvFile('invoices.csv', ['id', 'userId', 'clientId', 'number', 'issuedOn', 'dueOn', 'paidOn', 'amountPence', 'status', 'notes'], incomeRows.invoices));
    files.push(csvFile('business_expenses.csv', ['id', 'userId', 'spentOn', 'amountPence', 'category', 'description'], incomeRows.businessExpenses));
    files.push(csvFile('tax_payments.csv', ['id', 'userId', 'taxYear', 'kind', 'paidOn', 'amountPence'], incomeRows.taxPayments));
    files.push(csvFile('payroll_sources.csv', ['id', 'userId', 'name', 'kind', 'startedOn', 'endedOn', 'schedule', 'payDay', 'usualNetPence', 'usualGrossPence', 'usualPayePence', 'usualTaxCode', 'salaryEstimate', 'archivedAt'], incomeRows.payrollSources));
    files.push(csvFile('payroll_payments.csv', ['id', 'userId', 'sourceId', 'paidOn', 'periodMonth', 'netPence', 'grossPence', 'payePence', 'taxCode', 'amountsEstimated', 'notes'], incomeRows.payrollPayments));
    const cardRows = await db.select().from(creditCards).where(eq(creditCards.userId, userId));
    const entryRows = await db.select().from(creditEntries).where(eq(creditEntries.userId, userId));
    const statementRows = await db
      .select()
      .from(creditStatements)
      .where(eq(creditStatements.userId, userId));
    const creditSnapshotRows = await db
      .select()
      .from(creditBalanceSnapshots)
      .where(eq(creditBalanceSnapshots.userId, userId));
    for (const [name, rows] of [
      ['credit_cards.csv', cardRows.map(creditCardJson)],
      ['credit_entries.csv', entryRows.map(creditEntryJson)],
      ['credit_statements.csv', statementRows.map(creditStatementJson)],
      ['credit_balance_snapshots.csv', creditSnapshotRows.map(creditBalanceSnapshotJson)],
    ] as const) {
      files.push(
        csvFile(name, rows.length ? Object.keys(rows[0]!) : ['id', 'userId', 'cardId'], rows)
      );
    }
    const referenceRows = await db
      .select()
      .from(referenceRates)
      .where(eq(referenceRates.userId, userId));
    files.push(
      csvFile('reference_rates.csv', REFERENCE_RATE_COLUMNS, referenceRows.map(referenceRateJson))
    );
    const goalRows = await loadGoals(db, userId, true);
    files.push(
      csvFile(
        'goals.csv',
        GOAL_COLUMNS,
        goalRows.map((goal) => ({ ...goal, accountIds: goal.accountIds.join(' ') }))
      )
    );
    files.push(csvFile('forecast_settings.csv', FORECAST_SETTINGS_COLUMNS, [await loadForecastSettings(db, userId)]));
    // Transactions can be large; they stream from /api/export/transactions.csv instead.
    const spendingFiles: [string, readonly string[], readonly object[]][] = [
      ['categories.csv', ['id', 'userId', 'name', 'colour', 'parentId', 'kind'], (await db.select().from(categories).where(eq(categories.userId, userId))).map(categoryJson)],
      ['category_rules.csv', ['id', 'userId', 'match', 'pattern', 'field', 'categoryId', 'priority'], (await db.select().from(categoryRules).where(eq(categoryRules.userId, userId))).map(ruleJson)],
      ['budgets.csv', ['id', 'userId', 'categoryId', 'month', 'amountPence'], (await db.select().from(budgets).where(eq(budgets.userId, userId))).map(budgetJson)],
      ['imports.csv', ['id', 'userId', 'filename', 'source', 'rowCount', 'importedCount', 'createdAt'], (await db.select().from(imports).where(eq(imports.userId, userId))).map(importJson)],
      ['import_presets.csv', ['id', 'userId', 'name', 'source', 'mapping'], (await db.select().from(importPresets).where(eq(importPresets.userId, userId))).map(presetJson)],
    ];
    for (const [name, columns, rows] of spendingFiles) files.push(csvFile(name, columns, rows));
    const billRows = await billsBackup(db, userId);
    for (const [name, rows, columns] of [
      ['bills.csv', billRows.bills, ['id', 'userId', 'name', 'type', 'version', 'archivedAt']],
      ['bill_revisions.csv', billRows.billRevisions, ['id', 'userId', 'billId', 'effectiveFrom', 'config']],
      ['bill_occurrences.csv', billRows.billOccurrences, ['id', 'userId', 'billId', 'revisionId', 'ordinal', 'originalOn', 'dueOn', 'amountPence', 'disposition', 'settled', 'note']],
      ['bill_allocations.csv', billRows.billAllocations, ['id', 'userId', 'occurrenceId', 'transactionId', 'creditEntryId', 'amountPence', 'kind']],
      ['bill_attention.csv', billRows.billAttention, ['id', 'userId', 'until', 'dismissed']],
    ] as const) files.push(csvFile(name, columns, rows));
    const zip = zipStore(files);
    const bytes = Uint8Array.from(zip);
    return c.body(bytes, 200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="finance-export.zip"',
    });
  });

  async function buildUserBackup(db: ReturnType<typeof actor>['db'], userId: string) {
    const [providerRows, accountRows, snapshotRows, rateRows, contributionRows] = await Promise.all(
      [
        db.select().from(providers).where(eq(providers.userId, userId)),
        db.select().from(accounts).where(eq(accounts.userId, userId)),
        db.select().from(balanceSnapshots).where(eq(balanceSnapshots.userId, userId)),
        db.select().from(rateHistory).where(eq(rateHistory.userId, userId)),
        db.select().from(contributions).where(eq(contributions.userId, userId)),
      ]
    );
    return backupSchema.parse({
      version: 5,
      ...await billsBackup(db, userId),
      ...await incomeBackup(db, userId),
      userSettings: await savingsTaxBackup(db, userId),
      providers: providerRows.map(providerJson),
      accounts: accountRows.map(accountJson),
      balanceSnapshots: snapshotRows.map(snapshotJson),
      rateHistory: rateRows.map(rateJson),
      contributions: contributionRows.map(contributionJson),
      creditCards: (await db.select().from(creditCards).where(eq(creditCards.userId, userId))).map(
        creditCardJson
      ),
      creditEntries: (
        await db.select().from(creditEntries).where(eq(creditEntries.userId, userId))
      ).map(creditEntryJson),
      creditStatements: (
        await db.select().from(creditStatements).where(eq(creditStatements.userId, userId))
      ).map(creditStatementJson),
      creditBalanceSnapshots: (
        await db
          .select()
          .from(creditBalanceSnapshots)
          .where(eq(creditBalanceSnapshots.userId, userId))
      ).map(creditBalanceSnapshotJson),
      referenceRates: (
        await db.select().from(referenceRates).where(eq(referenceRates.userId, userId))
      ).map(referenceRateJson),
      goals: await loadGoals(db, userId, true),
      forecastSettings: await loadForecastSettings(db, userId),
      categories: (await db.select().from(categories).where(eq(categories.userId, userId))).map(categoryJson),
      categoryRules: (await db.select().from(categoryRules).where(eq(categoryRules.userId, userId))).map(ruleJson),
      budgets: (await db.select().from(budgets).where(eq(budgets.userId, userId))).map(budgetJson),
      imports: (await db.select().from(imports).where(eq(imports.userId, userId))).map(importJson),
      importPresets: (await db.select().from(importPresets).where(eq(importPresets.userId, userId))).map(presetJson),
      transactions: (await db.select().from(transactions).where(eq(transactions.userId, userId))).map(transactionJson),
    });
  }

  app.get('/api/backup', async (c) => {
    const { db, userId } = actor(c);
    const backup = await buildUserBackup(db, userId);
    return c.json(backup, 200, {
      'Content-Disposition': 'attachment; filename="finance-backup.json"',
    });
  });

  app.post('/api/backup/restore/preview', async (c) => {
    const { db, userId } = actor(c);
    const body = parseInput(restoreRequestSchema, await readJson(c));
    assertBackupGraph(body.backup);
    const current = await buildUserBackup(db, userId);
    return c.json({
      dryRun: true,
      diff: diffBackups(current, body.backup),
    });
  });

  app.post('/api/backup/restore', async (c) => {
    requireFreshSession(c, 'restoring a backup');
    const { db, userId } = actor(c);
    const body = parseInput(restoreRequestSchema, await readJson(c));
    const preRestoreSnapshot = await buildUserBackup(db, userId);
    const diff = diffBackups(preRestoreSnapshot, body.backup);
    await write(() => replaceUserData(db, userId, body.backup));
    await recordAudit(db, {
      userId,
      action: 'restore',
      entity: 'backup',
      detail: {
        providers: body.backup.providers.length,
        accounts: body.backup.accounts.length,
        balanceSnapshots: body.backup.balanceSnapshots.length,
        rateHistory: body.backup.rateHistory.length,
        contributions: body.backup.contributions.length,
        creditCards: body.backup.creditCards?.length ?? 0,
        referenceRates: body.backup.referenceRates?.length ?? 0,
      },
      ip: clientIp(c.req.raw.headers),
    });
    return c.json({
      providers: body.backup.providers.length,
      accounts: body.backup.accounts.length,
      balanceSnapshots: body.backup.balanceSnapshots.length,
      rateHistory: body.backup.rateHistory.length,
      contributions: body.backup.contributions.length,
      creditCards: body.backup.creditCards?.length ?? 0,
      referenceRates: body.backup.referenceRates?.length ?? 0,
      diff,
      preRestoreSnapshot,
      undoAvailable: true,
    });
  });
}

async function savingsTaxBackup(db: ReturnType<typeof actor>['db'], userId: string) {
  const [row] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  return { taxPotAccountId: row?.taxPotAccountId ?? null, previousYearLiabilityPenceByYear: row?.previousYearLiabilityPenceByYear ?? {}, taxCollectedAtSourcePenceByYear: row?.taxCollectedAtSourcePenceByYear ?? {}, mtdQualifyingIncomePenceByYear: row?.mtdQualifyingIncomePenceByYear ?? {}, salaryGrossPenceByYear: row?.salaryGrossPenceByYear ?? {}, salaryPayePenceByYear: row?.salaryPayePenceByYear ?? {}, salaryEntryByYear: row?.salaryEntryByYear ?? {}, salaryRecordModeByYear: row?.salaryRecordModeByYear ?? {}, dateOfBirth: row?.dateOfBirth ?? null, taxBandByYear: row?.taxBandByYear ?? {}, otherIncomePenceByYear: row?.otherIncomePenceByYear ?? {} };
}

async function incomeBackup(db: ReturnType<typeof actor>['db'], userId: string) {
  const [clientRows, invoiceRows, expenseRows, paymentRows, sourceRows, salaryRows] = await Promise.all([
    db.select().from(clients).where(eq(clients.userId, userId)),
    db.select().from(invoices).where(eq(invoices.userId, userId)),
    db.select().from(businessExpenses).where(eq(businessExpenses.userId, userId)),
    db.select().from(taxPayments).where(eq(taxPayments.userId, userId)),
    db.select().from(payrollSources).where(eq(payrollSources.userId, userId)),
    db.select().from(payrollPayments).where(eq(payrollPayments.userId, userId)),
  ]);
  return { clients: clientRows.map((r) => ({ ...r, archivedAt: r.archivedAt?.toISOString() ?? null })), invoices: invoiceRows, businessExpenses: expenseRows, taxPayments: paymentRows, payrollSources: sourceRows.map((r) => ({ ...r, archivedAt: r.archivedAt?.toISOString() ?? null })), payrollPayments: salaryRows };
}

function csvFile(
  name: string,
  columns: readonly string[],
  rows: readonly object[]
): { name: string; bytes: Uint8Array } {
  return {
    name,
    bytes: new TextEncoder().encode(toCsv(columns, rows as Record<string, unknown>[])),
  };
}

function parseDetail(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
      return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  return null;
}
