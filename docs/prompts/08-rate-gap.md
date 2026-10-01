# 08 · Rate gap: blended AER, base rate, cost of idle cash

Show how well my money is working, and put a pounds-per-year figure on money sitting below the best rate I could get.

## Blended AER

Balance-weighted AER across accounts with a known rate and a positive balance: Σ(balance × aerBps) / Σ(balance), in basis points, rounded. Show it overall, for cash only (excluding stocks & shares ISA), and per account type.

## Bank of England base rate

- Add a `reference_rates` table: id, user_id, kind (`boe_base`), rate_bps, effective_from. User-scoped like everything else.
- A daily step in prompt 02's cron (or an authenticated "Refresh" button if 02 isn't built) fetches the base rate server-side from the Bank of England database (series `IUDBEDR`). If the fetch fails or is blocked, keep the last value and allow manual entry in Settings. Never block the page on it.
- Show each account's spread over base rate in the Accounts sheet (optional column) and the drawer.

## Benchmarks and cost of idle cash

- In Settings, let me enter a benchmark "best available" AER per account type (easy access, notice, cash ISA, fixed 1-year), with the date I last checked. There is no free best-buy API, so this is manual. Show "checked 47 days ago" so stale benchmarks are visible.
- Cost of idle cash = for each movable account below its type's benchmark, balance × (benchmark − AER) for a year, in pence, rounded per account. Movable means easy access, current account, and cash ISA (if flexible or transferable). Exclude fixed terms until maturity and regular savers (deposits are capped). For notice accounts, include them but label the notice period.
- Replace or extend the "Lowest AER" list with a "Biggest wins" list sorted by annual pounds lost, not by rate.

## UI

A "Rate health" dashboard panel: blended AER, base rate, spread, cost of idle cash per year, and the top three moves (from → benchmark, £/year). Use Magic UI number transitions for the headline figures, with the exact amount exposed to assistive technology.

## Tests

Vitest: blended AER weighting, null rates excluded, fixed term excluded from cost, rounding. Playwright: set a benchmark and see the panel update.

Migration, CSV/backup inclusion, and an AGENTS.md update for the new table.
