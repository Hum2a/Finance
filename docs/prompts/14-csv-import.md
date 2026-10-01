# 14 · CSV import for spending (Emma and Monzo)

Import transaction CSVs from Emma and Monzo so the app covers my current account and spending, not just savings. This is separate from savings contributions: per `docs/decisions/2026-10-01-open-banking-ais.md`, imported transactions must not create contributions or ISA subscriptions automatically.

## Data

- `transactions`: id, user_id, account_id (my current account rows in `accounts`), posted_on (date), amount_pence (negative = money out), description, merchant, category_id, source (`emma_csv` | `monzo_csv` | `manual`), external_ref, import_id, notes. Unique on (user_id, source, external_ref) when external_ref is set, so re-importing is idempotent. Without a ref, de-duplicate on (account, date, amount, description) and show possible duplicates for review.
- `categories`: id, user_id, name, colour, parent_id, kind (`spending` | `income` | `transfer`). Seed a sensible default set I can edit.
- `category_rules`: id, user_id, match (`contains` | `equals` | `regex`), pattern, field (`description` | `merchant`), category_id, priority.
- `imports`: id, user_id, filename, source, row_count, imported_count, created_at.

## Import flow

1. Upload a CSV on a new "Spending" page. Parse in the browser, then send validated rows to `POST /api/imports` (Zod schema in `@finance/shared`; cap rows per request and batch).
2. Column mapping step: auto-detect Monzo and Emma exports by header names, but always show the mapping (date, amount or money-in/money-out pair, description, merchant, category, reference) and let me fix it. Save mappings as presets. Do not assume a fixed format; check real exports.
3. Preview with parse errors per row, duplicates, and categories from source or rules. Then confirm.
4. Dates parse to calendar dates in Europe/London. Amounts parse from decimal strings to integer pence without floats. Reject non-GBP rows with a clear message.
5. Transfers between my own accounts (e.g. Monzo → Chase Saver) get category kind `transfer` and are excluded from spending totals. Offer to link one to an existing savings transfer, never create one.

## Spending UI

- Monthly spending by category (bar or treemap), month-over-month change, top merchants, income vs spending, savings rate (money moved to savings ÷ income).
- Transaction list with search, filters, inline category change, and "always categorise this merchant as…" which creates a rule.
- Budgets per category per month (optional table `budgets`) with progress.

## Tests

Vitest: Monzo and Emma sample CSVs (write small fixtures by hand, no real data), money parsing, duplicate detection, rule priority. Playwright: upload a fixture, map columns, import, recategorise one merchant.

Migration, CSV/backup inclusion (transactions can be large; stream the CSV export), AGENTS.md update.
