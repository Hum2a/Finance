<p align="right"><a href="README.md">Guides</a> · <a href="../README.md">Finance</a></p>

# Account activity

Open **Payments**, or **History** on an account, to record its exact movements. Amounts are stored as integer pence; all dates are London calendar dates.

## Choosing a provider

In **Add account**, search **Bank or provider** for PayPal or Revolut alongside the existing providers. PayPal appears under Payment providers; Revolut appears with banks. Their colours are supplied automatically, with local icons where available and initials otherwise; an existing saved provider is reused. Choose the account type for the actual balance you track; provider names do not set products, rates or deposit-protection eligibility. Balances remain entered manually in GBP.

## Entering history accurately

1. Add an opening or closing statement balance. For an opening balance before your first deposit, use the day before the account opened. A closing statement includes all payments on its date.
2. Record each deposit on the date it reached that account. Use separate types for withdrawals, interest paid, fees, and signed corrections.
3. Leave **Apply to calculated balance** enabled for ordinary new payments. Disable it for historical entries already represented by statements when you only want their funding or ISA history. Existing contributions keep this historical treatment during migration.
4. Use planned payments for money that has not arrived. Plans never post automatically; confirm their real receipt date when they happen.
5. Compare statements against recorded payments. An unexplained difference is shown exactly and is never automatically counted as interest.

Changing or deleting a posted movement recalculates balances between closing statements and updates funding, regular-saver and ISA analytics. Statement balances remain authoritative: correcting a payment before a later statement does not change that later bank-confirmed balance.

For a manual cash pot outside an ISA, [Daily 1p challenges](penny-challenge.md) can record calculated deposits when you open the app. Enable this in Edit account only if you want to assume the bank makes those payments. The tracker skips days already covered by a statement and labels every generated deposit; existing plans remain unconfirmed. Pause/resume retains history, and deleted calculated deposits are not recreated.

In **Monthly funding**, each month has a shortcut that fills in the account, scheduled date and remaining monthly amount. Future months open as planned payments. You can adjust all these fields before saving, including the date if the bank credited your payment on a different day.

## Transfers and ISA treatment

Use **Record transfer** for moves between tracked accounts. Both sides save, edit and delete together, with separate sent and received dates. They are excluded from new-funding totals; while in transit the money is absent from the two account balances.

An ordinary personal transfer into an ISA is a new subscription. A formal provider-to-provider transfer between supported ISAs does not use fresh allowance. Lifetime ISA transfers need their provider-confirmed treatment and are not offered by this transfer form.

For flexible ISAs, record withdrawals before replacement deposits, in the same account and tax year. The tracker uses recorded current-year subscriptions first for withdrawals and previous-year replacement room first for replacements. Editing earlier history can change the allowance calculation. Import batches containing replacements should place the withdrawals first.

ISA figures are based on recorded activity. Formal transfers currently retain subscription attribution on the original account; provider-confirmed subscription attribution and flexible replacement rights after a transfer must be reviewed separately. The tracker does not handle Lifetime ISA bonuses or withdrawal penalties automatically; record actual paid interest or adjustments explicitly.

## Import and export

Import up to 200 payments per account from a CSV with `date` (YYYY-MM-DD) and `amount` (pounds). Optional columns: `type`, `note`, `isa_treatment`, `planned`, `affects_balance`, and `account_id`. Boolean columns accept `true` or `false`. Preview errors and possible duplicates before saving; the batch saves atomically. Linked transfers must be recorded with the transfer form.

**Export filtered** downloads the current account, date, type, status and search selection. It includes exact pounds and pence amounts, account IDs, dates, notes and treatment flags. Split multi-account exports before importing into a selected account. Full JSON backups preserve linked transfer metadata and activity fields.

## Publishing

Apply the reviewed `packages/db/migrations/0001_account_activity.sql` migration before publishing the app and API. This migration adds activity fields and preserves existing balance checkpoints and contribution records. Local tests run the full migration chain against an isolated database; they do not migrate production.
