# 11 · FSCS exposure check

Flag when my cash with any one banking licence is over the FSCS deposit protection limit.

## Rules (verify on fscs.org.uk; keep in config with the source URL)

- Limit: £120,000 per person per authorised institution since 1 December 2025 (previously £85,000). Store the limit with an effective-from date so history is correct.
- Some brands share one banking licence, so the limit applies to the group. Temporary high balances (e.g. house sale proceeds) have a higher limit for 6 months; show a note, don't model it.
- Stocks & shares ISAs and other investments aren't deposits; they fall under the separate investment protection. Exclude them from the deposit total and say so.

## Data

- Add `licence_group` (text, nullable) to `providers`. Providers with the same value are one institution for FSCS. Null means "own licence". Add a field in the provider editor with a help link to the FCA register so I can check.
- Do not ship a hard-coded brand-to-licence list in logic. Optionally seed suggestions for my existing providers, clearly marked as needing confirmation.

## Logic

`fscsExposure(accounts, balances, providers, limitPence)`: per licence group, total deposit balance, amount over the limit, and percentage of the limit used. Joint accounts aren't modelled; note it.

## UI

- A dashboard panel "Deposit protection": each institution's bar against the limit, sorted by exposure, with an amber state over 80% and red over 100%.
- A warning chip in the Accounts sheet next to any provider over the limit.

## Reminders

If prompt 02 exists, remind me once when any group crosses 100%.

## Tests

Vitest: two brands sharing a licence summed, investment ISA excluded, exactly at the limit. Playwright: set two providers to the same group and see the combined bar.

Migration, CSV/backup inclusion, AGENTS.md update.
