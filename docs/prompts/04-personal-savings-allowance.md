# 04 · Personal Savings Allowance tracker

Track interest from non-ISA accounts against my Personal Savings Allowance (PSA) for each tax year, and project whether I'll go over by 5 April.

## Rules to encode (verify on gov.uk, keep in a per-tax-year config table with source URLs)

- PSA: £1,000 basic-rate taxpayer, £500 higher-rate, £0 additional-rate.
- Starting rate for savings: up to £5,000 at 0%, reduced £1 for every £1 of other (non-savings) income above the personal allowance. Gone once other income reaches personal allowance + £5,000.
- Personal allowance £12,570, tapering above £100,000 of adjusted net income.
- Savings income tax rates: the November 2025 Budget announced savings income rates rising by 2 percentage points from 2027/28. Check the confirmed rates and store them per tax year. Do not hard-code 20/40/45.
- Interest counts in the tax year it is paid or credited to the account, not when it accrues. Fixed-term and regular-saver interest paid at maturity all lands in the maturity tax year. Interest paid annually lands on each payment date.
- ISA interest never counts.

## Data

- Actual interest is `contributions` with `kind = 'interest'` on non-ISA accounts, grouped by `taxYear`. Prompt 01's Activity page is how I log it.
- Add to `user_settings`: `tax_band_by_year` (jsonb or a small child table: tax year → `basic` | `higher` | `additional`) and optional `other_income_pence_by_year` for the starting-rate calculation. If prompt 06 (freelance income) exists, use its estimated profit for the tax year instead of the manual figure.

## Projection (pure function in `packages/shared/src/psa.ts`)

For the current tax year, sum:

1. interest already paid (posted interest entries)
2. planned interest entries
3. projected interest that will be paid before 5 April from accounts with no logged interest for that period:
   - easy access and notice: assume monthly payment unless the account says otherwise. Add an `interest_payment` column on `accounts` (`monthly` | `annually` | `at_maturity`, default `monthly`) and expose it in the account drawer.
   - fixed term and regular savers: the whole interest lands on `maturesOn`. Reuse `projectRegularSaverInterest` and the rate history.

Return: allowance, starting-rate band available, used, projected total, projected excess, and estimated tax on the excess at the year's rate. Also return the accounts contributing most, and any maturity that would tip me over with its date.

## UI

- A dashboard panel "Personal Savings Allowance 2026/27": used vs allowance meter, projected by 5 April, and an amber state when projected to exceed. A short list of the accounts driving it, and maturities that land before 5 April.
- A Settings section for tax band per year (and other income if prompt 06 isn't built).
- In the account drawer, show the interest payment setting and "Taxable interest: counts toward PSA" for non-ISA accounts.

## Reminders

If prompt 02 exists, add a reminder when the projection first crosses 80% and 100% of the allowance.

## Tests

Vitest: basic vs higher band, starting rate with low other income, regular saver maturing 3 April vs 7 April (different tax years), ISA interest excluded, projected excess and tax. Playwright: panel renders amber when seeded interest exceeds £500 with band = higher.

Add the new column with a migration (`npm run db:generate`), include it in CSV export and the JSON backup (bump the backup version and keep restoring older versions), and update AGENTS.md.
