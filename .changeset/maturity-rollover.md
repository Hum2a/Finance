---
'@finance/shared': minor
'@finance/db': minor
'@finance/api': minor
'@finance/web': minor
---

Add a maturity rollover flow. Matured fixed terms and regular savers show a "Matured – what next?" banner in the Accounts sheet and on the dashboard. The dialog pre-fills the projected final balance, can log the interest, and moves the money to an existing account or a new one in a single transaction (with an ISA transfer option when both sides are ISAs). The matured account keeps its history, is hidden behind a "Show matured" toggle, and its drawer links to the account it rolled into ("Continues from" on the other side). Apply migration 0008_account_rollover before publishing.
