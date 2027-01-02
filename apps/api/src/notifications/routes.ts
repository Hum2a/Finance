import {
  accounts,
  creditCards,
  forecastSettings,
  goals,
  pushSubscriptions,
  userSettings,
} from '@finance/db';
import {
  accountCategory,
  addCalendarDays,
  attentionResponse,
  billOccurrences,
  buildAttentionItems,
  hasPermission,
  londonDate,
  pushSubscriptionInputSchema,
  pushUnsubscribeInputSchema,
  userSettingsUpdateSchema,
} from '@finance/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiBindings, ApiEnv, AppDeps } from '../app';
import { actor, HttpError, parseInput, readJson } from '../savings/http';
import { loadBills } from '../bills/routes';
import { sendNotificationEmail } from './email';
import { isValidSubscriptionKeys, sendPush } from './push';
import {
  getNotificationSettings,
  loadReminderContext,
  sendWeeklyDigest,
  withNotificationLease,
} from './service';

export function registerNotificationRoutes(
  app: Hono<ApiEnv>,
  getDeps: (env: ApiBindings) => AppDeps
) {
  async function settingsResponse(
    db: Parameters<typeof getNotificationSettings>[0],
    userId: string,
    email: string
  ) {
    const [row] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, userId));
    return {
      settings: await getNotificationSettings(db, userId),
      email,
      taxPotAccountId: row?.taxPotAccountId ?? null,
      previousYearLiabilityPenceByYear: row?.previousYearLiabilityPenceByYear ?? {},
      taxCollectedAtSourcePenceByYear: row?.taxCollectedAtSourcePenceByYear ?? {},
      mtdQualifyingIncomePenceByYear: row?.mtdQualifyingIncomePenceByYear ?? {},
      salaryGrossPenceByYear: row?.salaryGrossPenceByYear ?? {},
      salaryPayePenceByYear: row?.salaryPayePenceByYear ?? {},
      salaryEntryByYear: row?.salaryEntryByYear ?? {},
      salaryRecordModeByYear: row?.salaryRecordModeByYear ?? {},
      dateOfBirth: row?.dateOfBirth ?? null,
      taxBandByYear: row?.taxBandByYear ?? {},
      otherIncomePenceByYear: row?.otherIncomePenceByYear ?? {},
    };
  }

  async function attentionItems(
    db: ReturnType<typeof actor>['db'],
    userId: string,
    today: string
  ) {
    const [context, settings, billsData, cardRows, goalRows, forecastRows] =
      await Promise.all([
        loadReminderContext(db, userId, today),
        getNotificationSettings(db, userId),
        loadBills(db, userId, addCalendarDays(today, -62)),
        db.select().from(creditCards).where(eq(creditCards.userId, userId)),
        db.select().from(goals).where(eq(goals.userId, userId)),
        db
          .select()
          .from(forecastSettings)
          .where(eq(forecastSettings.userId, userId)),
      ]);
    const billName = new Map(billsData.bills.map((bill) => [bill.id, bill.name]));
    const bills = billOccurrences(
      billsData,
      addCalendarDays(today, -62),
      today,
      today
    )
      .filter((occurrence) => occurrence.status === 'needs_confirmation')
      .map((occurrence) => ({
        id: occurrence.id,
        name: billName.get(occurrence.billId) ?? 'Bill',
        dueOn: occurrence.dueOn,
        amountPence: occurrence.remainingPence ?? occurrence.amountPence,
        status: occurrence.status,
      }));
    // Current setup of each active recurring bill (latest revision in force
    // today), for unknown-method/source and possible-duplicate items.
    // Templates, one-offs, ended and confirmed-cancelled bills are excluded;
    // detection only flags for review and never cancels anything.
    const billSetups = billsData.bills.flatMap((bill) => {
      if (bill.archivedAt || bill.type === 'one_off') return [];
      const revision = billsData.revisions
        .filter(
          (row) => row.billId === bill.id && row.effectiveFrom <= today
        )
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
      if (!revision) return [];
      const { config } = revision;
      if (
        config.template ||
        config.cancellation === 'confirmed' ||
        (config.endOn != null && config.endOn < today) ||
        (config.pauseFrom != null &&
          config.pauseFrom <= today &&
          (config.pauseUntil == null || config.pauseUntil >= today))
      )
        return [];
      return [
        {
          id: bill.id,
          name: bill.name,
          method: config.method,
          hasSource: config.source != null,
        },
      ];
    });
    const forecast = forecastRows[0];
    return buildAttentionItems({
      context,
      settings,
      bills,
      billSetups,
      planning: {
        goalCount: goalRows.filter((goal) => !goal.archivedAt).length,
        forecastMonthlyPence: forecast?.monthlyPence ?? 0,
        hasForecastDestination: forecast?.monthlyAccountId != null,
      },
      cards: cardRows.map((card) => ({
        id: card.id,
        name: card.name,
        statementDay: card.statementDay,
        purchaseAprBps: card.purchaseAprBps,
        balanceTransferAprBps: card.balanceTransferAprBps,
        archivedAt: card.archivedAt?.toISOString() ?? null,
        directDebit: card.directDebit,
        purchasePromoAprBps: card.purchasePromoAprBps,
        purchasePromoEndsOn: card.purchasePromoEndsOn,
        transferPromoAprBps: card.transferPromoAprBps,
        transferPromoEndsOn: card.transferPromoEndsOn,
      })),
    });
  }
  app.get('/api/settings', async (c) => {
    const { db, userId } = actor(c);
    return c.json(
      await settingsResponse(db, userId, c.get('user').email),
      200,
      { 'Cache-Control': 'no-store' }
    );
  });
  app.patch('/api/settings', async (c) => {
    const { db, userId } = actor(c);
    const patch = parseInput(userSettingsUpdateSchema, await readJson(c));
    const {
      taxPotAccountId, previousYearLiabilityPenceByYear, taxCollectedAtSourcePenceByYear, mtdQualifyingIncomePenceByYear,
      salaryGrossPenceByYear, salaryPayePenceByYear, salaryEntryByYear, salaryRecordModeByYear,
      dateOfBirth,
      taxBandByYear,
      otherIncomePenceByYear,
      ...notifications
    } = patch;
    if (dateOfBirth != null && dateOfBirth > londonDate())
      throw new HttpError(400, 'Date of birth cannot be in the future.');
    if (taxPotAccountId) {
      const [account] = await db.select().from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.id, taxPotAccountId)));
      if (!account || account.archivedAt || accountCategory(account) !== 'cash') throw new HttpError(400, 'Choose one of your active cash accounts for the tax pot.');
    }
    const incomeInsert = {
      ...(taxPotAccountId !== undefined ? { taxPotAccountId } : {}),
      ...(previousYearLiabilityPenceByYear ? { previousYearLiabilityPenceByYear } : {}),
      ...(taxCollectedAtSourcePenceByYear ? { taxCollectedAtSourcePenceByYear } : {}),
      ...(mtdQualifyingIncomePenceByYear ? { mtdQualifyingIncomePenceByYear } : {}),
      ...(salaryGrossPenceByYear ? { salaryGrossPenceByYear } : {}),
      ...(salaryPayePenceByYear ? { salaryPayePenceByYear } : {}),
      ...(salaryEntryByYear ? { salaryEntryByYear } : {}),
      ...(salaryRecordModeByYear ? { salaryRecordModeByYear } : {}),
    };
    // Merge in PostgreSQL so concurrent partial updates and future fields are preserved.
    await db
      .insert(userSettings)
      .values({
        userId,
        notifications,
        ...incomeInsert,
        ...(dateOfBirth !== undefined ? { dateOfBirth } : {}),
        ...(taxBandByYear ? { taxBandByYear } : {}),
        ...(otherIncomePenceByYear ? { otherIncomePenceByYear } : {}),
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: {
          ...(taxPotAccountId !== undefined ? { taxPotAccountId } : {}),
          ...(previousYearLiabilityPenceByYear ? { previousYearLiabilityPenceByYear: sql`${userSettings.previousYearLiabilityPenceByYear} || ${JSON.stringify(previousYearLiabilityPenceByYear)}::jsonb` } : {}),
          ...(taxCollectedAtSourcePenceByYear ? { taxCollectedAtSourcePenceByYear: sql`${userSettings.taxCollectedAtSourcePenceByYear} || ${JSON.stringify(taxCollectedAtSourcePenceByYear)}::jsonb` } : {}),
          ...(mtdQualifyingIncomePenceByYear ? { mtdQualifyingIncomePenceByYear: sql`${userSettings.mtdQualifyingIncomePenceByYear} || ${JSON.stringify(mtdQualifyingIncomePenceByYear)}::jsonb` } : {}),
          ...(salaryGrossPenceByYear ? { salaryGrossPenceByYear: sql`${userSettings.salaryGrossPenceByYear} || ${JSON.stringify(salaryGrossPenceByYear)}::jsonb` } : {}),
          ...(salaryPayePenceByYear ? { salaryPayePenceByYear: sql`${userSettings.salaryPayePenceByYear} || ${JSON.stringify(salaryPayePenceByYear)}::jsonb` } : {}),
          ...(salaryEntryByYear ? { salaryEntryByYear: sql`${userSettings.salaryEntryByYear} || ${JSON.stringify(salaryEntryByYear)}::jsonb` } : {}),
          ...(salaryRecordModeByYear ? { salaryRecordModeByYear: sql`${userSettings.salaryRecordModeByYear} || ${JSON.stringify(salaryRecordModeByYear)}::jsonb` } : {}),
          notifications: sql`${userSettings.notifications} || ${JSON.stringify(
            notifications
          )}::jsonb`,
          ...(dateOfBirth !== undefined ? { dateOfBirth } : {}),
          ...(taxBandByYear
            ? {
                taxBandByYear: sql`${
                  userSettings.taxBandByYear
                } || ${JSON.stringify(taxBandByYear)}::jsonb`,
              }
            : {}),
          ...(otherIncomePenceByYear
            ? {
                otherIncomePenceByYear: sql`${
                  userSettings.otherIncomePenceByYear
                } || ${JSON.stringify(otherIncomePenceByYear)}::jsonb`,
              }
            : {}),
        },
      });
    return c.json(
      await settingsResponse(db, userId, c.get('user').email),
      200,
      { 'Cache-Control': 'no-store' }
    );
  });
  // Unified attention centre (PRJ-2090): current reminders of every type,
  // bills awaiting confirmation and credit-card data gaps in one list.
  app.get('/api/attention', async (c) => {
    const apiToken = c.get('apiToken');
    if (apiToken) {
      const missing = (['overview', 'bills', 'credit', 'settings', 'income', 'planning'] as const).filter(
        (res) => !hasPermission(apiToken.permissions, res, 'read')
      );
      if (missing.length > 0)
        throw new HttpError(
          403,
          `This token is missing read permission for: ${missing.join(', ')}.`,
          { missing }
        );
    }
    const { db, userId } = actor(c);
    const today = londonDate();
    const items = await attentionItems(db, userId, today);
    return c.json(attentionResponse(today, items), 200, {
      'Cache-Control': 'no-store',
    });
  });

  // PWA Web Push (PRJ-2090). Subscriptions are per browser; the endpoint is
  // a capability URL, so responses carry counts only, never endpoints/keys.
  async function pushSubscriptionCount(
    db: ReturnType<typeof actor>['db'],
    userId: string
  ): Promise<number> {
    const rows = await db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
    return rows.length;
  }
  app.get('/api/notifications/push', async (c) => {
    const { db, userId } = actor(c);
    const vapid = getDeps(c.env).vapid ?? null;
    return c.json(
      {
        configured: vapid !== null,
        publicKey: vapid?.publicKey ?? null,
        subscriptionCount: await pushSubscriptionCount(db, userId),
      },
      200,
      { 'Cache-Control': 'no-store' }
    );
  });
  app.post('/api/notifications/push/subscriptions', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(pushSubscriptionInputSchema, await readJson(c));
    if (!isValidSubscriptionKeys(input.keys.p256dh, input.keys.auth))
      throw new HttpError(400, 'Invalid push subscription keys.');
    const now = new Date();
    await db
      .insert(pushSubscriptions)
      .values({
        id: crypto.randomUUID(),
        userId,
        endpoint: input.endpoint,
        p256dh: input.keys.p256dh,
        authSecret: input.keys.auth,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [pushSubscriptions.userId, pushSubscriptions.endpoint],
        set: {
          p256dh: input.keys.p256dh,
          authSecret: input.keys.auth,
          updatedAt: now,
        },
      });
    return c.json(
      {
        subscribed: true as const,
        subscriptionCount: await pushSubscriptionCount(db, userId),
      },
      201,
      { 'Cache-Control': 'no-store' }
    );
  });
  app.delete('/api/notifications/push/subscriptions', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(pushUnsubscribeInputSchema, await readJson(c));
    await db
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.userId, userId),
          eq(pushSubscriptions.endpoint, input.endpoint)
        )
      );
    return c.json(
      {
        subscribed: false,
        subscriptionCount: await pushSubscriptionCount(db, userId),
      },
      200,
      { 'Cache-Control': 'no-store' }
    );
  });
  app.post('/api/notifications/push/test', async (c) => {
    const { db, userId } = actor(c);
    const deps = getDeps(c.env);
    const vapid = deps.vapid ?? null;
    if (!vapid)
      throw new HttpError(
        409,
        'Push is not configured yet: VAPID keys need generating and syncing first.'
      );
    const subscriptions = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
    if (subscriptions.length === 0)
      throw new HttpError(
        409,
        'No push subscription on this account yet. Enable push on a device first.'
      );
    const items = await attentionItems(db, userId, londonDate());
    const result = await sendPush(
      vapid,
      subscriptions,
      {
        title: 'Finance',
        body:
          items.length === 0
            ? 'Test push works. Nothing needs attention right now.'
            : `Test push works. ${items.length} item${items.length === 1 ? '' : 's'} need attention.`,
        path: '/dashboard',
      },
      {
        subject: deps.webOrigin,
        ...(deps.pushFetch ? { fetchFn: deps.pushFetch } : {}),
      }
    );
    for (const id of result.goneIds)
      await db
        .delete(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, userId),
            eq(pushSubscriptions.id, id)
          )
        );
    return c.json(
      {
        sent: result.sent,
        failed: result.failed,
        pruned: result.goneIds.length,
      },
      200,
      { 'Cache-Control': 'no-store' }
    );
  });
  app.post('/api/notifications/test', async (c) => {
    const { db, userId } = actor(c);
    const deps = getDeps(c.env);
    const sender =
      deps.sendNotification ??
      ((to, email, key) =>
        sendNotificationEmail(deps.resendApiKey, to, email, key));
    const result = await withNotificationLease(db, userId, async () => {
      const context = await loadReminderContext(db, userId, londonDate());
      await sendWeeklyDigest(
        db,
        userId,
        context,
        deps.webOrigin,
        (email, key) => sender(c.get('user').email, email, key),
        true
      );
      return true;
    });
    if (!result)
      throw new HttpError(
        409,
        'An email is already being prepared. Try again shortly.'
      );
    return c.json({ sent: true });
  });
}
