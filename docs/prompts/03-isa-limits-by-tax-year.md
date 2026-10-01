# 03 · ISA limits by tax year

`ISA_ALLOWANCE_PENCE` in `packages/shared/src/isa-allowance.ts` is one constant: £20,000 overall and £4,000 Lifetime ISA. From 6 April 2027 (tax year 2027/28) the government has announced a separate cash ISA limit of £12,000 for savers under 65, inside the unchanged £20,000 overall limit. Anti-avoidance rules also stop money being moved from a stocks and shares ISA into a cash ISA to get around it. Verify the final rules on gov.uk before writing constants, and cite the source URL in a code comment.

## Change

1. Replace the single constant with a per-tax-year table, e.g. `ISA_LIMITS_BY_TAX_YEAR: Record<string, IsaAllowanceLimits>` keyed by `ukTaxYear` labels. Add `cashPence: number | null` (null = no separate cash limit). Fill every tax year the app might show (from my earliest account's `openedOn` onward) plus 2027/28. For years after the last entry, use the last known limits and mark the result `assumed: true` so the UI can say "limits not yet confirmed".
2. Add a `limitsForTaxYear(taxYear)` helper. Update `summariseIsaAllowance` to return a `cash` bucket when a cash limit applies. Cash ISA subscriptions count toward both cash and overall. Lifetime ISA still counts toward both lifetime and overall.
3. Add a setting for age-dependent rules: store date of birth in `user_settings` (create the table if prompt 02 hasn't yet), and make the cash limit apply only under 65. Without a date of birth, assume the limit applies.
4. Update `GET /api/isa/allowance` and the dashboard ISA panel: when a cash limit applies, show a third meter for "Cash ISA £x of £12,000". Show a short note in 2026/27 that the cash limit drops next tax year.
5. Activity warnings: when an entry would push cash ISA subscriptions over the cash limit, or overall over £20,000, add a warning in `activityWarnings`.
6. Update AGENTS.md hard rule 11 to describe the per-year table instead of the single constant, and run `npm run agents:sync`.

## Tests

- Vitest: 2026/27 has no cash limit; 2027/28 applies £12,000 for a 30-year-old and none for a 66-year-old; an unknown future year falls back with `assumed: true`; LISA still counts toward overall; flexible ISA withdrawals still reduce usage the same way as before.
- Playwright: dashboard shows the cash meter when viewing 2027/28 data (seed a 2027/28 subscription in the e2e server).
