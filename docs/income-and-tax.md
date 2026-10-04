<p align="right"><a href="README.md">Guides</a> · <a href="../README.md">Finance</a></p>

# Income and tax

`/income` records freelance clients, invoices, allowable business expenses and payments to HMRC. Income is recognised on the invoice's **paid date**, expenses on the **spent date**: this is cash basis. The summary is an estimate, not tax advice, and uses England, Wales and Northern Ireland bands. Estimates are available from 2024/25; future unconfirmed annual tax/NI rules use the latest known rates and are labelled assumed.

Choose a cash savings account as the tax pot and record its balance in Accounts or Activity. The pot reads the latest statement snapshot through `latestBalancesForUser`, then reconciles posted movements using `activityBalances`, exactly like the account overview. Same-day statement balances already include that day’s movements; planned and future entries do not fund the pot. It shows two separate numbers:

- Reserve target to date: unpaid estimated tax on profit already earned, plus the unpaid previous-year bill.
- Bills due within 12 months: unpaid payments on account and balancing payments, including overdue bills. The surplus/shortfall compares this number with the pot's recorded balance.

Use **Jobs, payroll & contracts** to add each employment or PAYE contract once, then review missing months or record an irregular payment. Start/end dates and usual amounts make suggestions; partial months need actual amounts and future pay stays outside received income. Take-home pay is separate from gross pay and PAYE. Missing payslip details are flagged, not inferred. See [Payroll and contract payments](payroll.md) for the full workflow.

Choose a default tax code per payroll and override it on each received payslip using the searchable dropdown or custom entry. Historical codes stay with their payment when a default changes. Unknown codes remain blank, and the tax estimate uses actual recorded PAYE rather than calculating deductions from a code. Codes are included in backups and CSV exports.

Annual salary mode calculates a monthly take-home suggestion with employee NI, pension and loan options. Edit each month independently; saved overrides survive salary changes. Calculated amounts remain labelled estimates until their payslip is confirmed. Estimated gross/PAYE stay outside tax totals, PSA and reports. See the payroll guide for supported years, tax-code assumptions, partial-month proration and the distinction between this preview and the tax-return estimate.

Existing yearly salary entries remain available under **Yearly salary total (alternative to payment records)**. Monthly entry still means twelve equal months, stored as a yearly total. Choose **Use payments** or **Use yearly total** for the selected tax year; the two are never added together. Existing yearly totals remain selected until you switch, and unrelated tax-preference saves preserve that choice. Income tax uses the selected employment gross plus freelance profit. PAYE reduces the amount still to set aside and counts toward tax collected at source; do not enter it again in the other source-deduction field. Class 4 remains on freelance profit only. Class 1 National Insurance is not part of the estimate. Savings-interest relief treats other income as salary plus freelance profit when either is recorded.

Paid invoices, allowable expenses, posted taxable savings interest, recorded tax payments and the salary entered for the year determine the summary. ISA interest, planned interest, estimated future interest, unpaid invoices and future-dated cash are excluded. Income tax and savings tax use progressive bands; starting-rate/PSA relief is shared with the interest tracker. Class 4 is calculated separately. Each tax component is rounded half a penny upward to integer pence. Losses are shown as negative profit, but historic loss relief is not estimated. Logged freelance profit overrides the interest tracker's manual non-savings-income figure for a year with records; its selected tax band remains editable in Settings.

Historic HMRC liability maps use the **actual liability tax year**, not the date paid. Enter income tax plus Class 4 **before** payments on account and deductions at source; record source deductions separately. Enter zero for a known zero bill, or leave blank to use logged records. Missing historic data is explicitly labelled unknown. POAs are half the preceding year's net liability unless it is below £1,000 or strictly more than 80% was collected at source. Designated payments settle their matching instalment; remaining credits settle older unpaid instalments once. Balancing payments deduct the expected advances, with unpaid advances kept as separate obligations. Confirm reductions, refunds and credits with HMRC.

MTD uses gross qualifying self-employment **and property** income from the relevant earlier return, not profit. An explicit HMRC gross-income figure overrides potentially incomplete invoices. Current verified phase-in: over £50,000 in 2024/25 for 2026/27, over £30,000 in 2025/26 for 2027/28, and over £20,000 in 2026/27 for 2028/29. Updates are due 7 August, 7 November, 7 February and 7 May. The app records dates; submission requires HMRC-compatible software. Continuing obligations, exemptions and other income sources should be checked with HMRC.

The reminder handler can send individually configurable reminders 30 and 7 days before payment and filing dates, once when a sent invoice becomes 14 days overdue, and at most once in seven days for a tax-pot shortfall. It uses the per-user delivery log, leases, error isolation and escaped email templates. Production cron is empty, so those emails wait until a schedule is added again. A test send from Settings still works. See [Email reminders](email-reminders.md).

Authenticated routes include `GET /api/income?tax_year=2026/27`; client and invoice POST/PATCH; client DELETE archives; `POST /api/invoices/:id/paid`; business-expense POST/PATCH/DELETE; tax-payment POST/DELETE; payroll-source POST/PATCH/DELETE and restore; payroll-payment bulk POST/PATCH/DELETE; and quick contract-payment POST. Preferences use `/api/settings`. All queries and writes filter by `user_id`; client, payroll-source and tax-pot references must belong to that user. Edits record scoped audit events without note bodies.

Version 4 JSON backups include clients, invoices, business expenses and tax payments as one complete group. Payroll sources and payments form a separate optional complete pair; older backups preserve them when omitted. Versions 1–3 still restore, preserving omitted income data and new preferences. The tax-pot link is retained only if its cash account survives the restore. CSV ZIP exports include all six income/payroll tables and preference columns. Notification delivery state remains CSV-only. Migration `0016_smooth_lilandra.sql` adds freelance tables; `0020_redundant_odin.sql` adds payroll and per-year basis selection; `0021_crazy_dragon_man.sql` adds optional payroll tax codes; `0022_smart_lady_bullseye.sql` adds annual salary settings and estimated-amount provenance. Generated migrations are not applied to production automatically.

GOV.UK sources are retained in `SELF_ASSESSMENT_SOURCES` and each per-year configuration:

- [Income tax allowances and bands](https://www.gov.uk/government/publications/rates-and-allowances-income-tax/income-tax-rates-and-allowances-current-and-past)
- [Self-employed National Insurance](https://www.gov.uk/self-employed-national-insurance-rates)
- [Payments on account](https://www.gov.uk/understand-self-assessment-bill/payments-on-account)
- [Self Assessment deadlines](https://www.gov.uk/self-assessment-tax-returns/deadlines)
- [MTD eligibility and start dates](https://www.gov.uk/guidance/find-out-if-and-when-you-need-to-use-making-tax-digital-for-income-tax)
- [MTD quarterly updates](https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/send-quarterly-updates)
- [Allowable expenses](https://www.gov.uk/expenses-if-youre-self-employed)
- [Cash basis](https://www.gov.uk/simpler-income-tax-cash-basis)
