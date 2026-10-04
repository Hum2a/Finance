---
'@finance/shared': minor
'@finance/db': minor
'@finance/api': minor
'@finance/web': minor
---

Add opt-in daily 1p challenges for manual non-ISA cash accounts. Catch up missed days when opening or revisiting the app, without a cron job, using integer-pence calculations and an atomic per-account cursor. Preserve statement balances and label generated deposits as assuming bank payments succeeded. Include pause/resume, configurable dates and increments, and backup/restore compatibility.
