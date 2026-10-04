import { createDb, user } from '@finance/db';
import { londonNotificationSchedule } from '@finance/shared';
import { eq, sql } from 'drizzle-orm';
import type { ApiBindings } from '../app';
import { sendNotificationEmail } from './email';
import { refreshReferenceRates } from '../reference/routes';
import {
  getNotificationSettings,
  loadReminderContext,
  notificationFailure,
  sendDailyReminders,
  sendWeeklyDigest,
  withNotificationLease,
  type NotificationDb,
} from './service';

/** Inject only the database factory in tests; production creates a fresh HTTP client per invocation. */
export function createScheduled(
  openDb: (url: string) => NotificationDb = createDb,
  refreshRates: typeof refreshReferenceRates = refreshReferenceRates
) {
  return function scheduled(
    controller: Pick<ScheduledController, 'scheduledTime'>,
    env: ApiBindings,
    ctx: Pick<ExecutionContext, 'waitUntil'>
  ): void {
    const schedule = londonNotificationSchedule(controller.scheduledTime);
    if (!schedule.daily) return;
    ctx.waitUntil(
      (async () => {
        const db = openDb(env.DATABASE_URL);
        const [owner] = await db
          .select()
          .from(user)
          .where(
            eq(
              sql`lower(${user.email})`,
              env.ALLOWED_EMAIL.trim().toLowerCase()
            )
          );
        if (!owner) return;
        // Base rate and CPI (prompts 08 and 12). Never blocks reminders; failures keep the last values.
        await refreshRates(db, owner.id, schedule.today);
        await withNotificationLease(db, owner.id, async () => {
          const settings = await getNotificationSettings(db, owner.id);
          const context = await loadReminderContext(
            db,
            owner.id,
            schedule.today
          );
          const origin = env.WEB_ORIGIN || 'https://finance.humza.website';
          const send = (
            email: Parameters<typeof sendNotificationEmail>[2],
            key: string
          ) =>
            sendNotificationEmail(env.RESEND_API_KEY, owner.email, email, key);
          // Independent failures: a broken reminder/send must not suppress Sunday's digest.
          try {
            await sendDailyReminders(
              db,
              owner.id,
              context,
              settings,
              origin,
              send
            );
          } catch (error) {
            notificationFailure('daily', error);
          }
          if (schedule.weekly && settings.weeklyDigest) {
            try {
              await sendWeeklyDigest(db, owner.id, context, origin, send);
            } catch (error) {
              notificationFailure('weekly', error);
            }
          }
        });
      })().catch((error) => notificationFailure('scheduled', error))
    );
  };
}
export const scheduled = createScheduled();
