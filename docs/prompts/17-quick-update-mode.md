# 17 · Quick update mode

A fast, phone-friendly flow for updating balances: step through only the accounts that need it.

## Behaviour

- Entry points: a "Quick update" button on the Accounts sheet and dashboard, plus a link in the weekly digest email (prompt 02) if it exists.
- The queue is active, non-archived accounts where `isBalanceStale` is true or the balance is older than N days (setting, default 7), ordered by staleness then sort order. Optionally include all accounts.
- One account per screen: bank logo, name, last balance and date, a large numeric input (pounds → integer pence via the shared parser, `inputmode="decimal"`), and buttons Save & next, Skip, Same as before (saves the previous balance for today).
- Swipe left/right on touch (Motion gestures) and Enter/Escape on keyboard.
- Saves go through the existing `POST /api/balances/bulk` path (one call per account or batched at the end; choose one and justify it). Each save records today in Europe/London and replaces a same-day snapshot through `upsertBalanceSnapshot`, as now. One audit `bulk_update` at the end, not one per account.
- Show the change from the last balance as you type. If the change is over 20% or negative on a regular saver, ask "Is this right?" before saving.
- Final screen: accounts updated, total before and after, and the total change.

## UI

Fits the AppShell, works one-handed on mobile, and in both themes. Don't animate the editable value. Restrained motion between cards, respecting reduced motion.

## Tests

Vitest for queue selection and the sanity-check rule. Playwright (mobile project): update two stale accounts, skip one, and check the summary and that the sheet shows the new balances.
