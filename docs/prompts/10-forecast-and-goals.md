# 10 · Forecast and goals

Project my savings forward, and track goals with the monthly amount needed to hit them.

## Forecast (`packages/shared/src/forecast.ts`)

- Horizon: 3, 6, 12, 24 months from today (Europe/London).
- Inputs: latest balances, current rates (rate history, including bonus end dates where the rate drops back to the follow-on rate if known; if not, assume the bonus rate ends and flag it), planned activity entries, regular saver schedules (`monthlyLimitPence`, `depositDay`, until maturity), and optional recurring monthly savings I set in Settings.
- Interest compounds monthly per account. Maturing fixed terms and regular savers roll into a destination I can set per account (default: the easy-access account with the best rate), at that account's rate.
- Output: monthly series for total and per account, plus a breakdown of growth from deposits vs interest. Integer pence at every step.

## Goals

- Table `goals`: id, user_id, name, target_pence, target_date, linked account ids (many-to-many via `goal_accounts`, or a jsonb array if simpler; justify the choice), notes, archived_at.
- Progress = current balance of linked accounts (or a manual amount if no accounts are linked).
- Required monthly = amount needed per month from now to the target date to reach the target, given the forecast's interest on the linked accounts.
- On-track status by comparing the forecast for linked accounts at the target date with the target.
- For a house deposit goal linked to a Lifetime ISA, include expected LISA bonus (prompt 05) in the forecast.

## UI

- Dashboard: a "Forecast" chart with a horizon toggle, total line plus a shaded band for the deposit vs interest split.
- A Goals page in `AppShell`: cards with progress (Magic UI number transitions, exact values for screen readers), target date, required monthly, on-track/behind badge. Add/edit/archive dialog.
- Assumptions listed under the chart (rates held, bonus ends, rollovers). Never present the forecast as certain.

## Tests

Vitest: forecast with no deposits matches compounding, a regular saver maturing and rolling over, a bonus ending, required monthly at a goal boundary. Playwright: create a goal linked to two accounts and see progress and required monthly.

Migration, CSV/backup inclusion, AGENTS.md update.
