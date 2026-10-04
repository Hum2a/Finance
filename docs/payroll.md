# Payroll and contract payments

Open Income and use **Jobs, payroll & contracts**. This brings regular employment, a second payroll, short PAYE roles and self-employed receipts into one received-payment list. Filter by source or search by role, client or month. Existing invoices, expenses, tax payments, tax estimates, tax-pot settings and yearly salary entries remain available.

## Add a role once

Choose **Add role or payroll**. Enter its name and start date, then choose monthly or irregular payments. **Salary input** offers an annual salary with a take-home calculator or monthly amounts from your payslip. Monthly roles have a payday; month end adjusts to February and shorter months. In manual mode, optional payslip defaults accept monthly gross or annual contract gross, monthly PAYE and an end date. Neither salary entry creates received income.

The source offers **Review missing months** for past scheduled dates. Tick only months that were actually paid, correct receipt dates and amounts, then save the selection together. The first or last partial month is flagged and its amounts are initially blank. Annual mode offers **Estimate partial month (calendar days)** as an explicit approximation using inclusive start/end dates; check the employer's actual proration. Business-day shifts and assigned tax codes are not guessed. Future scheduled pay appears as expected context and is never automatically posted.

## Annual salary and take-home

Enter the exact yearly contract salary once. The live monthly breakdown separates gross salary, gross for tax, Income Tax, employee NI, pension and loan deductions. Optional settings cover pension contributions on full salary or qualifying earnings, salary sacrifice/net-pay/relief-at-source arrangements, NI categories A/B/C/J, student plans 1/2/4/5, a separate postgraduate loan and after-tax monthly deductions. Pension defaults to zero; enter your own contribution. For relief at source, the percentage includes the provider's basic-rate top-up; the cash deduction is smaller and extra tax relief is not added to the preview.

