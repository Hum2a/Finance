import { createAuthDb, pushSubscriptions, user, type RlsContext } from '@finance/db';
import { londonNotificationSchedule } from '@finance/shared';
import type { ApiBindings } from '../app';
import { and, eq } from 'drizzle-orm';
import { sendNotificationEmail } from './email';
import { sendPush, vapidFromEnv } from './push';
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

type OpenedDb = {
  db: NotificationDb;
  setContext?: (ctx: RlsContext) => Promise<void>;
  end?: () => Promise<void>;
};

/** Inject the database in tests. Production pins one connection and sets the role. */
export function createScheduled(
  openDb: (url: string) => NotificationDb | OpenedDb | Promise<NotificationDb | OpenedDb> = createAuthDb,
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
        const opened = await openedFrom(openDb(env.DATABASE_URL));
        try {
          await opened.setContext?.({ authScope: 'schedule' });
          const owners = await opened.db.select({ id: user.id, email: user.email }).from(user);
          for (const owner of owners) {
            try {
              await opened.setContext?.({ authScope: 'schedule', userId: owner.id });
              await remindUser(opened.db, env, owner, schedule, refreshRates);
            } catch (error) {
              notificationFailure('scheduled', error);
            }
          }
        } finally {
          await opened.end?.();
        }
      })().catch((error) => notificationFailure('scheduled', error))
    );
  };
}

async function openedFrom(
  value: NotificationDb | OpenedDb | Promise<NotificationDb | OpenedDb>,
): Promise<OpenedDb> {
  const opened = await value;
  if (typeof opened === 'object' && opened !== null && 'db' in opened && 'setContext' in opened) return opened;
  return { db: opened as NotificationDb };
}

async function remindUser(
  db: NotificationDb,
  env: ApiBindings,
  owner: { id: string; email: string },
  schedule: { today: string; weekly: boolean },
  refreshRates: typeof refreshReferenceRates,
): Promise<void> {
  // Base rate and CPI stay on the last stored values when a fetch fails.
  await refreshRates(db, owner.id, schedule.today);
  await withNotificationLease(db, owner.id, async () => {
    const settings = await getNotificationSettings(db, owner.id);
    const context = await loadReminderContext(db, owner.id, schedule.today);
    const origin = env.WEB_ORIGIN || 'https://finance.humza.website';
    const send = (email: Parameters<typeof sendNotificationEmail>[2], key: string) =>
      sendNotificationEmail(env.RESEND_API_KEY, owner.email, email, key);
    // Independent failures: a broken reminder must not suppress Sunday's digest.
    let freshReminders = 0;
    try {
      freshReminders = await sendDailyReminders(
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
    // Push mirrors the daily email only when something new fired. No cron
    // invokes this in production (rule 240); it is ready if Humza re-enables
    // a schedule, and the manual test push covers delivery meanwhile.
    const vapid = vapidFromEnv(env);
    if (vapid && freshReminders > 0) {
      try {
        const subscriptions = await db
          .select()
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.userId, owner.id));
        if (subscriptions.length > 0) {
          const result = await sendPush(
            vapid,
            subscriptions,
            {
              title: 'Finance',
              body: `${freshReminders} new reminder${freshReminders === 1 ? '' : 's'} need attention.`,
              path: '/dashboard',
            },
            { subject: origin }
          );
          for (const id of result.goneIds)
            await db
              .delete(pushSubscriptions)
              .where(
                and(
                  eq(pushSubscriptions.userId, owner.id),
                  eq(pushSubscriptions.id, id)
                )
              );
        }
      } catch (error) {
        notificationFailure('push', error);
      }
    }
    if (schedule.weekly && settings.weeklyDigest) {
      try {
        await sendWeeklyDigest(db, owner.id, context, origin, send);
      } catch (error) {
        notificationFailure('weekly', error);
      }
    }
  });
}
export const scheduled = createScheduled();
