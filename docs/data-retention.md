<p align="right"><a href="README.md">Guides</a> · <a href="../README.md">Finance</a></p>

# Data retention & privacy

Finance is a private personal ledger with strict per-user row-level security (`finance_app`, `NOBYPASSRLS`).

## What is stored

- **Financial records**: providers, accounts, balance snapshots, rate history, contributions, credit cards/statements/entries, spending transactions/categories/rules/budgets, bills/revisions/occurrences/allocations, goals, forecast settings, income/payroll records.
- **Preferences**: `user_settings` (notification flags, tax band, optional date of birth for ISA 65+ rule).
- **Auth & security**: Better Auth user/session/passkey metadata, SHA-256 + AES-GCM API token records (`api_tokens`), and `audit_events` (minimal IDs/counts/IPs; never OTPs, magic links, token plaintext, or email bodies).

## Export

- `GET /api/export/csv` — zip archive containing CSV tables including notification delivery history.
- `GET /api/export/transactions.csv` — streaming transactions CSV.
- `GET /api/backup` — version 5 JSON backup (excludes auth secrets, tokens, notification leases/logs).

## Retention & minimisation

- Never store full card numbers, expiry dates, CVVs, bank credentials, OTPs or magic links.
- API tokens should expire (default 90 days in Settings); unused or never-expiring tokens are flagged for cleanup.
- Error logs emitted by `app.onError` are structured JSON (`{ level, event, requestId, name }`) with no request bodies, emails, tokens or SQL.
- Permanent deletion of accounts/providers/goals requires explicit `confirm=true`; archiving retains history.
