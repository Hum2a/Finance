# 09 · Interest earned report

Show how much interest I've actually earned, and compare it with what the rates said I should earn.

## Data

- Actual: `contributions` with `kind = 'interest'` (logged on the Activity page).
- Expected: from `rate_history` and balances. For each account and day, the balance (from `activityBalances` / carry-forward) earns `aerBps` converted to a daily rate. Sum per month. For regular savers reuse `projectRegularSaverInterest`.
- Accrued-not-paid: for accounts paying annually or at maturity (prompt 04's `interest_payment` column if present), estimated interest accrued since the last payment.

## Logic (`packages/shared/src/interest-earned.ts`)

Per account, provider, and month/tax year: actual, expected, difference, and accrued-not-paid. Interest maths may use floats internally but results must be rounded to integer pence at the end of each period, with the rounding rule documented. Accounts with missing rates or balances return null expected values, not zero.

## UI

A dashboard tab or new page "Interest":
- Headline: interest earned this tax year, last 12 months, and all time.
- Stacked monthly bar chart by provider (follow the existing chart styling and the dataviz conventions in the repo).
- A table per account: actual vs expected with the gap highlighted when actual is more than 5% below expected (likely a missed rate change or unlogged interest).
- Accrued-not-paid total, with which accounts it's sitting in.

## Tests

Vitest: daily accrual on a constant balance matches the AER over a year within a penny, a rate change mid-month, a missing balance returns null. Playwright: the page renders with seeded interest entries.
