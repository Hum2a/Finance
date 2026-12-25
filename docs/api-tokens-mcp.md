# API tokens & MCP

Settings → **API tokens & MCP** creates per-agent tokens (`fin_live_…`) for the
MCP endpoint (`POST /api/mcp`, JSON-RPC) and for direct Bearer calls to any
`/api/*` endpoint. The public guide is `GET /api/agent-guide`.

- Permissions are per data area (overview, accounts, bills, credit, spending,
  income, planning, reports, reference, settings, data, tokens) at
  read/write/admin. Most GETs need read, create/update needs write; DELETE,
  backup/export/audit/settings reads, backup restore, test emails and token
  management need admin. Presets: read only,
  read + write (no deletes, no token management), full access, or custom.
  Token creation, edits, reveals, rotations and revocations require a
  signed-in browser session; Bearer API tokens cannot mutate or reveal tokens
  even if granted `tokens:admin`. Every endpoint in `API_ENDPOINTS`
  (`@finance/shared`) maps to exactly one area + action;
  `matchEndpoint` escapes regex metacharacters and matches static routes before
  parameterized routes (`GET /api/accounts/overview` before `/api/accounts/:id`).
  `finance_list_endpoints` shows what a token may call.
- MCP tools: `finance_whoami`, `finance_list_endpoints`,
  `finance_call_endpoint`, `finance_agent_guide`. Calls dispatch through the
  real API, so validation, ownership, RLS and audit apply unchanged.
- Storage: SHA-256 hash for lookup plus AES-GCM ciphertext (key derived from
  `BETTER_AUTH_SECRET`) so the signed-in owner can copy a token again from
  Settings. Plaintext is never stored or logged; reveal/rotate/revoke and
  permission changes are audited. Rotating or revoking kills the old token
  immediately. Tokens may expire; last-used is shown in Settings.
- RLS: presenting a token sets `app.api_token_hash`, which unlocks only that
  token row (and its owner row); then `app.user_id` scopes all financial data.
- Bulk & balance ergonomics:
  - `POST /api/balances/bulk`, `POST /api/credit/balances/bulk`,
    `POST /api/credit/entries/bulk`, and `POST /api/contributions/bulk` accept
    either a raw JSON array `[...]` or an envelope object (`{ items: [...] }`,
    or `{ entries: [...] }` for entries/contributions). Balance bulk items also
    accept camelCase aliases (`accountId`, `cardId`, `recordedOn`, `balancePence`).
  - `POST /api/accounts/:id/balance` and `POST /api/credit/cards/:id/balance`
    upsert a single day's balance snapshot (`{ recordedOn, balancePence, source?, note? }`)
    and return the saved snapshot with `previousBalancePence` and `created`.
  - `POST /api/transactions/bulk` performs a JSON upsert spanning bank accounts
    and credit cards with `dryRun`, `pending`, and `externalId` deduplication.

