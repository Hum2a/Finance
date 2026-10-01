# 12 · Real returns after inflation

Show each account's rate after CPI inflation, so I can see which accounts are actually growing my money.

## Data

- Store CPI annual rate in `reference_rates` (create the table as in prompt 08 if needed) with kind `cpi_annual`, `rate_bps`, `effective_from` (first day of the month the figure covers).
- Fetch server-side from the ONS time series for CPI annual rate (series D7G7 in dataset MM23) on the cron from prompt 02, or a manual "Refresh" button. Fall back to manual entry in Settings when the fetch fails.

## Logic

- Real rate = ((1 + AER) / (1 + CPI)) − 1, returned in basis points, rounded. Use the latest CPI figure for current accounts and the CPI for each month for history.
- Real growth of total savings over a range: nominal change minus net deposits, then deflated, so deposits don't look like returns.

## UI

- Optional "Real rate" column in the Accounts sheet and a line in the account drawer.
- On the dashboard rate panel (prompt 08), add CPI and a real blended rate. Negative real rates show in the warning colour.
- Show the CPI month used, e.g. "CPI 3.1% (August 2026)".

## Tests

Vitest: the Fisher formula against known values, negative real rate, missing CPI returns null. Playwright: enter a manual CPI and see real rates appear.
