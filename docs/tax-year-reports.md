<p align="right"><a href="README.md">Guides</a> · <a href="../README.md">Finance</a></p>

# Tax-year reports

Open **Reports** to view the tax year that most recently ended. The picker changes the report URL (`/reports/2025-26`), so a year can be bookmarked. Use **Print / save PDF** for a plain paper layout, or **Download CSV** for one spreadsheet with a `section` column and integer-pence amounts.

Reports compose the existing shared activity, ISA, LISA, PSA, freelance and carry-forward helpers. Only posted payments dated within the selected tax year are included; plans and forecast accruals are excluded. Interest follows its payment date, including 5 April in the ending year and 6 April in the next. Archived accounts remain included; permanently deleted records cannot be reconstructed.

Balances are the last statement on or before each 5 April, with statement dates shown. Missing statements remain unknown. Accounts opened mid-year have no opening balance, and net change requires both balances. A future opening date or unfinished year's closing date is never populated from today's balance.

ISA subscriptions retain flexible-ISA treatment and the relevant year's limits. Government bonuses and formal transfers do not use allowance. LISA bonuses credited during the year are separate from entitlement and outstanding bonus on that year's contributions at the year-end cut-off. PSA uses the recorded tax band; without one, the report asks for it instead of inventing an allowance. Unknown other income assumes no starting-rate or unused personal-allowance relief.

Freelance income uses paid dates and expenses use spent dates (cash basis). Employment uses the selected received-payroll or legacy yearly-total basis; missing gross/PAYE remains explicit in report notes. Recorded-payroll monthly equivalents are averages of received annual totals, not forecasts. Tax paid **during** the tax year is separate from all recorded payments **towards** that year's liability, including payments after the year ended. The latter total is current through the generation date. Figures summarise recorded data and are not a complete tax return or tax advice.

`GET /api/reports/:taxYear` returns the shared report contract. Append `.csv` for the download. Both accept dash years or an encoded slash, validate against the shared tax-year schema, require authentication, query by `user_id`, and disable caching. CSV strings are escaped through the existing helper and spreadsheet formula text is neutralised. Reports are computed and require no database migration.
