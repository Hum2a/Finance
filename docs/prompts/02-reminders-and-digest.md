# 02 · Email reminders and weekly digest

Add a daily scheduled job on the existing Worker that emails me when something needs action, plus a weekly digest. Resend is already set up for login emails (`apps/api/src/auth/email.ts`).

## Scheduling

- Add `[triggers] crons` to `apps/api/wrangler.toml`. Cron runs in UTC, so schedule `0 6,7 * * *` and only act when the `Europe/London` hour is 7. That gives 07:00 London time in both GMT and BST. Put this check in a pure, tested helper.
- `apps/api/src/index.ts` currently does `export default app`. Change it to export `{ fetch: app.fetch, scheduled }` without breaking the existing tests or the e2e server.
- Inside `scheduled`, create the database from `env.DATABASE_URL` per invocation (hard rule 4). Find the single user by `ALLOWED_EMAIL`. If there is no user yet, do nothing.
- Use `ctx.waitUntil` and log failures through Workers observability. One failing check must not stop the others.

## Checks (pure functions in `packages/shared/src/reminders.ts`)

Each returns zero or more reminders with a stable `key` (e.g. `deposit:<accountId>:<YYYY-MM>`) and a due date.

1. **Regular saver deposit:** due today, or late beyond `DEPOSIT_GRACE_DAYS`. Reuse `regularSaverDepositStatus` and `summariseRegularSaver`.
2. **Maturity:** 14 days and 3 days before `maturesOn`, and on the day.
3. **Bonus rate ending:** 30 days and 7 days before `bonusEndsOn`. Reuse `currentRate`.
4. **Stale balance:** `isBalanceStale` is true. At most one email a week for this.
5. **ISA allowance:** from 1 March to 5 April, if overall allowance remains, say how much and how many days are left in the tax year.
6. Leave a clear extension point for later checks (Personal Savings Allowance, tax payment dates, Open Banking consent expiry).

## De-duplication

Add a `notification_log` table: `user_id`, `key`, `sent_on` (date), `channel`. Unique on (user_id, key). The job sends a reminder only if its key hasn't been sent. Include `user_id` and filter by it (hard rule 11 style). Add it to the CSV export. Exclude it from the JSON backup (it's operational state, not savings data).

## Emails

- **Daily:** sent only when at least one new reminder exists. One email listing everything, grouped by urgency. The subject line names the most urgent item, e.g. "Nationwide regular saver deposit due today".
- **Weekly digest:** Sunday 07:00 London time. Includes total savings and its change over the week, interest logged this week, upcoming 30 days (deposits, maturities, bonus ends), and ISA allowance used/remaining.
- Reuse the login email's look: Manrope fallback stack, same layout helpers, plain-text alternative, escaped HTML. Link items back to the relevant page (`/`, `/dashboard`, `/activity`).
- Money is formatted from integer pence with the shared formatter.

## Settings

Add a small Settings page (new route in `AppShell`, Lucide `Settings` icon) with toggles for each reminder type and the weekly digest. Store them in a `user_settings` table (one row per user, `user_id` primary key). Later prompts will add more fields to this table, so keep it simple and extensible. Add a "Send test digest now" button that calls an authenticated `POST /api/notifications/test`.

## Audit

Record `notification_sent` in `audit_events` with detail `{ keys: [...], kind: 'daily' | 'weekly' }`. Never include email bodies.

## Tests

- Vitest for every check function, the London-hour gate (including BST/GMT change days), and de-duplication.
- A Vitest test that runs `scheduled` against PGlite with a fake Resend `fetch`.
- Playwright: toggle a setting and trigger the test digest (mock the send in the e2e server).

Update AGENTS.md (hard rules) to mention the new tables and the cron, then run `npm run agents:sync`.
