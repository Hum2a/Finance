import {
  accounts,
  invoices,
  businessExpenses,
  taxPayments,
  latestBalancesForUser,
  balanceSnapshots,
  contributions,
  notificationLog,
  providers,
  rateHistory,
  transactions,
  userSettings,
  payrollSources, payrollPayments,
} from '@finance/db';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  freelanceProfitByYear,
  activityBalances,
  importedInterestEntries, incomePreferencesSchema, resolvePayrollIncome, employmentIncomeByYear, ukTaxYear,
  REMINDER_CHECKS,
  newReminders,
  notificationSettingsSchema,
  weeklyDigestFigures,
  type NotificationSettings,
  type Reminder,
  type ReminderContext,
} from '@finance/shared';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { recordAudit } from '../audit';
import {
  accountJson,
  contributionJson,
  providerJson,
  rateJson,
  snapshotJson,
} from '../savings/rows';
import {
  renderDailyEmail,
  renderWeeklyEmail,
  type NotificationEmail,
} from './email';

export type NotificationDb = Pick<
  PgDatabase<PgQueryResultHKT>,
  'select' | 'selectDistinctOn' | 'insert' | 'update' | 'delete'
>;
export type NotificationSender = (
  email: NotificationEmail,
  idempotencyKey: string
) => Promise<void>;
export function notificationFailure(stage: string, error: unknown): void {
  // No email body, address, binding value or database error text enters observability.
  console.error(
    JSON.stringify({
      event: 'notification_failed',
      stage,
      error: error instanceof Error ? error.name : 'Error',
    })
  );
}
export async function getNotificationSettings(
  db: NotificationDb,
  userId: string
): Promise<NotificationSettings> {
  const [row] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  return notificationSettingsSchema.parse({
    ...DEFAULT_NOTIFICATION_SETTINGS,
    ...row?.notifications,
  });
}
export async function loadReminderContext(
  db: NotificationDb,
  userId: string,
  today: string
): Promise<ReminderContext> {
  const [
    owned,
    banks,
    entries,
    snapshots,
    rates,
    settings,
    invoiceRows,
    expenseRows,
    payments,
    latest,
    sourceRows, salaryRows, transactionRows,
  ] = await Promise.all([
    db.select().from(accounts).where(eq(accounts.userId, userId)),
    db.select().from(providers).where(eq(providers.userId, userId)),
    db.select().from(contributions).where(eq(contributions.userId, userId)),
    db
      .select()
      .from(balanceSnapshots)
      .where(eq(balanceSnapshots.userId, userId)),
    db.select().from(rateHistory).where(eq(rateHistory.userId, userId)),
    db.select().from(userSettings).where(eq(userSettings.userId, userId)),
    db.select().from(invoices).where(eq(invoices.userId, userId)),
    db
      .select()
      .from(businessExpenses)
      .where(eq(businessExpenses.userId, userId)),
    db.select().from(taxPayments).where(eq(taxPayments.userId, userId)),
    latestBalancesForUser(db, userId, today),
    db.select().from(payrollSources).where(eq(payrollSources.userId, userId)),
    db.select().from(payrollPayments).where(eq(payrollPayments.userId, userId)),
    db.select().from(transactions).where(eq(transactions.userId, userId)),
  ]);
  const activityEntries = [
    ...entries.map(contributionJson),
    // Imported interest transactions count toward PSA like logged interest.
    ...importedInterestEntries(transactionRows, entries).map((entry, index) => ({
      id: `imported-interest:${index}:${entry.accountId}:${entry.contributedOn}`,
      userId,
      accountId: entry.accountId,
      amountPence: entry.amountPence,
      contributedOn: entry.contributedOn,
      taxYear: ukTaxYear(entry.contributedOn),
      bonusForTaxYear: null,
      isIsaSubscription: false,
      note: 'Imported interest',
      kind: entry.kind,
      affectsBalance: false,
      isPlanned: false,
      transferId: null,
      isaTreatment: 'none' as const,
    })),
  ];
  const preferences = incomePreferencesSchema.parse(settings[0] ?? {});
  const resolved = resolvePayrollIncome(preferences, salaryRows, today);
  const potId = settings[0]?.taxPotAccountId ?? null;
  const potSnapshot = latest.find((row) => row.accountId === potId);
  const potBalance = potId
    ? activityBalances({
        from: today,
        to: today,
        snapshots: latest,
        entries: activityEntries,
        accountIds: [potId],
      }).byAccount[potId]?.[0]?.balancePence ?? null
    : null;
  return {
    asOf: today,
    invoices: invoiceRows,
    expenses: expenseRows,
    taxPayments: payments,
    payrollSources: sourceRows.map((r) => ({ ...r, archivedAt: r.archivedAt?.toISOString() ?? null })),
    payrollPayments: salaryRows,
    incomePreferences: preferences,
    estimatedFreelanceProfitPenceByYear: freelanceProfitByYear(
      invoiceRows,
      expenseRows,
      today
    ),
    taxPotAccountId: settings[0]?.taxPotAccountId ?? null,
    previousYearLiabilityPenceByYear:
      settings[0]?.previousYearLiabilityPenceByYear ?? {},
    taxCollectedAtSourcePenceByYear:
      settings[0]?.taxCollectedAtSourcePenceByYear ?? {},
    mtdQualifyingIncomePenceByYear:
      settings[0]?.mtdQualifyingIncomePenceByYear ?? {},
    ...resolved,
    employmentIncomePenceByYear: employmentIncomeByYear(resolved.salaryGrossPenceByYear),
    taxPotBalancePence: potBalance,
    taxPotBalanceOn: potSnapshot?.recordedOn ?? null,
    dateOfBirth: settings[0]?.dateOfBirth ?? null,
    taxBandByYear: settings[0]?.taxBandByYear ?? {},
    otherIncomePenceByYear: settings[0]?.otherIncomePenceByYear ?? {},
    accounts: owned.map(accountJson),
    providers: banks.map(providerJson),
    entries: activityEntries,
    snapshots: snapshots.map(snapshotJson),
    rates: rates.map(rateJson),
  };
}

