# 13 · Maturity rollover flow

When a fixed term or regular saver matures, guide me through moving the money, and keep the history linked.

## Data

- Add `rolled_into_account_id` (nullable, references `accounts.id`, same user) to `accounts`.
- Statuses already include `matured` and `closed`.

## Flow

1. Accounts maturing today or earlier that are still `active` show a "Matured – what next?" banner in the sheet and on the dashboard maturity panel.
2. The dialog asks for the final balance including interest (pre-filled with the projected figure from `projectRegularSaverInterest` / rates, editable), then the destination: an existing account, or "Open a new account" with an inline mini account form (reuse `account-form.ts`).
3. On confirm, in one transaction:
   - record a final balance snapshot on the maturity date
   - record an `interest` activity entry for the difference between the final balance and the last known principal, if I tick "log interest"
   - create a transfer from the matured account to the destination (reuse the transfers endpoint logic, ISA transfer toggle shown when both sides are ISAs)
   - set the old account to `matured` and `rolled_into_account_id`
4. An audit event `rollover` with account ids and amount (no other detail).

## UI

- The account drawer of a matured account shows "Rolled into X on date" with a link, and the new account shows "Continues from Y".
- Matured accounts are hidden from the sheet by default with a "Show matured" toggle; their history stays in charts and reports.

## Tests

Vitest for the rollover transaction builder. Playwright: mature a seeded fixed term, roll it into a new easy-access account, check both drawers and the totals.

Migration, CSV/backup inclusion, AGENTS.md update.
