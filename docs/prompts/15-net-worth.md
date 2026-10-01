# 15 · Net worth: pensions and liabilities

Extend the app from savings to net worth by adding pensions and debts, without changing what "Net savings" means today.

## Data

- Extend `account_type` with: `pension_workplace`, `pension_sipp`, `credit_card`, `loan`, `student_loan`, `mortgage`, `other_liability`. A Postgres enum change needs a migration; check that drizzle-kit generates it correctly (`ALTER TYPE ... ADD VALUE`).
- Add a shared `accountCategory(type)` helper returning `cash` | `investment` | `pension` | `liability`. Use it everywhere instead of ad-hoc type checks.
- Liabilities store the amount owed as a positive `balance_pence` in snapshots; the category makes them subtract in net worth. Document this clearly and test it.
- Pensions aren't ISAs and aren't FSCS deposits (prompt 11 must exclude them).
- Credit cards: optional `credit_limit_pence` and `statement_day`; loans: optional `apr_bps`, `monthly_payment_pence`, `ends_on`.

## Behaviour

- "Net savings" on the dashboard, ISA maths, rate panels, PSA, and FSCS stay cash/investment only, exactly as now. Add tests that prove existing totals don't change when a pension or credit card is added.
- New "Net worth" headline: cash + investments + pensions − liabilities, with a history chart from snapshots (reuse carry-forward).
- Allocation chart gets a category view.
- Stale balance logic applies to these accounts too; pensions typically update monthly or quarterly, so add a per-account `stale_after_days` (default 30) and use it in `isBalanceStale`.
- The Accounts sheet groups rows by category with subtotals.

## Tests

Vitest: net worth with a liability, savings totals unchanged by pensions/liabilities, per-account stale threshold. Playwright: add a credit card balance and see net worth fall while net savings stays the same.

Update AGENTS.md hard rule 11 to describe the categories, run `npm run agents:sync`, and include the new columns in CSV/backup.
