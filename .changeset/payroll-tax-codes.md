---
"@finance/web": patch
"@finance/api": patch
"@finance/shared": patch
"@finance/db": patch
---

Record a tax code on each received payroll payment using a searchable dropdown with common, emergency, Scottish, Welsh and custom codes. Payroll defaults initialise new payments without rewriting history; exports and backups preserve both fields, and tax estimates continue to use recorded PAYE.
