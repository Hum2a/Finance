---
'@finance/shared': minor
'@finance/api': minor
'@finance/web': patch
---

Extend the attention centre with data-quality review items: bills missing a payment method or funding source, possible duplicate active bills, cards with no Direct Debit recorded or a promo rate with no end date, payroll payments missing gross pay or PAYE in records-mode tax years, and a wholly empty goals/forecast setup. Items only flag for review; nothing is cancelled, merged or inferred automatically. `GET /api/attention` now also requires income and planning read for API tokens.
