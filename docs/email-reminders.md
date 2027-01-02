<p align="right"><a href="README.md">Guides</a> · <a href="../README.md">Finance</a></p>

# Email reminders

The Worker has no cron trigger (`crons = []`). `londonNotificationSchedule` uses the scheduled timestamp and acts only at 07:00 Europe/London; Sunday also sends the digest. Nothing invokes the handler until a schedule is added again. No signed-in user means no email. Notification preferences default to enabled and are stored as extensible JSON in `user_settings`.

Daily email combines new reminders in urgency order. Deposit keys are per account/month; maturity and bonus keys include their milestone. Stale balances use week keys and a rolling seven-day cooldown. ISA reminders run daily between 1 March and 5 April while allowance remains. Add future checks through `REMINDER_CHECKS` and a shared setting.

Only successful email deliveries enter `notification_log`. A per-user expiring lease serializes sends, and Resend idempotency keys protect immediate retries. Errors are logged without addresses, bodies or secrets. The audit contains only keys and daily/weekly kind. CSV includes delivery history; JSON savings backups and restores exclude it. Test digests have separate keys and do not consume Sunday's delivery.

The digest uses authoritative statement balances plus posted activity, reports incomplete balance/change figures explicitly, and excludes planned entries from paid deposits and logged interest.

Employment calculations use the selected received-payroll or yearly-total basis. Missing payroll gross/PAYE details suppress amount-based tax and tax-pot reminders; filing and MTD date reminders remain. See [Payroll and contract payments](payroll.md).

The in-app attention centre (`GET /api/attention`, dashboard panel) shows current state regardless of email delivery: every enabled reminder type above, bill occurrences awaiting confirmation, and credit-card data gaps (missing statement day, APR above 100% flagged for review). It needs overview, bills, credit and settings read for API tokens. Push notifications are not implemented; they would need VAPID keys and a subscription store.

Bill and subscription cancellation reminders use in-app deadlines and calendar exports, with independent controls, chosen-date snoozing and restoration. They do not join this email handler. See [Bills and subscriptions](bills-and-subscriptions.md).

## Going live

Apply the ordered database migrations before deploying the Worker, including `0004_notifications.sql`. Deploy with the existing secrets. Morning and Sunday email do not send while `crons` is empty; test delivery through Settings still works.

For a local bundle check on Windows, invoke the installed CLI directly:

```powershell
node node_modules/wrangler/bin/wrangler.js deploy --dry-run=true --config apps/api/wrangler.toml
```

Successful validation ends with `--dry-run: exiting now`. Deployment is a separate action. Avoid passing this validation command through `npm exec`, which can consume the dry-run option on Windows.
