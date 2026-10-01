# 06 · Freelance income and tax pot

I'm a self-employed freelance developer. Add income tracking, a running tax estimate, and a "tax pot" that shows whether I've set aside enough, with Self Assessment payment dates.

This is a new area of the app, separate from savings, but it lives in the same app and follows every hard rule (pence, Europe/London, user_id on every table, per-request DB).

## Rules (verify each on gov.uk; keep them in a per-tax-year config table with source URLs; never hard-code inside logic)

- Personal allowance £12,570, tapering by £1 per £2 of adjusted net income over £100,000.
- Income tax bands for non-savings income (basic 20%, higher 40%, additional 45%, with thresholds as published for each year).
- Class 4 NI: main rate on profits between the lower and upper profits limits, a lower rate above. Class 2 is no longer compulsory. Check the current rates.
- Payments on account: two, each 50% of the previous year's liability, due 31 January in the tax year and 31 July after it. Not required if last year's Self Assessment liability was under £1,000, or more than 80% was collected at source. Balancing payment due 31 January after the tax year ends. Online filing deadline 31 January.
- Making Tax Digital for Income Tax: mandatory from 6 April 2026 for qualifying income over £50,000, from April 2027 over £30,000. Quarterly updates are due on the 7th of August, November, February and May. Store the thresholds per tax year; show MTD deadlines only when my income for the relevant base year is over the threshold.

## Data

- `clients`: id, user_id, name, notes, archived_at.
- `invoices`: id, user_id, client_id, number, issued_on, due_on, paid_on (nullable), amount_pence, status (`draft` | `sent` | `paid` | `void`), notes. Income is recognised when paid; add a `basis` setting later if I want accruals. For now cash basis, documented.
- `business_expenses`: id, user_id, spent_on, amount_pence, category (allowable expense categories as a fixed list), description.
- `tax_payments`: id, user_id, tax_year, kind (`payment_on_account_1` | `payment_on_account_2` | `balancing` | `other`), paid_on, amount_pence.
- `user_settings`: add `tax_pot_account_id` (one of my savings accounts) and `previous_year_liability_pence_by_year` for payment-on-account maths where the app has no prior year.

## Logic (`packages/shared/src/self-assessment.ts`)

- Profit for a tax year = paid invoices − allowable expenses (cash basis, by `ukTaxYear` of the paid/spent date).
- Estimated liability: income tax on profit plus savings income tax (reuse prompt 04's PSA function if present, so savings interest above the PSA is included) plus Class 4 NI.
- Payments on account due for next year, and the balancing payment.
- Set-aside target to date = estimated liability for the current year so far (pro-rata isn't needed: tax on profit earned so far) + unpaid amounts for the previous year.
- Tax pot health = latest balance of `tax_pot_account_id` − (amount owed and due in the next 12 months). Show surplus or shortfall.
- A suggested set-aside percentage for the next invoice = marginal combined rate at my current profit level.

## UI

New "Income & tax" section in `AppShell` with:
- Invoices list with status and filters, add/edit dialog, mark as paid (date defaults to today, Europe/London).
- Expenses list with add/edit.
- A tax-year summary: income, expenses, profit, estimated income tax, Class 4, savings tax, total, already paid, still due.
- A timeline of upcoming payment and filing dates with amounts (31 Jan, 31 Jul, MTD quarterly dates when applicable).
- Tax pot card: balance vs needed, surplus/shortfall, and "set aside x% of your next invoice".
- Dashboard: a compact "Tax pot" card linking to the section.

## Reminders

If prompt 02 exists: 30 and 7 days before each payment/filing date, invoices overdue by 14+ days, and when the tax pot falls short.

## Tests

Vitest: profit and tax across band boundaries, personal allowance taper, Class 4, payments on account including the under-£1,000 exemption, tax-year attribution on 5/6 April. Playwright: add a client and an invoice, mark it paid, and see the tax summary and pot update.

Add every table to the CSV export and the JSON backup (bump version, keep older restores working). Update AGENTS.md (new tables and rules) and run `npm run agents:sync`.

Note in the UI that figures are estimates, not tax advice.
