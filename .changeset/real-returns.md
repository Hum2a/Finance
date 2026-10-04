---
'@finance/shared': minor
'@finance/db': minor
'@finance/api': minor
'@finance/web': minor
---

Show real returns after inflation. CPI (ONS series D7G7) is stored as a reference rate, refreshed by a Settings button and the daily cron alongside the base rate, with manual entry when the ONS is unavailable. Accounts get an optional "Real rate" column and a drawer line, the dashboard rate panel shows CPI with its month and the real blended cash rate (warning colour when negative), and "Where the growth came from" adds growth after inflation with deposits removed. Apply migration 0007_cpi_reference_rates before publishing.
