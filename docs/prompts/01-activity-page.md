# 01 · Activity page

Build the Activity page. The backend for it already exists, but the web app never calls it.

## What already exists (read these first)

- `apps/api/src/savings/activity-routes.ts`
  - `GET /api/activity` returns `activityResponseSchema` (asOf, accounts, providers, entries, snapshots, rates)
  - `POST /api/contributions/bulk` takes `activityBulkSchema`
  - `POST /api/transfers`, `PATCH /api/transfers/:id`, `DELETE /api/transfers/:id` take `transferSchema`
  - `POST /api/checkpoints`, `DELETE /api/checkpoints/:id` (statement balances in `balance_snapshots`)
- `apps/api/src/savings/routes.ts`: `PATCH` and `DELETE /api/contributions/:id`
- `packages/shared/src/activity.ts`: `activityBalances`, `activityTotals`, `activityIsaSubscriptions`, `activityWarnings`, `contributionForTransfer`, `ACTIVITY_LABELS`

Reuse these. Do not duplicate schemas or maths in the web app. If an endpoint is missing something the UI needs, extend it in the API and `@finance/shared`, with tests.

## Build

1. **Route and nav.** Add `/activity` inside `AppShell` behind `RequireAuth`. Nav order: Dashboard, Accounts, Activity, then rename "Activity & backups" to "Audit & backups" so there aren't two "Activity" labels. Update any e2e selectors that depend on the old label.
2. **Ledger.** A date-grouped list of entries, newest first. Filters: account, kind, tax year, date range, posted/planned. Free-text search on the note. Show a transfer as one row ("Chase Saver → Trading 212 Cash ISA") grouped by `transferId`, not as two rows.
3. **Totals strip** for the filtered range from `activityTotals`: deposits, withdrawals, interest, fees, net funding.
4. **Add/edit entry dialog** (shadcn Dialog with Radix focus management):
   - fields: account, kind, amount, date, note, planned toggle, affects-balance toggle (on by default for posted entries)
   - the amount is typed in pounds and converted to integer pence with the existing money helpers. Never use floats.
   - the tax year comes from `ukTaxYear(date)` and is not user-editable
   - ISA treatment shows only for ISA accounts; the flexible options show only when the account is flexible and not a Lifetime ISA
   - show `activityWarnings` inline before saving
5. **Transfer dialog:** from, to, amount, sent on, received on, ISA transfer toggle, planned, note. Support editing and deleting existing transfers.
6. **Statement checkpoint:** "Record statement balance" for one account on one date via `/api/checkpoints`. When the ledger is filtered to one account, list its checkpoints with a delete action.
7. **Bulk payday mode:** a compact grid to enter several deposits at once (e.g. paying every regular saver on payday). Prefill each regular saver with its `monthlyLimitPence` and `depositDay`. Save through `/api/contributions/bulk`.
8. **Per-account balance chart:** when one account is filtered, chart `activityBalances` for the range. Reuse the dashboard chart component and its styling.
9. **Upcoming:** planned entries in their own section. "Mark as paid" converts planned to posted, dated today in `Europe/London` (editable before confirming).

## States

Empty ledger (with a clear first action), loading skeleton, API error with retry, save success toast. Light and dark themes, mobile and desktop widths, reduced motion.

## Tests

- Vitest for any new shared logic, especially transfer grouping and pounds-to-pence parsing edge cases ("1,250.5", "£10", "-3.20").
- Playwright: add a deposit, add a transfer between two accounts and check it shows as one row, record a checkpoint, mark a planned entry as paid. Run on mobile and desktop projects.

## Out of scope

Bank import, categorisation, and changes to how the Accounts sheet records balances.
