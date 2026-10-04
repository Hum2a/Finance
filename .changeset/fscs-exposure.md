---
'@finance/shared': minor
'@finance/db': minor
'@finance/api': minor
'@finance/web': minor
---

Add an FSCS deposit protection check. Providers can share a banking licence group (set in Settings, with a link to the FCA register), and the dashboard shows each institution's cash against the £120,000 limit (amber over 80%, red over it), excluding investments. Providers over the limit get a chip in the Accounts sheet, and a one-off email reminder is sent when a group first goes over. Apply migration 0006_provider_licence_group before publishing.
