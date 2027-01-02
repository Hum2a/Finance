<p align="right"><a href="README.md">Guides</a> · <a href="../README.md">Finance</a></p>

# Email reminders

The Worker has no cron trigger (`crons = []`). `londonNotificationSchedule` uses the scheduled timestamp and acts only at 07:00 Europe/London; Sunday also sends the digest. Nothing invokes the handler until a schedule is added again. No signed-in user means no email. Notification preferences default to enabled and are stored as extensible JSON in `user_settings`.

Daily email combines new reminders in urgency order. Deposit keys are per account/month; maturity and bonus keys include their milestone. Stale balances use week keys and a rolling seven-day cooldown. ISA reminders run daily between 1 March and 5 April while allowance remains. Add future checks through `REMINDER_CHECKS` and a shared setting.

Only successful email deliveries enter `notification_log`. A per-user expiring lease serializes sends, and Resend idempotency keys protect immediate retries. Errors are logged without addresses, bodies or secrets. The audit contains only keys and daily/weekly kind. CSV includes delivery history; JSON savings backups and restores exclude it. Test digests have separate keys and do not consume Sunday's delivery.

The digest uses authoritative statement balances plus posted activity, reports incomplete balance/change figures explicitly, and excludes planned entries from paid deposits and logged interest.

Employment calculations use the selected received-payroll or yearly-total basis. Missing payroll gross/PAYE details suppress amount-based tax and tax-pot reminders; filing and MTD date reminders remain. See [Payroll and contract payments](payroll.md).

The in-app attention centre (`GET /api/attention`, dashboard panel) shows current state regardless of email delivery: every enabled reminder type above, bill occurrences awaiting confirmation, bill setup gaps (unknown payment method or funding source, aggregated) and possible duplicate active bills (names matching once case, punctuation and a trailing parenthetical qualifier are ignored, e.g. a personal and a business plan of the same service), credit-card data gaps (missing statement day, APR above 100% flagged for review, no Direct Debit recorded, a promo rate with no end date), payroll payments missing gross pay or PAYE in records-mode tax years, and a wholly empty planning setup (no goals and no forecast, or a forecast amount with no destination account). These data-quality items only flag for review: nothing is cancelled, merged or inferred automatically, and net pay is never treated as gross pay. It needs overview, bills, credit, settings, income and planning read for API tokens. PWA push notifications (PRJ-2090) are implemented but stay off until the owner configures VAPID keys: run `npm run vapid:generate` (writes `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` to `.env` and `apps/api/.dev.vars` without printing values; `--force` rotates and invalidates every existing subscription), then `npm run secrets:sync` to upload them to the Worker. Each device then opts in from Settings → Push notifications, which stores its browser subscription in `push_subscriptions` (forced RLS, never in backups/CSV/audit detail; endpoints are capability URLs and only known push-service hosts are accepted). Delivery is RFC 8292 VAPID + RFC 8291 aes128gcm on WebCrypto (`apps/api/src/notifications/push.ts`); a 404/410 from the push service deletes that subscription. Settings → Send test push delivers an attention-centre summary immediately (settings admin for API tokens). The dormant scheduled handler also sends a push when new daily reminders fire, but with `crons = []` nothing invokes it, so automatic push needs the same schedule decision as email.

Bill and subscription cancellation reminders use in-app deadlines and calendar exports, with independent controls, chosen-date snoozing and restoration. They do not join this email handler. See [Bills and subscriptions](bills-and-subscriptions.md).

## Going live

Apply the ordered database migrations before deploying the Worker, including `0004_notifications.sql`. Deploy with the existing secrets. Morning and Sunday email do not send while `crons` is empty; test delivery through Settings still works.

For a local bundle check on Windows, invoke the installed CLI directly:

```powershell
node node_modules/wrangler/bin/wrangler.js deploy --dry-run=true --config apps/api/wrangler.toml
```

Successful validation ends with `--dry-run: exiting now`. Deployment is a separate action. Avoid passing this validation command through `npm exec`, which can consume the dry-run option on Windows.
