# Spending imports

Choose **Import CSV** on Spending, upload an Emma or Monzo CSV, check the mapping, choose the destination account and review the preview before confirming. Files are parsed on your device. Only confirmed transaction rows are sent to Finance, in batches of `IMPORT_BATCH_SIZE` (currently 500). A batch saves atomically; earlier completed batches remain saved if a later batch fails. Re-uploading the same Emma IDs safely skips already imported transactions.

For an Emma Excel export (`.xlsx`), open it in Excel and save the transaction sheet as **CSV UTF-8 (Comma delimited)** first. Workbooks cannot be uploaded directly. The full Emma layout is supported: ID, Date, Amount, Account, Bank, Currency, Category, Subcategory, Type, Tags, Counterparty, Custom Name, Merchant, Additional details, Notes and Linked transaction ID. Only mapped columns are used; notes, tags, type, subcategory and linked IDs are not copied or used to infer financial movements.

If the file contains several accounts, **Account from this file** requires choosing one bank/account pair. Only those rows enter the destination chosen above. Repeat the upload for each account you want to import. Identical account names at different banks remain separate. An export with just one account selects it automatically.

The current Emma format uses Custom Name as description, falling back to Merchant, Counterparty and Additional details for individual blank cells. Older Description-based exports still work. The transaction's own **ID** is its duplicate reference; **Linked transaction ID** is not a unique transaction reference. Saved mappings and backups from earlier versions remain readable; new uploads fill missing account and fallback mappings from recognised headers. You can check and edit all column choices before importing.

Emma rows categorised **Excluded** are skipped by default. The inclusion checkbox lets you opt in; included rows use your existing category/rule matching and may need recategorising. The preview counts skipped Excluded rows separately from other-account rows and errors. Non-GBP amounts are rejected without conversion, and dates become London calendar dates. Missing descriptions, invalid dates, malformed CSV rows, oversized amounts or references appear as row errors; valid rows can still be imported. CSV record numbers in errors/duplicate confirmations retain their positions in the original export after filtering. Quoted commas, quotes, multiline text, Windows line endings and UTF-8 BOMs are supported.

Source category names match existing Finance categories without regard to case. Emma compound names such as **EatingOut** also match **Eating out** when unambiguous, and **Transfer** matches an existing transfer-kind **Transfers** category. Unknown custom categories stay **Uncategorised**; create the category or a rule before importing, or recategorise the transactions afterwards. Your category rules take precedence. Transfer categories stay out of spending and income totals.

Importing adds spending history only. It does not update account balance statements, create savings/ISA contributions, create credit-card purchases or repayments, or reconcile linked transfers. Use the corresponding account/card forms for those records. Avoid separately recording the same purchase as both imported cash spending and a credit-card purchase.

Known reference duplicates are skipped automatically. Rows without references use account/date/amount/description matching and need explicit confirmation to import a possible duplicate. Importing waits for existing transactions, categories and rules to load successfully. Duplicate confirmations clear when you change the destination, source, mapping or inclusion controls.

Coverage lives in `packages/shared/src/emma-import.test.ts`, `spending.test.ts` and the spending API tests. Fixtures contain invented records with Emma's column layout, not personal exports.

## Command-line import

`npm run emma:import` previews `imports/private/emma.csv` locally without signing
in or sending transactions. `--file "path/to/export.csv"` selects another file.
The private folder and saved account mappings are excluded from Git and agent
indexes; never force-add personal exports.

Run `npm run emma:import -- --setup` to sign in using your normal email code and
choose a Finance destination for each bank/account pair. Enter 0 to skip a source.
Create missing destination accounts through the app before setup. Choices are
saved at `imports/private/emma-mapping.json`, tied to that user and site. Codes
and session cookies stay in memory only; no database/deployment secrets are used.

Run `npm run emma:import -- --apply` to sign in, load categories/rules and complete
paginated transaction history, review the saved choices and duplicate/error
counts, then type `IMPORT` to save. If no mapping exists, account selection runs
first. Every source must be mapped or explicitly skipped. Missing/archived
destinations and mappings from another user/site are rejected before saving.
Invalid selected records block import; `--skip-invalid` explicitly imports only
valid rows. `--include-excluded` opts in to Emma's Excluded records. Known IDs and
possible duplicates without IDs are held back; the CLI does not force duplicates.

The command sends the same validated batches to the same authenticated API as
the browser, so ownership, audit and atomicity rules remain in force. Earlier
completed batches remain saved if a later batch fails, and an interrupted request
may have saved too. Rerun to skip existing Emma IDs. Each destination gets its own
import record. `--origin http://localhost:8787` targets development; repeat setup
when changing user/site. Redirects and other remote origins are rejected.

See [the command guide](../imports/README.md) and `--help` for usage. Command tests
in `scripts/emma-import.test.ts` use invented data and mocked requests.

## Structured JSON upsert (`POST /api/transactions/bulk`)

API clients and agents can upsert mixed bank-account (`transactions`) and
credit-card (`credit_entries`) records in one call (up to 500 items):

- Accepts either `{ source, dryRun, overwriteCategory, filename, items }` or a
  raw JSON array `[...]` (defaulting to `source: 'emma'`, `dryRun: false`).
- Each item must specify exactly one of `accountId` or `creditCardId`.
- Deduplicates and updates changed rows by `externalId` (`transactions.external_ref`
  scoped by `(user_id, source, external_ref)`, and `credit_entries.external_ref`
  scoped by `(user_id, external_ref)`). Existing user-set transaction categories
  are preserved unless `overwriteCategory: true`.
- `pending: true` stores `transactions.pending = true` for bank accounts and
  `credit_entries.status = 'pending'` for cards, so later syncs can transition
  rows from pending to posted.
- Sign convention: bank-account amounts use negative for money out. In
  `credit_entries`, purchases are positive; for `source: 'emma'`, negative card
  amounts are automatically negated to positive purchases while positive amounts
  stay positive purchases.
- Returns `{ dryRun, importId, summary: { received, inserted, updated, unchanged, duplicates, rejected }, results }`.
  Re-sending an identical payload reports `unchanged` for every keyed item.

