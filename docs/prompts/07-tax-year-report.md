# 07 · Tax-year report

Generate an end-of-tax-year summary I can use when filing Self Assessment and keep for records.

## Content (for a chosen tax year, default the one that just ended)

1. Interest received per account (non-ISA), with provider, and total. This is what goes on the Self Assessment savings section.
2. ISA interest per account (for my records, not taxable).
3. ISA subscriptions by ISA type and account, against the limits for that year (use prompt 03's per-year limits if present).
4. Lifetime ISA contributions and government bonus (if prompt 05 exists).
5. PSA used and any excess (if prompt 04 exists).
6. Freelance income, expenses, profit, and tax paid (if prompt 06 exists).
7. Opening and closing balance per account (latest snapshot on or before 5 April each year, via the carry-forward helpers) and net change.

Each section only appears if its data or feature exists. Never show fabricated or placeholder figures; an empty section says "Nothing recorded".

## Delivery

- A `/reports/:taxYear` page in `AppShell`, print-friendly (a print stylesheet that drops nav and backgrounds), with a tax-year picker.
- `GET /api/reports/:taxYear.csv` returning one CSV with a section column, reusing the existing CSV helpers in `apps/api/src/export/csv.ts`.
- `GET /api/reports/:taxYear` JSON used by the page. Validate the tax year with the existing `YYYY/YY` pattern (URL-encode the slash or use `2026-27` in the path and convert).

## Logic

Pure functions in `packages/shared/src/report.ts`, composing existing helpers (`activityTotals`, `activityIsaSubscriptions`, `summariseIsaAllowance`, `carryForwardBalances`). No new maths where a helper exists.

## Tests

Vitest for the report builder (interest on 5 vs 6 April, an account opened mid-year, an archived account with interest still included). Playwright: open the report, switch year, download the CSV.
