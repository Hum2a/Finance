import { accounts, userSettings } from '@finance/db';
import { accountCategory, londonDate, userSettingsUpdateSchema } from '@finance/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiBindings, ApiEnv, AppDeps } from '../app';
import { actor, HttpError, parseInput, readJson } from '../savings/http';
import { sendNotificationEmail } from './email';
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