/** A short per-user lease stops concurrent cron retries/test sends; failed sends release it. */
export async function withNotificationLease<T>(
  db: NotificationDb,
  userId: string,
  run: () => Promise<T>
): Promise<T | null> {
  await db.insert(userSettings).values({ userId }).onConflictDoNothing();
  const token = crypto.randomUUID();
  const now = new Date();
  const claimed = await db
    .update(userSettings)
    .set({
      notificationLeaseToken: token,
      notificationLeaseUntil: new Date(now.getTime() + 10 * 60_000),
    })
    .where(
      and(
        eq(userSettings.userId, userId),
        or(
          isNull(userSettings.notificationLeaseUntil),
          lt(userSettings.notificationLeaseUntil, now)
        )
      )
    )
    .returning({ userId: userSettings.userId });
  if (!claimed.length) return null;
  try {
    return await run();
  } finally {
    await db
      .update(userSettings)
      .set({ notificationLeaseUntil: null, notificationLeaseToken: null })
      .where(
        and(
          eq(userSettings.userId, userId),
          eq(userSettings.notificationLeaseToken, token)
        )
      );
  }
}
async function deliveryKey(
  userId: string,
  keys: readonly string[]
): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify([userId, [...keys].sort()]))
  );
  return `finance-${Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')}`;
}
async function deliver(
  db: NotificationDb,
  userId: string,
  today: string,
  kind: 'daily' | 'weekly',
  keys: string[],
  email: NotificationEmail,
  send: NotificationSender
) {
  await send(email, await deliveryKey(userId, keys));
  // Only successful deliveries enter the log. Resend's key protects a retry if this write fails.
  await db
    .insert(notificationLog)
    .values(
      keys.map((key) => ({ userId, key, sentOn: today, channel: 'email' }))
    )
    .onConflictDoNothing();
  await recordAudit(db, {
    userId,
    action: 'notification_sent',
    entity: 'notification',
    detail: { keys, kind },
  });
}
export async function sendDailyReminders(
  db: NotificationDb,
  userId: string,
  context: ReminderContext,
  settings: NotificationSettings,
  origin: string,
  send: NotificationSender
): Promise<number> {
  const candidates: Reminder[] = [];
  for (const { type, check } of REMINDER_CHECKS) {
    if (!settings[type]) continue;
    try {
      candidates.push(...check(context));
    } catch (error) {
      notificationFailure(type, error);
    }
  }
  const sent = await db
    .select({ key: notificationLog.key, sentOn: notificationLog.sentOn })
    .from(notificationLog)
    .where(eq(notificationLog.userId, userId));
  const fresh = newReminders(candidates, sent, context.asOf);
  if (!fresh.length) return 0;
  await deliver(
    db,
    userId,
    context.asOf,
    'daily',
    fresh.map((row) => row.key),
    renderDailyEmail(fresh, origin),
    send
  );
  return fresh.length;
}
export async function sendWeeklyDigest(
  db: NotificationDb,
  userId: string,
  context: ReminderContext,
  origin: string,
  send: NotificationSender,
  test = false
): Promise<void> {
  const key = test
    ? `test-digest:${crypto.randomUUID()}`
    : `weekly:${context.asOf}`;
  if (!test) {
    const sent = await db
      .select()
      .from(notificationLog)
      .where(
        and(eq(notificationLog.userId, userId), eq(notificationLog.key, key))
      );
    if (sent.length) return;
  }
  await deliver(
    db,
    userId,
    context.asOf,
    'weekly',
    [key],
    renderWeeklyEmail(weeklyDigestFigures(context), origin),
    send
  );
}
