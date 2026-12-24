# CI Smoke Playwright & Visual Regression Matrix (PRJ-2139)

This document defines the recommended minimal Playwright smoke subset for CI without increasing default test duration excessively.

## Viewports & Themes
- **Desktop**: `1440×900` (light + dark)
- **Mobile**: `390×844` (light + dark)

## Smoke routes
1. `/` (Today / Overview) — renders KPI cards and zero console/page errors
2. `/accounts` — renders account table and opens quick-update modal without native browser dialogs
3. `/bills` — renders upcoming bills list and due filters
4. `/credit` — renders card cards/promo dates
5. `/settings/data` — renders export/backup controls

## Notes
- Use deterministic seeded data and fixed `Europe/London` clock in Playwright fixtures.
- Do not run Playwright against production or real user tokens.
