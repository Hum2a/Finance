---
'@finance/shared': minor
'@finance/db': minor
'@finance/api': minor
'@finance/web': minor
---

Add a Spending page fed by Monzo and Emma CSV exports. Files are parsed in the browser with an editable column mapping (auto-detected, savable as presets), a preview of parse errors, already-imported rows and possible duplicates, and categories from rules or the file. Imports are idempotent and never create savings records. The page shows monthly spending by category with month-over-month change, top merchants, income, money moved to savings and the savings rate; a searchable transaction list with inline recategorising and "always categorise this merchant" rules; optional links from transfers to existing savings movements; and monthly budgets. Transactions export as a streamed CSV and are included in the JSON backup. Apply migration 0009_spending before publishing.
