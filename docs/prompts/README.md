# Feature prompts

> Historical briefs. What the app does today is in the [guides](../README.md).

One prompt per feature, ready to paste into a coding agent (or say "implement docs/prompts/04-personal-savings-allowance.md"). Each assumes the agent follows `AGENTS.md`: hard rules, the UI standard, and the editing checklist.

Every prompt also implies:

- new tables have `user_id` and every query filters by it
- migrations through `npm run db:generate`, then `npm run db:migrate`
- new tables appear in `/api/export/csv` and the JSON backup (bump the backup version, keep restoring older versions)
- Vitest for logic, Playwright for UI (mobile and desktop)
- `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run test:e2e` pass before finishing
- a changeset
- AGENTS.md updated and `npm run agents:sync` run when rules or tables change

## Suggested order

| # | Prompt | Depends on | Size |
|---|---|---|---|
| 01 | [Activity page](01-activity-page.md) | — | M |
| 02 | [Email reminders and weekly digest](02-reminders-and-digest.md) | — (creates `user_settings`) | M |
| 03 | [ISA limits by tax year](03-isa-limits-by-tax-year.md) | — | S |
| 04 | [Personal Savings Allowance](04-personal-savings-allowance.md) | 01 for logging interest | M |
| 05 | [Lifetime ISA bonus and penalty](05-lifetime-isa.md) | 01 | S |
| 06 | [Freelance income and tax pot](06-freelance-tax-pot.md) | 04 recommended | L |
| 07 | [Tax-year report](07-tax-year-report.md) | best after 04–06 | S |
| 08 | [Rate gap and base rate](08-rate-gap.md) | 02 for auto-fetch | M |
| 09 | [Interest earned](09-interest-earned.md) | 01 | M |
| 10 | [Forecast and goals](10-forecast-and-goals.md) | 05 for LISA bonus | M |
| 11 | [FSCS exposure](11-fscs-exposure.md) | — | S |
| 12 | [Real returns after inflation](12-real-returns.md) | 08 (shares `reference_rates`) | S |
| 13 | [Maturity rollover](13-maturity-rollover.md) | 01 | M |
| 14 | [CSV import for spending](14-csv-import.md) | — | L |
| 15 | [Net worth: pensions and liabilities](15-net-worth.md) | — | M |
| 16 | [PWA and passkeys](16-pwa-and-passkeys.md) | — | M |
| 17 | [Quick update mode](17-quick-update-mode.md) | — | S |

Prompts that touch the same table (`user_settings`, `reference_rates`) tell the agent to create it if an earlier prompt hasn't.

Tax figures in 03–06 were checked on 1 October 2026 against announcements, but each prompt tells the agent to verify on gov.uk and keep the rules in per-tax-year config.