The calculator uses shared, sourced [2024/25](https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2024-to-2025), [2025/26](https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2025-to-2026) and [2026/27](https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027) rules. PAYE is approximated by annual bands allocated to a steady monthly payment; NI uses monthly thresholds and each loan repayment rounds down to whole pounds. Pension treatment follows [GOV.UK pension relief](https://www.gov.uk/tax-on-your-private-pension/pension-tax-relief) and [salary-sacrifice guidance](https://www.gov.uk/guidance/salary-sacrifice-and-the-effects-on-paye). Loan earnings use the [NI earnings basis](https://www.gov.uk/hmrc-internal-manuals/collection-of-student-loans-manual/cslm17055). Future years clearly assume 2026/27 rates. Plan 5 before 2026/27 and unsupported custom codes produce unknown take-home, not a fabricated amount.

S/C tax-code prefixes select Scottish/Welsh treatment. Otherwise the chosen region applies. Unknown codes assume this role receives the standard allowance and income taper; recorded numeric codes use their encoded allowance, with a warning for high incomes. BR and regional higher-rate codes support second payrolls. Each employer's NI and loan deductions are estimated independently. Previous-job earnings, cumulative PAYE, unused allowance, refunds, benefits, bonus schedules and employer payroll rounding are not reconstructed; these can materially change a payslip, especially after a mid-year start. The existing tax-return estimator retains its documented scope, including its treatment of pension relief.

Full-month reviews start with calculated amounts and remain editable. **Use salary estimate** recalculates a draft for its receipt tax year and selected code; it replaces that draft only when selected. Earlier saved payments remain untouched when salary/defaults change. Editing a saved month always opens its saved values, including manual overrides. Gross for tax is used in estimated payment drafts after any salary-sacrifice/net-pay pension reduction.

Calculated months retain **estimated amounts** until **These amounts match my payslip** is checked. You may save a received payment while its amounts remain estimated and correct it later; history and take-home totals retain an estimate warning. Estimated gross/PAYE stay out of tax totals, PSA and reports, and incomplete-data reminders remain suppressed. Confirm individual payslips to include their corrected gross/PAYE. Saving the annual salary alone never creates a payment or adds a yearly total to tax calculations.

Use **Record payment** for bonuses, one-off payroll or a payment with a different date. An optional pay month prevents a second regular entry for the same source/month; leave it blank for extra or irregular payments. Defaults reuse the source's usual values, or the last payment when no default exists. Edit received payments to add missing details or correct dates and amounts. Deleting a payment updates totals and makes its regular month available for review again.

Archive an old source to stop its suggestions while retaining income history. Its Edit role dialog can restore it. An end date stops later-month suggestions but still allows a final payment received after the role ended. Changing defaults affects suggestions, never previously recorded pay.

## Net pay, gross pay and PAYE

Each role has an optional **Default tax code**. The searchable dropdown includes common codes, emergency variants and Scottish/Welsh codes, with short descriptions based on [GOV.UK's tax-code guide](https://www.gov.uk/tax-codes/what-your-tax-code-means) and [emergency-code guide](https://www.gov.uk/tax-codes/emergency-tax-codes). Choose **Enter another tax code** for a different allowance, K code or emergency suffix. Copy the code from the payslip; the picker does not decide which code HMRC should assign. Unknown codes can remain **Not recorded / unknown**.

Every received payment keeps its own **Tax code on this payment**, visible in payment history and searchable there. New payments and missing-month reviews start with the role's default, but each month can be changed independently. Check historical payslips: a current default may differ from a previous month's code. Changing a default never updates existing receipts, including receipts without a recorded code. Code selection alone never rewrites a payment's amounts; **Use salary estimate** explicitly recalculates an annual-mode draft. Tax totals continue to use confirmed gross and actual PAYE.

Start with what reached the bank if that is all you know. Gross pay and PAYE income tax can be added later. **No PAYE deducted** explicitly records zero; leaving it blank means unknown. Gross-only records are also supported, with missing take-home shown separately. National Insurance, pension and other deductions are not PAYE income tax, and take-home is never assumed to equal gross. This separation follows the employment information described in [HMRC's employment guidance](https://www.gov.uk/guidance/help-with-employment-on-your-self-assessment-tax-return).

Tax uses received payments by their London receipt tax year, across all payroll sources. PAYE contracts use employment income; Class 4 remains on self-employed profit. Multiple employments contribute to combined employment income, as described in [GOV.UK's multiple-job guidance](https://www.gov.uk/guidance/how-tax-works-if-you-have-more-than-one-job). The existing estimator's scope and assumptions still apply.

Incomplete gross/PAYE details produce a clear warning. Tax and tax-pot figures then describe known amounts only, not a complete bill. PSA assumptions and tax-year report notes retain that limitation. Amount-based tax/tax-pot reminders are suppressed while relevant payroll details are missing; filing and MTD date reminders remain. Production schedules are still disabled.

## Self-employed contract receipts

Choose **Record contract pay**, select an existing client or enter a new name, then record the received amount, date and optional note. This saves a paid income record and any new client together. It uses an internal reference and receipt date for the initial invoice dates; edit actual invoice details in Invoices where needed. Regular invoicing, unpaid/draft/void states and marking an invoice paid continue to work. For contract work paid through an agency's PAYE payroll, use a payroll source instead.

Income records do not automatically change a savings-account balance, create contributions or ISA subscriptions. Continue to record movements or bank statements in Payments.

## Existing yearly totals

For each tax year, **Use payments** selects gross/PAYE from received payroll records. **Use yearly total** selects the legacy manual salary and PAYE. They are alternatives, so logging payments never adds them again on top of a yearly total. Existing manual salary stays selected until changed. Saving yearly salary in the alternative form selects that basis; saving only tax-pot/earlier-return preferences preserves the current basis. Manual monthly entry retains its original twelve-month meaning.

## Data and maintenance

`payroll_sources` and `payroll_payments` are user-owned, with forced RLS and a composite source/user foreign key. `salary_record_mode_by_year` retains per-year basis selection. The shared `payroll.ts` helpers own suggestions, actual aggregation and legacy resolution. The common reminder context feeds resolved employment income to Self Assessment, PSA, reports and the tax pot, while the editing response retains raw manual preferences.

`POST /api/payroll/payments/bulk` accepts a generated request ID and up to 36 payments. Selected rows and audit commit atomically; regular-month uniqueness and stable retry IDs prevent duplicate saves. Source/payment edits, deletion and archiving use authenticated scoped routes. Quick contract receipts also use a stable request ID. Notes and payslip details are excluded from audit detail.

Version 4 JSON backups add optional `payrollSources` and `payrollPayments` as a complete pair. Older backups without either preserve existing payroll. Restores validate duplicate IDs/months and source links, rewrite ownership and replace the pair atomically. CSV ZIP contains both tables and the per-year salary basis preference, including source `usualTaxCode`/`salaryEstimate` and payment `taxCode`/`amountsEstimated`. Older payroll backups default codes/settings to null and estimated provenance to false. API updates that omit a new field preserve it; explicit null clears nullable fields. Codes are normalised to uppercase and single spaces, limited to 24 characters, and contain only letters, numbers and spaces. Calculator settings and payslip details are excluded from audits.

Migration `0020_redundant_odin.sql` adds the payroll tables, constraints, RLS/grants and preference; `0021_crazy_dragon_man.sql` adds nullable tax codes; `0022_smart_lady_bullseye.sql` adds annual settings and estimated provenance. Apply pending migrations through the normal migration process before deploying. Generating and testing locally does not migrate production.
