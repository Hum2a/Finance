# Daily 1p challenges

Edit an active manual cash account outside an ISA and enable **Daily 1p challenge**. Choose its start date, a 364- or 365-day challenge, and the daily increment in pence. The default is 1p. If the account has no statement, supply its balance immediately before the challenge starts; zero is appropriate for a new empty pot. Save to catch up immediately, or choose a future start date.

Day 1 adds 1p, day 2 adds 2p, and day N adds N pence. At 1p, 364 days total £664.30 and 365 days total £667.95. An increment of 2p doubles each payment and the total. Calculations use integer pence and London calendar days, including leap days; the end date is the start date plus the chosen length minus one.

The app checks enabled challenges when you sign in or open it. Returning to a visible app on a later London day also checks them. It catches up all missed days through today and stops at the end date. It has no cron trigger or background timer. An app left continuously open does not post the next day until it is reopened or revisited. A failed check shows a retry before financial data is displayed.

These are **calculated deposits**, assuming your bank completed the challenge payments. Finance does not connect to the bank or move money. Each generated payment is labelled with that assumption in account activity. If a bank payment failed, correct the entry or record a statement in Payments. Deleting a generated payment does not cause it to be recreated on the next visit.

## Statements and existing activity

A balance statement already includes movements on its date. Catch-up therefore skips challenge days through the most recent statement, then adds later days. It leaves statement values unchanged. An existing posted deposit for the same date and amount also prevents a second challenge deposit; a planned deposit does not, and the plan remains a plan until you reconcile it.

When no statement exists, saving an enabled challenge creates an opening statement for the day before the start date using the opening balance you supplied. The existing activity reconciliation then calculates the balance from that checkpoint and subsequent posted movements. Recorded transfers and withdrawals still affect the balance; the schedule's target describes challenge deposits, not a guaranteed account balance.

Pause stops catch-up and retains all recorded payments. Resume catches up missed days using the original schedule. Once days have been processed, the start date, length, increment and opening balance cannot change; use a new account for a different challenge. Pausing is required before changing the account to an incompatible type or source. Archived or matured accounts are not processed.

## Maintenance

Shared `packages/shared/src/penny-challenge.ts` owns the calculation and eligibility checks. `apps/api/src/penny-challenge` owns authenticated setup and catch-up. Account row locks, deterministic payment IDs and `processedThrough` serialize retries and concurrent sessions; deposits, the cursor and minimal `bulk_update` audits commit or roll back together. Ownership filters and the existing forced account/contribution RLS apply throughout. Manual checkpoint and bulk balance writes lock the same account rows.

`PUT /api/accounts/:id/penny-challenge` accepts configuration only. The server owns the cursor. `GET /api/me` exposes `hasDailySavers`, and the web authentication guard invokes `POST /api/penny-challenges/catch-up` only for enabled savers before displaying the app. These responses must not be cached.

CSV account exports and version 4 JSON backups include the optional configuration and cursor. Existing backup versions remain valid. Restoring an account from an older backup without challenge settings disables its automation. Configuration is validated on restore; delivery logs and operational auth state remain excluded.

Migration `0019_complete_frightful_four.sql` adds the nullable `accounts.penny_challenge` JSON column. Apply it through the normal migration process before deploying this feature. No new table, RLS policy or schedule is required.
