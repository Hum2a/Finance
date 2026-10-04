---
'@finance/shared': minor
'@finance/db': minor
'@finance/api': minor
'@finance/web': minor
---

Add rate health: balance-weighted blended AER (overall, cash only, and per type), the Bank of England base rate (refreshed from series IUDBEDR, with manual entry when the fetch fails), spread over base in the Accounts sheet and drawer, manual best-available benchmarks with "checked N days ago", and the yearly cost of idle cash with a "Biggest wins" list ranked by pounds lost. Reference rates are in the CSV export and the version 2 JSON backup. Apply migration 0003_reference_rates before publishing.
