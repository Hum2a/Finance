# 05 · Lifetime ISA bonus and withdrawal penalty

My Skipton Lifetime ISA needs its own detail: the government bonus and what an unauthorised withdrawal would cost.

## Rules (verify on gov.uk; keep in config with source URLs)

- Bonus: 25% of contributions, contributions up to £4,000 per tax year, so up to £1,000 bonus a year.
- Contributions and bonus stop at age 50. Opening allowed age 18 to 39.
- Unauthorised withdrawal charge: 25% of the amount withdrawn (losing the bonus and about 6.25% of my own money).
- First home purchase: property price limit £450,000. Withdrawal for a first home is penalty-free if the account has been open at least 12 months.
- The provider claims the bonus from HMRC; it usually arrives a few weeks after the contribution.

## Data

- Contributions to a Lifetime ISA are already `contributions` with `isa_treatment = 'subscription'`.
- Add a new activity kind `government_bonus` (update the `contributions_kind_ck` check constraint and `ACTIVITY_LABELS`) for bonus payments, with `affects_balance = true` and `isa_treatment = 'none'`. Bonus must not count toward ISA allowance.
- Use date of birth from `user_settings` (add it if prompt 03 hasn't).

## Logic (`packages/shared/src/lifetime-isa.ts`)

- Per tax year: contributions, bonus due (25%, capped), bonus received, bonus pending (due minus received).
- Lifetime: total contributions, total bonus, the bonus I'm still eligible for until age 50, and the year contributions stop.
- `withdrawalCharge(amountPence)`: charge, net received, and how much of my own contribution is lost.
- 12-month first-home eligibility date from `openedOn`.
- Integer pence throughout; round bonus and charge to the nearest penny consistently and document the rounding rule.

## UI

- In the account drawer for a Lifetime ISA: bonus this year (received / pending / remaining room), lifetime totals, "eligible for first-home withdrawal from <date>", and a withdrawal calculator (amount in, charge and net out).
- On the dashboard ISA panel, show "LISA bonus pending £x" when non-zero.
- Activity page: when I log a LISA contribution, offer to create a planned `government_bonus` entry for 25% about 4 weeks later. Marking it paid works like any planned entry.

## Reminders

If prompt 02 exists: remind me if a pending bonus is more than 60 days old, and from February each year if I haven't used the £4,000.

## Tests

Vitest: capping at £4,000, bonus pending/received, the withdrawal charge (e.g. £10,000 withdrawn → £2,500 charge, £500 of own money lost), contributions stopping at 50, the 12-month date. Playwright: log a contribution, accept the planned bonus, and see it pending in the drawer.
