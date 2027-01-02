<!-- do not edit — generated from AGENTS.md -->

# Finance - Agent Instructions

> Canonical guidance for every coding agent. Edit this file, then run `npm run agents:sync` and `npm run agents:check`. Numbered sections generate individual `.cursor/rules/<number>-<title>.mdc` files; generated copies carry a "do not edit" banner.

## 00 - Project and rule map

- Finance is a personal finance tracker at `finance.humza.website`. Each signed-in person sees only their own rows. It covers accounts, dashboard, payments/activity, credit cards, interest, goals/forecast, spending, freelance income/tax, reports, quick updates, settings and audit/backup.
- Stack: TypeScript, React 19 + Vite, Hono, one Cloudflare Worker, Neon Postgres + Drizzle, npm workspaces + Turborepo, Better Auth + Resend, Vitest and Playwright. Packages remain private; Changesets provides version notes.
- Read this entire file before changing the project. All generated numbered rules always apply; numbers organize topics rather than define precedence. Read relevant implementation, tests and feature documents before editing.
- Rule map: 00-50 project/workflow/contracts/numbers/time; 60-100 Worker/security/auth/database/audit; 110-240 financial features; 250-280 web/UI/PWA; 290-310 testing/operations/documentation maintenance.
- `AGENTS.md` is the only editable source of agent instructions. Do not introduce independently maintained or contradictory instruction copies. Higher-level instructions and explicit user requests take precedence over project guidance.
- Code and tests establish implemented behaviour. `docs/prompts/` contains historical briefs and `docs/decisions/` contains decisions/research; neither proves a feature is implemented. Resolve discrepancies explicitly and update applicable guidance.

## 10 - Repository layout and entry points

- `apps/web/src/main.tsx` owns browser routes and lazy loading. `RequireAuth` guards signed-in pages; `AppShell` provides responsive navigation. `/` is Accounts; pages also include `/dashboard`, `/activity`, `/cards`, `/interest`, `/goals`, `/spending`, `/bills`, `/income`, `/reports`, `/quick-update`, `/settings`, `/audit` and `/login`.
- Web feature directories contain pages, forms and API adapters. Shared UI lives in `components/`, hooks in `hooks/`, tokens in `app.css`, static assets in `public/` and service-worker code in `src/sw/`.
- `apps/api/src/index.ts` is the Worker entry; `app.ts` wires dependencies, middleware and feature route registrars. `savings/http.ts` supplies request/error helpers.
- `packages/shared/src/` owns contracts and pure financial/calendar calculations; export additions through `index.ts`. `packages/db/src/` owns factories, balance queries and `schema/`; `packages/db/migrations/` owns SQL and Drizzle metadata.
- `apps/api/src/tokens/` owns agent API tokens + MCP (`POST /api/mcp`, `GET /api/agent-guide`); Settings → API tokens & MCP manages them. See `docs/api-tokens-mcp.md`. `e2e/` contains browser flows/sign-in support. Unit tests are colocated `*.test.ts`. `apps/api/src/e2e-server.ts` runs the real Hono app on isolated PGlite.
- `scripts/` owns context generation, migration loading, security lint, secrets and assets. `.github/workflows/ci.yml` owns PR verification; `.github/workflows/deploy.yml` owns migration/deployment sequencing.
- Read relevant `docs/account-activity.md`, `docs/credit-cards.md`, `docs/email-reminders.md`, `docs/income-and-tax.md` and `docs/tax-year-reports.md`; update them when their documented behaviour changes.

## 20 - Working process and change scope

- Inspect `git status` and relevant diffs first. Preserve unrelated user work; do not reset, overwrite or include it in your commits. Match surrounding style and keep the change focused on the request.
- Trace changes across shared contracts, database, API, browser adapters, UI, calculations, exports/restores, notifications and tests as applicable. Implement real behaviour, not placeholder features or speculative infrastructure.
- Finish implementation and relevant tests before one focused verification batch. Address failures together; recheck only failed checks or areas affected by fixes. Avoid full-suite runs after every small edit.
- New logic needs Vitest coverage. The user's standing preference is to verify with lint, typechecks and relevant unit tests; do not add or run Playwright/end-to-end tests unless explicitly requested. Prioritize financial calculations, ownership and atomic writes. Existing browser tests remain available for explicit manual runs; the automatic release workflow runs lint, typechecks and unit tests.
- Inspect applicable skills before using them. Project skills are pinned in `skills-lock.json`; do not change installed skill copies to rewrite project instructions.
- Update applicable rules and feature documents in the same change (see the final maintenance category). Summarize changes, checks, assumptions and limitations accurately; never claim an unverified test, migration or deploy succeeded.
- Creating commits, pushing, merging, live migrations and deployment are separate from implementation/local validation. Follow the user's authorization and established repository workflow.

## 30 - Tooling and commands

- Use npm workspaces only, never pnpm or yarn. Node is 22 or newer (`.nvmrc`); respect the root `packageManager`, engines and `package-lock.json`. CI uses `npm ci`.
- New root scripts use `<domain>:<action>`; `dev`, `build` and `typecheck` are aggregates. Existing root `lint` and workspace `dev`/`build`/`preview`/`deploy` are established exceptions; do not rename them incidentally.
- Root commands: `npm run dev`, `dev:web`, `dev:api`, `build`, `typecheck`, `lint`, `test:unit`, `test:e2e`, `agents:sync`, `agents:check`, `db:generate`, `db:migrate`, `db:seed` and `deploy:worker`.
- `npm run emma:import` previews the ignored `imports/private/emma.csv`; `--setup` signs in and saves destination choices, and `--apply` reviews/saves via the authenticated API. See `imports/README.md`. The scripts TypeScript project checks this command and its helpers.
- Development uses Vite on 5173 and Wrangler on 8787; Vite proxies `/api` to preserve the same-origin model.
- Install dependencies in their owning workspace, e.g. `npm install <package> -w @finance/web`, and update the lockfile. Shared/DB packages expose compiled `dist` entries; preserve build order and TypeScript project references.
- `secrets:sync` and `secrets:rotate-auth` can deploy and change live credentials; they are not read-only setup/verification. `db:seed` replaces the specified user's savings rows, so use isolated development data.
- Keep Windows commands compatible with PowerShell. Use the direct Wrangler dry-run in the operations category for bundle validation.

## 40 - TypeScript and shared contracts

- Shared Zod schemas/types belong in `@finance/shared`. Web/API import them; do not duplicate contracts. Shared calculations stay independent of browser, Worker and database state.
- Validate untrusted bodies, route parameters, imported files and response shapes at boundaries. Reuse `actor`, `readJson`, `parseInput`, `HttpError`, `defined` and `write` from `apps/api/src/savings/http.ts` as appropriate.
- Obtain authenticated database/user from request context. Never trust submitted `user_id`, linked IDs or backup ownership without server-side validation.
- Preserve strict TypeScript checks and model unknown/null values honestly. Do not hide invalid data with broad casts, `any`, suppressed errors or invented defaults.
- Preserve transport conventions: database columns commonly use snake_case, shared/UI models camelCase. Extend existing row adapters rather than leak storage details into screens.
- Expected validation/conflicts use existing API error helpers. Unexpected errors return generic responses; never expose SQL, connection strings or raw provider responses.
- Reuse existing calculators, formatters, CSV helpers and API clients. Document non-obvious financial assumptions alongside implementation and tests.

## 50 - Money rates and London dates

- Money is always integer pence.
- Never store pounds.
- Never use floating point for money.
- `MONEY_MINOR_UNIT` in `@finance/shared` is `pence`.
- Calendar dates and "today" use `Europe/London`.
- `APP_TIMEZONE` in `@finance/shared` is that zone.
- Do not use the server's local zone or UTC as the user's calendar day.
- Rates use integer basis points (`RATE_UNIT = 'basis_points'`); 525 means 5.25% AER. Distinguish APR, AER and real rates and reuse the corresponding helpers.
- Parse decimal strings with shared money helpers; never `parseFloat(value) * 100`. Validate safe integer/storage ranges, use integer arithmetic/BigInt for fractions and round at the calculation's defined boundary.
- Reuse shared `calendar.ts` and `tax-year.ts`. Calendar dates are validated YYYY-MM-DD values, distinct from timestamps; never derive the user's day by truncating UTC.
- UK tax years start on 6 April; use `ukTaxYear` and shared tax-year schemas. Report paths use dash years such as `2026-27`.
- Test midnight/DST, leap days, month ends and tax-year edges when affected. Planned, pending, future and posted records are different; a date arriving never automatically posts a plan.

## 60 - Worker architecture and API lifecycle

- On Workers, create the database and Better Auth inside the request (`createDb` / `createAuthDb` with `c.env.DATABASE_URL`).
- Never a module-scope database or auth client.
- Never read `process.env` at module load.
- Bindings exist only per request.
- The web app and API share one origin on one Worker.
- The route is `finance.humza.website/*`.
- `/api/*` runs the Worker; other paths are static assets.
- Cookies are first-party.
- Do not add CORS for the web app.
- `createDb` is Neon HTTP and has no session. `createAuthDb` pins one connection (`max: 1`), runs `SET ROLE finance_app`, and is transaction-capable. Row-level settings are set on that connection and cleared at the start of the next request. Use it for request and scheduled work; do not attempt interactive transactions with the HTTP client. Both include savings schema; Better Auth receives only `authSchema` (its `account` is not a savings account).
- Reuse `createApp` dependency injection and registered feature routes. The existing auth middleware (requireAuth boundary) protects business endpoints; do not bypass it in new registrars or tests. It also accepts `Authorization: Bearer fin_live_…` API tokens: every endpoint must be catalogued in `API_ENDPOINTS` (`@finance/shared`) with one resource + read/write/admin action, enforced in middleware and via MCP `finance_call_endpoint` dispatch through the real API.
- Release pooled clients when requests finish. Streaming routes set `keepDbOpen` so database cleanup waits for response completion; preserve failure cleanup.
- Shared security headers apply to API errors too. Private financial responses/reports must not become cacheable to improve performance.
- Scheduled work constructs its own dependencies per invocation. Never capture request bindings into reusable module-scope database/auth state.

## 70 - Security secrets and privacy

- Secrets stay out of git, out of the client bundle, and out of Cursor context.
- Personal import inputs and account mappings stay in ignored `imports/private/`, protected by the generated Git/Cursor/Aider ignores. Never force-add real exports or use them as tracked fixtures. The Emma CLI keeps sign-in codes/cookies in memory only.
- `DATABASE_URL`, `RESEND_API_KEY`, and `BETTER_AUTH_SECRET` are Worker secrets. `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` are optional Worker secrets for Web Push; `secrets:sync` uploads them only when present.
- Never read/print secret files into agent context or commit `.env`, `.dev.vars` or Neon credentials. Document names in example files; report missing names without values and preserve generated ignore protections.
- Postgres row security is forced, including for the table owner. The Neon SQL editor sees no financial rows until `select set_config('app.user_id', '<id>', false)`.
- Keep `SECURITY_HEADERS`, static `_headers` and Worker responses consistent: self-only scripts, no third-party script hosts, HSTS, frame denial and no-referrer. Inline styles are currently permitted for React styles; do not casually weaken CSP.
- API tokens are stored as a SHA-256 hash plus AES-GCM ciphertext (key derived from `BETTER_AUTH_SECRET`) so only the signed-in owner can copy one again; never store/log plaintext, and audit create/update/reveal/rotate/revoke. Token management, DELETE, backup restore and test emails need the relevant Admin permission.
- Do not store full card numbers, expiry dates, CVVs, bank credentials, OTPs, magic links or unnecessary sensitive data. Do not log email bodies or raw sensitive provider responses.
- IDs are not authorization; test cross-user access and validate child/join ownership.
- Treat imports, backups, notes, merchants and external feeds as untrusted; escape output and neutralize spreadsheet formula text.
- `docs/decisions/2026-10-01-open-banking-ais.md` is research only. Do not claim bank feeds exist, collect credentials, enable trading or introduce sync/scheduling infrastructure without a requested implementation.

## 80 - Passwordless auth and passkeys

- Auth is passwordless.
- Any valid email may request a code and a magic link. The first successful code or magic link creates that account.
- There is no sign-up screen. A valid address always gets the same generic message, so the reply does not reveal whether the account is new.
- An invalid address gets `Enter a valid email address.` and no email.
- Passkeys (`@better-auth/passkey`, table `passkey`) are the other sign-in: only a signed-in user can register one (a fresh session is required), from Settings, and a passkey never creates a user. User creation is allowed only when the new email equals `app.login_email` for that request.
- The relying party comes from `WEB_ORIGIN` via `relyingParty`: `finance.humza.website` in production, `localhost` locally (an IP cannot be an RP ID, so use http://localhost for passkeys).
- `authTrustedOrigins` trusts `WEB_ORIGIN`, those loopback origins, and both `http://finance.humza.website` and `https://finance.humza.website`. Local Wrangler rewrites a browser origin of `http://127.0.0.1:8787` to the http site origin, so sign-in from the Worker port needs that origin. Passkey ceremonies still use the relying-party list only.
- Audit `passkey_added`, `passkey_removed`, and `login` with `{ method: 'passkey' }`; never store credential material.
- Sessions last 90 days, renew on use at most daily, and use an httpOnly, Secure, SameSite=Lax cookie. Business middleware must forward Better Auth's returned Set-Cookie headers so browser and database expiry advance together. Auth-route preliminary reads disable refresh; the auth handler owns renewal headers.
- A temporary session-check failure returns a retryable 503, not a false 401 or cleared cookie. Only invalid, expired or revoked sessions redirect to sign-in. `/login` restores an existing valid session automatically; explicit sign-out stays on the sign-in screen. Email/passkey sign-in returns to a validated same-origin app page, never an external/auth/API destination. See `docs/sign-in.md`.
- Secure is on when `WEB_ORIGIN` is https, so local http dev can still store the cookie.
- OTP requests are limited to 5 per 15 minutes per IP and per email.
- Codes expire in 10 minutes and allow 5 attempts.
- Passkey verification attempts use the same limiter: 5 per 15 minutes per IP (`consumePasskeyAttempt`).
- Only the local e2e server raises the memory limit.
- Preserve login/verification/session-expiry/sign-out behaviour, the generic message for every valid address, and the invalid-address response in tests; do not bypass authentication to pass a test.
- `OTP_TEST_HOOK=1` is only valid for an HTTP `WEB_ORIGIN` that is not `finance.humza.website`. `GET /api/auth/test/otp` returns 404 when gated off; never set the flag in production Wrangler vars.

## 90 - Database ownership migrations and atomicity

- Every financial/settings query/mutation filters authenticated `user_id`, including joins, aggregates, updates, deletes, exports and restore validation. IDs never replace ownership checks.
- Migration `0018_row_level_security` creates `NOLOGIN` role `finance_app` (`NOBYPASSRLS`), grants it table access, and enables forced row security on every table. Financial and settings policies allow a row only when `user_id` equals `app.user_id`. An unset setting matches nothing. Auth-table policies allow the login email, the session token, the passkey credential, or a presented API-token hash (which unlocks only that `api_tokens` row and its owner) for that request. Audit rows with a null `user_id` can be inserted only while `app.audit_pre_user` is set, and they are not readable. `packages/db/seed.ts` sets `app.user_id` for the user it seeds.
- New user-owned tables include `user_id`, a forced policy, and a grant to `finance_app`. Enforce relevant foreign keys, unique constraints and checks. Verify referenced account/provider/category/client/card ownership before writing.
- Schema changes update `packages/db/src/schema/`, reviewed SQL migrations and Drizzle metadata. Generate with `db:generate`; review defaults/backfills/checks and existing-data compatibility. Do not rewrite applied history.
- `scripts/migrations.mjs` and the PGlite server consume the ordered migration journal. Keep metadata/SQL consistent and test the actual chain.
- Transfers, rollovers, linked card payments/transfers, opted-in LISA plans, imports and restores save/edit/delete atomically. Test rollback and relationship integrity, not just success.
- Provider/account/goal deletion defaults to archive; use existing `confirm=true` for permanent deletion. Archive clients and retain invoice history. Preserve scoped restore behaviour.
- Statement snapshots are authoritative, not disposable cache. Latest selection uses `latestBalancesForUser`; same-day writes use `upsertBalanceSnapshot`.
- Generating/testing migrations is separate from applying them to a live database. Never run production migrations or seeds merely to verify a change.

## 100 - Audit events and user settings

- `audit_events` records login, OTP requested, bulk balance update, delete, restore, and API-token create/update/reveal/rotate/revoke.
- Never store the OTP, magic link, or a secret in `detail`.
- `OTP_TEST_HOOK=1` works only when `WEB_ORIGIN` is `http://` and is not `finance.humza.website`.
- Do not set that flag in production `wrangler.toml`.
- The route is `GET /api/auth/test/otp` and it returns 404 whenever the gate is off.
- `user_settings` stores extensible per-user preferences; `notification_log` stores email delivery keys unique on `(user_id, key)`; `push_subscriptions` stores per-browser Web Push endpoints/keys unique on `(user_id, endpoint)` and is operational state excluded from backups, CSV exports and audit detail.
- Every query filters by `user_id`.
- Export delivery history in CSV, exclude it from JSON savings backups and restores.
- Never log email bodies.
- Record `notification_sent` audit detail as `{ keys, kind: 'daily' | 'weekly' }`.
- Reuse scoped audit helpers/detail allowlists. New actions require the shared contract and the hand-written `audit_events_action_ck` migration check plus callers/tests; Drizzle does not maintain that check automatically.
- Audit details hold minimal IDs, amounts, counts or delivery keys, never credential material, note bodies, email bodies or secrets.
- Extend preferences through shared schemas and update settings API/UI/export/restore compatibility together. Settings queries and writes always filter the user.
- Notification leases/tokens are operational state and never JSON backup content. Preserve established audit failure handling without falsely reporting a successful business write.

## 110 - Accounts balances and net worth

- `providers`, `accounts`, `balance_snapshots`, `rate_history` and `contributions` are user-owned. Latest statements use `latestBalancesForUser`; same-day statements use `upsertBalanceSnapshot` (unique account/day).
- Use `accountCategory` in shared `net-worth.ts`: cash, investment (stocks & shares/innovative finance), pension (`pension_workplace`, `pension_sipp`) or liability (`loan`, `student_loan`, `mortgage`, `other_liability`). Never duplicate ad-hoc type lists.
- `countsAsSavings` admits cash/investment to savings analytics; domain helpers narrow eligibility further (FSCS deposits, taxable cash interest, ISA subscriptions). Pensions/liabilities do not enter savings/rate/interest/forecast calculations.
- Liabilities store positive debt; `netWorth` subtracts it and credit-card debt. Cards use separate tables and are never account types; available credit is not cash.
- Pass each account's `stale_after_days` (default 30) to `isBalanceStale`. Missing balances stay unknown, not fabricated zeroes.
- Overview defaults to active accounts; `?include=matured` includes history, and savings totals exclude matured accounts. Provider/account deletion archives unless `confirm=true`.
- Account provider choices and aliases live in `apps/web/src/providers/banks.ts`, including PayPal and Revolut; these are providers, not new account types. Reuse `providerOptions`/`existingProviderForName` to avoid duplicating saved aliases. PayPal appears under Payment providers. Catalogue categories describe the picker only, not product eligibility or deposit protection. Logos are local assets with official URLs in `public/banks/sources.json`; import selected brands with `npm run assets:bank-logos -- <ids>`.
- Reuse shared carry-forward/activity helpers. Observations before a range can supply opening values; a date with no prior observation remains unknown.

### Daily 1p challenges

- `accounts.penny_challenge` is an optional opt-in configuration for active, manual, non-ISA cash accounts. Use shared `pennyChallengeEligible`, schemas and `penny-challenge.ts` integer-pence/calendar-day helpers. Day 1 pays the chosen increment, day N pays N times it; supported lengths are 364 and 365 days.
- Catch up through the current London day on sign-in/app opening and on returning to a visible app after the London date changes. `/api/me` reports whether enabled savers exist; the web guard waits for authenticated `POST /api/penny-challenges/catch-up` before showing financial data. Failures need a retry, not stale figures. Do not add a cron, timer, scheduled-handler dependency or mutation to a GET request.
- Lock user-owned account rows in a consistent order, then write deposits, `processedThrough` and audits in one transaction. Deterministic per-account/day contribution IDs and the cursor prevent repeat payments across sessions. Pause/resume retains recorded history; resumed challenges catch up missed days. Once processed, the calculation settings are fixed.
- Statements are authoritative and already include same-day payments. Skip days through the latest statement; skip matching posted, balance-affecting deposits. Create an explicit user-supplied opening checkpoint only when no statement exists. Calculated deposits are posted only after explicit opt-in, labelled as assuming bank deposits succeeded, and never turn existing planned entries into received money. No funds move at the bank.
- Keep challenge settings/cursor in CSV and JSON account backups. Older backups without the field restore with automation off. Challenge setup uses its dedicated PUT endpoint; ordinary account create/update must not accept a client-supplied cursor. Reject incompatible account changes until the challenge is paused.
- Update `docs/penny-challenge.md` and test missed days, month/leap-year/London midnight boundaries, completion, pause/resume, duplicate prevention, statement precedence, ownership/RLS and transactional rollback when changing this feature.

## 120 - Activity statements and linked transfers

- Shared `activity.ts`/`activity-ledger.ts` owns kinds, signs, validation, reconciliation and analytics. Statement snapshots are end-of-day checkpoints and already include same-day movements.
- Posted `affects_balance` movements alter calculated balances between statements. Historical entries with it disabled explain funding/ISA history; editing earlier movements does not change later confirmed statements.
- Planned/future entries are not received money. Confirm actual receipt dates; unexplained statement gaps remain gaps, never invented interest.
- Use shared `recordTransfer`: both sides save/edit/delete together with separate sent/received dates. Transfers are excluded from new funding; in-transit money is absent from those account balances.
- Ordinary transfers into an ISA may subscribe; formal supported provider transfers do not. LISA transfers need provider-confirmed treatment and are not offered by the ordinary form. Preserve documented subscription-attribution limitations after formal transfers.
- Flexible withdrawals/replacements follow recorded order, same account/year. Imports process withdrawals before replacements; editing earlier history can change allowance.
- Activity import previews errors/duplicates, accepts up to 200 rows per account and saves atomically. Linked transfers/card payments use dedicated forms. Preserve filtered exports, flags and linkage metadata.
- Read/update `docs/account-activity.md` for changed reconciliation/import semantics.

## 130 - ISA limits and flexible subscriptions

- UK tax years start 6 April; use `ukTaxYear`. Resolve sourced `ISA_LIMITS_BY_TAX_YEAR` through `limitsForTaxYear(taxYear, dateOfBirth)` before `summariseIsaAllowance`.
- From 2027/28, cash subscriptions count against £12,000 cash and £20,000 overall limits. The cash limit and non-cash-to-cash formal-transfer restriction do not apply if the saver turns 65 by 5 April of the year. Unknown age assumes the lower cash limit.
- Future years use latest known limits with `assumed: true`; surface it. Verify authoritative sources when changing statutory tables and retain effective years/URLs.
- Reuse `activityIsaSubscriptions`: withdrawals consume current-year subscriptions first; replacements use previous-year replacement room first. Do not conflate personal transfers, formal transfers and flexible replacements.
- LISA subscriptions count toward lifetime/overall limits; government bonuses do not. Spending imports never create contributions/ISA subscriptions.
- Test affected tax-year edges, chronology, multiple accounts, missing age, 65-year exceptions and future assumptions.

## 140 - Lifetime ISA bonuses and withdrawals

- Lifetime ISA: `LIFETIME_ISA_RULES` in `packages/shared/src/lifetime-isa.ts` cites GOV.UK.
- Government bonuses use `kind = 'government_bonus'`, positive integer pence, `affects_balance = true`, and `isa_treatment = 'none'`; they never consume ISA allowance.
- `bonus_for_tax_year` attributes a payment to its contribution year while `tax_year` remains the actual payment year.
- Bonus entitlement is capped across all LISAs using per-year limits, excludes planned subscriptions, and stops for contributions made on or after the 50th birthday.
- Late bonuses earned before 50 can still be received.
- Round cumulative annual bonuses and withdrawal charges to the nearest penny, exact halves up, with integer arithmetic.
- First-home eligibility starts 12 months after the first payment; an opening-date fallback is explicitly estimated.
- Any further bonus potential assumes unchanged annual limits.
- Withdrawal own-money loss assumes a fully bonused pot with no growth.
- An opted-in planned bonus saves atomically with the new contribution; it never posts automatically.
- CSV and JSON backups preserve bonus attribution, with older records defaulting to their payment tax year.
- Pending-bonus reminders fire after 60 days with contribution keys; contribution-room reminders run from February with one key per tax year, respecting notification preferences.

## 150 - Interest PSA and taxable savings

- Personal Savings Allowance: `PSA_RULES_BY_TAX_YEAR` in `packages/shared/src/psa.ts` stores sourced allowances and savings tax rates (20/40/45% for 2026/27, 22/42/47% for 2027/28); later years are explicitly assumed.
- `projectPsa` counts posted non-ISA cash savings interest in its payment tax year, excludes ISA, pension and liability interest, separates plans and estimates, and de-duplicates each projected payment period against logged/planned interest.
- `accounts.interest_payment` is monthly, annually or at_maturity (database default monthly; term and regular-saver creation/legacy defaults are maturity).
- `user_settings.date_of_birth`, `tax_band_by_year` and `other_income_pence_by_year` are user-scoped.
- Unknown other income assumes no extra relief; calculate starting-rate relief and the personal-allowance taper in integer pence, and use estimated freelance profit when that feature is available.
- Show projection assumptions and missing inputs.
- PSA reminders use stable tax-year keys at 80% and 100%, respecting preferences and delivery de-duplication.
- CSV and version 3 backups include payment timing and tax/age preferences; versions 1 and 2 restore with defaults and preserve omitted preferences.
- Exclude delivery history and notification leases/tokens from backups.
- Reuse shared `interest.ts`/`interest-earned.ts`; distinguish posted interest, plans, estimates and reconciliation gaps. Only posted interest belongs in current income/liability/reports. Positive interest-labelled imported transactions (e.g. Emma Type=Interest) count as posted interest on the interest page and in PSA via `importedInterestEntries`, deduped against linked/manual interest; imports still never create contributions. Shortfall compares monthly payers on completed months only and never flags annual/maturity payers before payment is due; accounts with no rate and no interest paid are omitted from the interest report.
- For years with freelance records, logged profit overrides manual other income. Reuse shared relief rather than add a second tax implementation. Unknown report tax bands remain unknown.

## 160 - Reference rates real returns and idle cash

- `reference_rates` (`user_id`, `kind`, `rate_bps`, `effective_from`) holds the Bank of England base rate (`boe_base`) and the manual best-available benchmarks (`benchmark_easy_access`, `benchmark_notice`, `benchmark_cash_isa`, `benchmark_fixed_1y`; `effective_from` is the day checked).
- It is user-scoped and unique on user, kind, and day.
- Read the current value with `latestReferenceRate`.
- The base rate is fetched server-side from the Bank of England series `IUDBEDR` by `POST /api/reference-rates/refresh`; a failed fetch keeps the last value and never blocks a page.
- Blended AER and cost of idle cash come from `blendedAer` and `idleCashCost` in `packages/shared/src/rate-gap.ts`; fixed terms before maturity and regular savers are never counted as idle.
- The table is in the CSV export and the JSON backup (version 2; version 1 backups still restore and leave reference rates untouched).
- `cpi_annual` holds the ONS CPI annual rate (series D7G7, dataset MM23) for the month starting on `effective_from`; it is the only kind that may be negative.
- Real rates use `realRateBps` (Fisher).
- `POST /api/reference-rates/refresh-cpi` refreshes CPI.
- `refreshReferenceRates` is injected into `createScheduled`, so it runs only if that handler is invoked; failures keep the last values.

## 170 - FSCS deposit protection

- FSCS: `providers.licence_group` (nullable text) marks brands that share one banking licence; the same value means one institution, null means its own licence.
- Never hard-code a brand-to-licence list in logic.
- `fscsExposure` in `packages/shared/src/fscs.ts` totals deposits per licence against `fscsLimitOn(date)` (`FSCS_DEPOSIT_LIMITS` holds each limit with its effective date and `FSCS_SOURCE_URL`; £120,000 from 1 December 2025).
- Investments (stocks & shares and innovative finance ISAs) and pensions or liabilities are not deposits.
- Amber is over 80% and red is over 100%.
- The `fscsLimit` reminder fires once per group with key `fscs:<group>`.
- `countsAsSavings` alone is insufficient for deposit protection; apply the shared deposit-eligibility filter. Test exact thresholds, licence grouping, null groups and effective-date changes.

## 180 - Goals forecast and maturity rollover

- `goals` (`target_pence`, `target_date`, optional `manual_pence`, `archived_at`) link to accounts through `goal_accounts` (`goal_id`, `account_id`, `user_id`; a join table so links stay valid and cascade with the account).
- `forecast_settings` (one row per user: `monthly_pence`, `monthly_account_id`, `destinations` jsonb of account → rollover account) feeds `forecastSavings` in `packages/shared/src/forecast.ts`, which compounds monthly in integer pence and returns its assumptions; always show them and never present the forecast as certain.
- Goal maths is `summariseGoal`.
- Deleting a goal archives it unless `confirm=true`.
- Goals and forecast settings are in the CSV export and the version 2 backup; a backup without them keeps the current ones.
- Maturity rollover: `POST /api/accounts/:id/rollover` writes everything from `buildRollover` (`packages/shared/src/rollover.ts`) in one transaction: the final balance (end-of-day statements include that day's movements, so a same-day move closes the matured account at £0), optional interest, a linked transfer via `recordTransfer` (shared with `/api/transfers`), and `status = 'matured'` with `accounts.rolled_into_account_id`.
- It records the `rollover` audit action with only account ids and the amount.
- The overview returns active accounts unless `?include=matured`; totals never include matured accounts.
- The `audit_events_action_ck` check is hand-written in migrations, so add new audit actions there too.
- Validate surviving goal/monthly/destination links during restore/removal. Preserve unknown values and forecast assumptions; test rollover rollback and same-day destination/final balances.

## 190 - Credit cards debt and repayments

- Credit cards/statements/entries use separate user-owned tables and shared `credit.ts`. Debt is positive integer pence; purchases/advances/interest/fees increase it, refunds/repayments reduce it. Negative balances are issuer-held credit, distinct from debt.
- Opening checkpoints can be start-of-day or closing. Closing statements include same-day entries; historical reconciliation must not count them twice.
- Pending charges reserve credit without changing posted debt; pending refunds/repayments free no credit until confirmed. Plans and Direct Debit settings never automatically post payments.
- Minimum payments/due dates come from issuer statements, not guessed percentages. Refunds do not automatically satisfy minimum repayments. Preserve receipt-date/explicit-statement matching, superseded cycles and late-payment history.
- Linked posted repayments debit an active non-ISA cash account with separate cash-debit/card-receipt dates. Both records save/edit/delete atomically; cash movements are `card_payment`, not new funding or duplicate withdrawals.
- Balance transfers atomically reduce source debt, increase destination debt and record actual fees. Debt in transit remains overall debt; transfers stay out of purchase/repayment totals and fees remain costs.
- Promotions/expiry dates are reminders/context, not automatically charged interest. Frozen/closed/archived cards retain balances/history; restore archived cards before editing. Available credit is never savings/net cash.
- Payoff estimates disclose fixed APR, monthly interest/fixed payments and exclusions: new spending/fees, promotional changes, mixed rates and issuer allocation. Statements establish actual charges.
- Monthly card intentions live in nullable `credit_cards.repayment_planning` with positive `repayment_version` (migration 0026). Shared `credit-planning.ts` owns schemas, exact monthly installment splits and monthly comparisons. Keep actual posted spending/repayments separate from plans, and unknown statement minima explicit. Regular targets add installments; monthly overrides and fixed final payoff targets replace the whole target. Regular targets stop after the payoff month; later explicit installments remain visible. A 0% preset uses recorded dates only; minimum obligations remain visible and no interest, issuer allocation or automatic payment is invented.
- `PUT /api/credit/cards/:id/planning` validates ownership, dates, archive state and version under a row lock, then saves the plan/version and minimal audit atomically. Ordinary card edits preserve planning. Plans never create purchase/repayment entries, and actual receipts are compared at card/month level without inferred per-purchase allocation. CSV/JSON preserve planning/version; older backups default to no plan/version 1. Keep the existing forced card RLS policy.
- CSV import previews errors/duplicates, supports up to 200 rows and saves atomically; linked payments/transfers use their forms. Backups retain cards/statements/entries/links; a pre-card backup cannot overwrite an existing card workspace while omitting debt/linked cash.
- Never store full card numbers, expiry dates, CVVs or bank credentials. Read/update `docs/credit-cards.md` for lifecycle and statement-matching details.

## 200 - Spending imports categories and budgets

- Spending: `transactions` (negative pence is money out; unique on user, source and `external_ref` when set), `categories` (`kind` spending, income or transfer), `category_rules` (lowest `priority` first, first match wins), `imports`, `budgets` and `import_presets` are user-scoped.
- CSVs from Emma and Monzo are parsed in the browser with `packages/shared/src/spending.ts` (always show the column mapping; dates to `Europe/London` calendar days; amounts from decimal strings to pence without floats; non-GBP rows rejected) and sent to `POST /api/imports` in batches of `IMPORT_BATCH_SIZE`.
- Emma's full export uses `ID` as the external reference and supports Custom Name/merchant/counterparty/additional-details description fallbacks. `importAccountOptions` distinguishes bank/account pairs; select one source account before importing a multi-account file, preserving original record numbers. Skip Emma `Excluded` categories by default with an explicit inclusion control; match `Transfer` to a transfer-kind `Transfers` category and compound names such as `EatingOut` to existing names. Unknown categories stay uncategorised. Excel workbooks must first be saved as CSV (UTF-8); do not read workbook binaries as CSV. Old mapping presets/backups default the new nullable columns; new uploads supplement absent account/fallback mappings from the headers. Importing spending never changes cash balances or card debt. See `docs/spending-imports.md` and synthetic Emma unit fixtures.
- Rows without a reference are held back as possible duplicates unless confirmed.
- `scripts/emma-import.ts` reuses the shared Emma parser and authenticated `/api/imports`, without database credentials. Preview is offline; setup binds explicit bank/account mappings (or skips) to the signed-in user and origin. Apply validates destination ownership/archive state, loads paginated existing history, previews category/duplicate/error counts and requires `IMPORT` before saving. Invalid selected rows block writes unless `--skip-invalid`; Excluded stays opt-in. Each 500-row batch is atomic, earlier batches survive failure, and reruns skip Emma IDs. Restrict credentials to the production origin or loopback; never follow redirects or persist the CLI session. Keep code, docs and synthetic tests aligned.
- Imports never create contributions or ISA subscriptions; a transfer-kind transaction may only link to an existing contribution (`contribution_id`).
- Transfer categories are excluded from spending.
- Transactions stream from `GET /api/export/transactions.csv` (routes that stream set `keepDbOpen`); the other spending tables are in the CSV zip, and all are in the version 2 backup as one all-or-nothing group.
- Browser transaction totals use cursor pagination (`postedOn` descending, id ascending), not a single capped response. Card analytics use `cardSpendingEvidence`: posted purchases/refunds/fees/interest only, excluding repayments, transfers, pending/planned and future entries. Label the selected sources and incomplete loading/errors. Remaining expected bills sit inside category budgets; keep actual remaining and estimated room distinct. Copy-month previews and saves never overwrite existing budgets.

### Bills and subscriptions

- Record payment defaults to the collection due date, while selected evidence supplies its authoritative receipt date. Refunds/reimbursements default to the current London day; future actual receipts remain forbidden. `changeSelectedBillInstalments` applies repeated changes to current draft values for explicit selected dates, splits chronologically, and rejects duplicate/missing/protected dates. Selectors support individual dates and inclusive ranges; existing terms protect installments before the revision effective date.

- Bills includes Planning and Templates. `bill-qol.ts` owns finite progress, quick end/pause schedules, collection-day changes, template date shifting, monthly/annual comparisons, cancelled-charge candidates and hypothetical savings. Price stages in `BillConfig` apply on/after their start date (trial zero wins); null stays unknown and dated installments use explicit amounts. Editable stage validation must block saving invalid drafts. Progress uses canonical occurrences/allocations, counts partial/skipped/waived separately and labels bounded incomplete histories. `billOccurrences` limits saved history to the included bill IDs as well as limiting generated collections; selected previews must never count another commitment's saved rows.
- `PUT /api/bills/:id/manage` applies version-checked bill-wide cancellation/review/comparison/exit-fee state to all revisions atomically. Actual request/confirmation/review dates cannot be future; confirmed cancellation suppresses unmaterialized dates from the effective date but retains receipts. Review/follow-up/price reminders reuse attention/ICS, with reviews suppressed during cancellation. Cancelled-charge candidates use loaded positive posted evidence and linked payment or exact name/source; they are suggestions, not bank monitoring. Unknown exit fees remain null.
- Quick end/pause actions create revisions after saved future occurrences and prior revisions; skip protects paid/partial receipts and creates only an exception. Collection-day batches require provider-arranged confirmation and a first-of-month effective date; clamp days while preserving original anchor month/cadence and preview fixed-end/price-stage impacts. Lock parent bills in sorted order for multi-bill batches. Savings previews never mutate contracts and show missing costs/estimates, notice dates and a bounded year excluding settled/skipped/waived collections. Comparisons assume identical service/unchanged prices and show annual upfront cost and rounded-up break-even.
- Templates reuse validated revision JSON without new tables/migrations or a backup-version change. They generate no commitments/reminders/receipts, cannot change classification in place and use a dedicated version-checked editor. Shift relative calendar dates to the chosen new anchor and reset source/auto-match, earmarks, lifecycle/review/comparison state. A newly chosen first date supplies its day; retain month-end only for a month-end anchor. Restore rejects mixed classification and template occurrences. New care/stage/day fields default safely on old backups; retain all fields in revision CSV/JSON.

- `/bills` has Upcoming, Calendar, All commitments, Review, Analytics, Planning and Templates. Shared `bills.ts` owns strict contracts, anchor-based schedules, settlement, matching, pattern discovery and ICS export. Daily/weekly/monthly/yearly intervals, one-offs and finite dated instalments use London date-only values. Four-weekly is not monthly; clamp month-end/leap dates from the original anchor. Generate at most a two-year window; stored occurrence history remains available beyond it. Unknown amounts are null, free trials are zero, variable amounts remain estimates.
- Bills also has Analytics, saved browser-only cards/list/compact layouts and four accent styles. `bills-view.ts` validates display preferences, sorts unknown dates/amounts last, filters exact collection amount bands and computes grouped insights from canonical occurrences. Filters apply to calendar, totals and analytics; upcoming windows include earlier unresolved collections. Confirmed receipt/refund/reimbursement analytics are allocated to the collection month, not the bank receipt month or all Spending. Preserve unknown invoices, separate refunds, variable estimates and skipped/waived exclusions. Never infer cancellation savings or duplicate payments from charts. Charts include accessible exact figures; visual ratios never calculate money.
- `bills`, `bill_revisions`, `bill_occurrences`, `bill_allocations` and `bill_attention` are user-scoped with forced RLS. Revisions store validated JSON configuration; occurrences are materialized only for overrides/receipts. Use composite ownership foreign keys for bill parents and cash/card evidence. Updates lock rows, check bill versions and retain effective-dated history. Reject future revisions that conflict with materialized history rather than creating duplicate obligations.
- Schedules never post payments. Manual cash receipts create one Spending transaction plus an allocation atomically, without changing account balance statements/contributions. Card receipts create posted purchases/refunds, never duplicate cash spending. Only posted eligible evidence can settle a bill. Lock evidence and enforce available integer-pence allocations; support partial/split payments, explicit full settlement, refunds and reimbursements separately. Settlement derives from surviving payment allocations; missing evidence becomes needs-confirmation, never invented payment failure.
- `/matches` confirms existing receipts in an atomic batch. `/reconcile` is an explicit POST on opening/refresh for opted-in `autoMatch` only: assigned source, fixed amount, merchant/window match, one entire unallocated receipt for exactly one occurrence. It never creates evidence; ambiguity stays in Review. GET requests remain read-only. Receipt discovery defaults to 400 days with a selectable start date; a 10,000-row-per-ledger review limit is explicitly flagged as incomplete and must disable automatic matching. Do not infer complete history from a limited result.
- Manual/import reconciliation moves allocations to the imported receipt and deletes the confirmed manual duplicate atomically. Guards prevent changing linked receipts into transfers/income or pending card entries, or reducing a card amount below its allocations. Allocation-delete triggers clear full settlement even on cascading source deletes. Permanent account/card/category/goal deletion clears optional JSON links; archive retains links/history. These trigger definitions are hand-written migrations and must be preserved.
- Trials, renewals, notice dates, pauses and requested/provider-confirmed cancellation describe the user's contract; no provider action is sent. In-app attention uses stable keys and snooze/dismiss independently of payment state, without cron. ICS downloads are date-only snapshots with stable IDs, escaped/folded text and configured lead-time alarms. No closed-app email/push promise.
- `bill-tools.ts` owns amount adjustments, finite instalment generation and deadline reminders. Exact/fixed/percentage changes and equal-total splits preview before applying to editable drafts; percentages are basis points, each instalment rounds half-up with BigInt, spare split pennies go to the earliest dates, unknown values remain unknown unless explicitly set/split, and negative/overflow results are rejected. Plans retain original date anchors and can change each successive payment; saving stores explicit dates/amounts, never posts receipts. Future adjustments respect the revision effective date; occurrence corrections affect only that collection. The visible optional last collection date is inclusive; existing materialized history survives it.
- `config.reminders` has independent cancellation/trial/renewal switches, optional custom cancellation date and 0–730-day cancellation lead time (null inherits `leadDays`). Cancellation date priority is custom, explicit cancel-by, renewal minus nonzero notice, then trial end. `billReminders` uses the current revision for deadlines and current/scheduled revisions for applicable price stages, retains overdue deadlines until dismissed, and suppresses cancellation prompts once provider-confirmed. `PUT /api/bills/:id/reminders` applies version-checked preferences immediately to all revisions in one audited, user-scoped transaction without changing financial terms/receipts. Snooze through a chosen London date, restore individual hidden reminders and export enabled unsnoozed/undismissed deadlines within the next year as separate ICS events/alarms. Old JSON configurations default to enabled switches and inherited lead time; settings remain in revision CSV/JSON without new tables or a backup-version change.
- Shared bills record the full outflow, personal share and actual reimbursement separately. Annual reserve suggestions subtract only explicitly earmarked pence, with goal/account context, and never transfer money or infer earmarks from balance. Payday figures are expected commitments, with card/cash distinctions; do not call them safe-to-spend. Card statement minima and tax deadlines are read-only derived references to their original workflows; loan payment context cannot invent due dates or principal/interest splits.
- The optional version 5 backup group is all five bill tables, all-or-nothing. Include all five in CSV. Older backups preserve bills only if retained source/evidence/category/goal references remain valid; reject incompatible restores atomically. Exclude operational notification state. Update [the bills guide](docs/bills-and-subscriptions.md), exports, tests and these rules whenever behaviour changes.

## 210 - Freelance income self assessment and tax pot

- Freelance income: `clients`, `invoices`, `business_expenses` and `tax_payments` have `user_id`; every query and mutation is scoped.
- Cash basis recognises paid invoices by `paid_on`, allowable expenses by `spent_on`, and attributes them with `ukTaxYear`.
- Draft/sent/void invoices and future payments are excluded.
- Archive clients; retain invoice history (void through edit).
- `SELF_ASSESSMENT_RULES_BY_TAX_YEAR` and `MTD_THRESHOLDS_BY_TAX_YEAR` in shared `self-assessment.ts` carry GOV.UK source URLs.
- Estimates start in 2024/25 and use England/Wales/NI bands; future unconfirmed tax/NI rates are explicitly assumed.
- Money and tax arithmetic use integer pence / BigInt, rounded half-up once per component.
- Reuse PSA relief and exclude ISA interest; only posted interest enters current liability, never planned/projected interest.
- Logged freelance profit feeds PSA instead of manual other income where available.
- Employment uses named user-owned `payroll_sources` and dated `payroll_payments`; sources store job/PAYE-contract kind, start/end dates, monthly/irregular schedule, payday and optional defaults. Payments retain net, gross and PAYE separately, with optional unique source/month metadata. Blank payslip fields are unknown, never inferred from net pay.
- Payroll tax codes are nullable reference metadata: `usual_tax_code` defaults new payment drafts, and `tax_code` belongs to each received payslip. Reuse the searchable `TaxCodePicker` and sourced shared `PAYROLL_TAX_CODE_OPTIONS`, support custom and emergency/regional codes, and never guess an assigned code. The opt-in annual salary calculator may estimate deductions from a supported code, but never replace actual recorded PAYE automatically. Changing defaults must not rewrite historical codes. Normalise uppercase/spacing, validate bounded text, retain unknown as null, preserve codes on API updates that omit them, and default older backup records to null. CSV/JSON preserve both fields; audits exclude them. Tax totals use confirmed gross/PAYE only.
- Annual salary uses nullable `payroll_sources.salary_estimate` with exact annual pence, region, pension percentage/method/basis, NI category, student/postgraduate loans and after-tax monthly deductions. Shared `estimateTakeHome`/`TAKE_HOME_RULES_BY_TAX_YEAR` own the monthly estimate; use sourced 2024/25–2026/27 payroll tables, monthly NI/loan thresholds, integer pence/BigInt and separate whole-pound loan rounding. Future years explicitly assume 2026/27 rates. Unknown codes assume standard allowance/taper for this role; assigned numeric codes use their encoded allowance and flag high-income adjustments. S/C prefixes override the region, and unsupported codes/plans return unknown take-home. This is a steady monthly approximation, not cumulative PAYE; show assumptions, pension treatment, per-employer deductions and missing prior-job/refund information.
- Annual settings initialise editable full-month drafts only, never post future pay or overwrite saved month overrides. Partial months stay blank until the user explicitly chooses `salaryCalendarMonthGross` calendar-day proration; label the employer-method assumption. `payroll_payments.amounts_estimated` stays true until explicit payslip confirmation. `payrollYearTotals` labels estimated take-home counts and excludes estimated gross/PAYE from tax totals, PSA and reports; incomplete-data reminders stay suppressed. CSV/JSON preserve settings/provenance, old records default to null settings/false provenance, omitted API fields preserve existing values, and audits exclude calculator settings.
- Shared `payrollSuggestions` proposes missing calendar months and upcoming dates without posting them. Clamp month-end paydays, flag partial first/last months, leave their amounts for actual confirmation, and never assume employer proration or weekend adjustments. Bulk confirmations save atomically; source/month uniqueness and request IDs protect duplicates/retries. Income entries never automatically credit savings accounts.
- `resolvePayrollIncome` feeds the existing Self Assessment, PSA, report and reminder paths with received payroll totals, using payment London tax years and excluding future pay. Archived sources retain received history. PAYE contract income is employment, not freelance profit; quick self-employed contract receipts create a paid invoice and optional client atomically through `/api/income/contract-payment`.
- Preserve legacy yearly gross/PAYE and monthly entry in `user_settings` (`salary_gross_pence_by_year`, `salary_paye_pence_by_year`, `salary_entry_by_year`). Legacy monthly entry means twelve equal months. `salary_record_mode_by_year` selects recorded payments or manual yearly totals; never add both. Existing manual totals stay selected until switched; saving unrelated tax preferences must preserve the mode. Editing yearly salary selects manual totals explicitly.
- Flag incomplete payslip details in income, PSA and reports; estimates include only known amounts and the tax pot must not appear complete. Suppress money-based tax/tax-pot reminders while relevant payroll details are incomplete; retain filing/MTD date reminders. Gross and PAYE subtotals with no known values stay null.
- Payroll has forced RLS, scoped composite source ownership, reviewed migrations and CSV/JSON coverage. Backups include both payroll sections or neither, validate IDs/months/source links, restore atomically and preserve existing payroll when old backups omit it. Read/update `docs/income-and-tax.md` and `docs/payroll.md`; test multiple employers, short roles, receipt-year boundaries, partial months, duplicates, mode switching, user isolation and rollback.
- Income tax uses salary plus freelance profit; the personal-allowance taper includes both plus posted savings interest.
- Class 4 stays on freelance profit only.
- PAYE is added to tax collected at source for payments on account, the amount still due and the tax pot, and is not typed again into the other source-deduction field.
- Class 1 National Insurance is not part of the bill.
- PSA other income is salary plus freelance profit when either is known, otherwise the manual figure.
- A missing salary stays absent from tax-year reports.
- `user_settings` adds `tax_pot_account_id`, historic liability, source-deduction and MTD gross-income maps.
- Map keys refer to the actual liability/base year, not the year paid.
- POAs include Class 4; exempt if net liability is under £1,000 or strictly more than 80% collected at source.
- Account for advance payments separately from balancing payments; never double-count bills.
- The tax pot uses `latestBalancesForUser` plus `activityBalances` to reconcile posted movements (same-day statements remain authoritative), and shows unpaid bills due within 12 months (including overdue), separately from the reserve target for tax earned to date.
- MTD uses the relevant earlier return's gross qualifying income, not profit; an explicit HMRC figure overrides partial invoice records.
- Income tables are one all-or-nothing group in CSV and version 4 JSON backups; versions 1–3 still restore and preserve omitted income/settings.
- Record scoped `bulk_update`/`delete` audit events for changes.
- Tax deadlines (30/7 days), 14-day overdue invoices and weekly tax-pot shortfalls join the existing isolated, de-duplicated cron checks.
- Show “estimates, not tax advice” and calculation assumptions in the UI.
- Known zero and missing historic liabilities differ. Designated/remaining tax credits settle once; MTD includes relevant gross self-employment/property income. This app tracks dates/estimates, not HMRC submissions.
- Reminders are subject to the disabled production schedules below; do not imply the retained handler currently runs. Read/update `docs/income-and-tax.md`.

## 220 - Tax year reports

- Tax-year reports: build JSON, page and CSV from shared `buildTaxYearReport`; validate years with the shared tax-year schema and use dash paths.
- Default to the last completed London tax year.
- Only posted interest and cash-basis records enter reports; exclude planned entries and projections.
- Include archived accounts and scope every source query by `user_id`.
- Compose the existing activity, ISA, LISA, PSA, freelance and carry-forward helpers.
- Unknown tax bands and missing balances remain explicit, never invented zeroes.
- Opening/closing balances are the last statement on or before the respective 5 April, with source dates; accounts opened mid-year have no opening balance.
- Distinguish LISA bonus payment dates from contribution-year entitlement, and cash-year tax payments from liability-year payments.
- Reuse the CSV helper, keep amounts in integer pence, protect spreadsheet text, and print without navigation or decorative backgrounds.
- Reports are computed data and need no new persistence.
- `GET /api/reports/:taxYear` returns the contract; append `.csv` for export. Keep responses private/no-cache and the browser report printable. Read/update `docs/tax-year-reports.md`.

## 230 - Exports backups and restore compatibility

- Current JSON export version is 5; shared `backupSchema` accepts 1-5. Version 2 added reference/planning/spending, version 3 payment timing/tax-age preferences, version 4 income/preferences, version 5 bills/revisions/occurrences/allocations/attention. Preserve supported old versions, defaults and omitted optional sections.
- Restore requires `confirm: true`, validates all relationships, rewrites ownership to the signed-in user and replaces only their data inside the atomic restore boundary. Never replace auth users/sessions; reject incomplete domain groups.
- Preserve the pre-card backup safeguard: it cannot overwrite an existing credit workspace while omitting debt and linked cash. Validate all retained goal/forecast/tax-pot/contribution/category references.
- Export delivery history in CSV only; JSON excludes notification logs, leases/tokens and secrets. New persistence needs deliberate CSV/JSON coverage and backward-compatibility decisions.
- Reuse `apps/api/src/export/csv.ts` for quoting/formula protection. Report amounts remain integer pence; filtered feature CSVs retain their documented formats. Streaming routes set `keepDbOpen` until response completion.
- Test round trips, old versions, missing/incomplete groups, malformed links, user scope, exact amounts and rollback. Update relevant feature/README backup documentation when formats change.

## 240 - Notifications and disabled schedules

- Do not add Cron Triggers.
- `apps/api/wrangler.toml` keeps `[triggers] crons = []` so a deploy removes schedules; omitting `crons` would leave the old ones in place.
- The `scheduled` handler stays in the Worker and its tests, but nothing invokes it in production.
- If it runs, it acts only at 07:00 `Europe/London`, using the tested shared gate and the scheduled timestamp.
- Create one pinned database connection per scheduled invocation, `SET ROLE finance_app`, list users with `app.auth_scope = schedule`, then set `app.user_id` for each user. Honour notification settings, de-duplicate successful sends and serialize delivery with a per-user lease. That scope does not unlock financial tables.
- Use `ctx.waitUntil`, isolate failing checks/daily/weekly sends, and report failures through Workers observability.
- Weekly digests run on Sunday.
- Planned entries never count as paid deposits or logged interest.
- Reuse established stable delivery keys and retry semantics for FSCS, PSA, LISA and income checks; edits/failures must not produce duplicate successful sends. Escape dynamic email content.
- The in-app attention centre is `GET /api/attention` (shared `buildAttentionItems` in `reminders.ts`, dashboard `AttentionPanel`): current enabled reminders plus bills awaiting confirmation and credit-card data gaps (missing statement day, APR above 100%). It is current state, not email de-duplication, and needs overview/bills/credit/settings read for API tokens. PWA push (PRJ-2090) is implemented: `push_subscriptions` store (forced RLS, capability endpoints never exported/logged, known push hosts only), RFC 8292 VAPID + RFC 8291 aes128gcm sender in `notifications/push.ts`, Settings opt-in/test push, service-worker `push`/`notificationclick` handlers with same-origin paths only. It stays off until the owner runs `npm run vapid:generate` (writes keys to local secret files, never prints them; rotation invalidates subscriptions) and `secrets:sync`; the dormant scheduled handler sends push alongside new daily reminders if a schedule is ever re-enabled, and 404/410 responses prune subscriptions.
- Older feature docs may describe a daily job as active. The empty production Cron configuration is authoritative; correct such wording when editing those docs. Retaining scheduled tests does not authorize adding a schedule.

## 250 - Browser data state and interactions

- Use `AppShell`, `RequireAuth`, React Router and existing TanStack Query patterns. Keep navigation/route registration/lazy loading consistent with `main.tsx`.
- Reuse same-origin `request`/`ApiError` in `sheet/api.ts` and feature adapters: credentials, shared response schemas and 401 sign-in handling. Never bundle secrets/database clients into web code.
- Successful mutations invalidate/update all affected queries: balances, overview, history, ISA, interest, net worth, planning/tax summaries as applicable. Do not leave stale totals appearing current.
- Include useful empty/loading/error/success states. Prevent duplicate submissions, preserve draft input on failure and reflect actual saving/completion status.
- Display exact editable amounts with shared parsing/validation. Financial optimistic updates must follow existing patterns and roll back accurately.
- Preserve theme/preferences and sheet/table keyboard/touch behaviour. Browser storage is for appropriate drafts/preferences, never credentials or a hidden authoritative ledger.
- Controls act on real data; no decorative buttons, fabricated finances or placeholder production features.

## 260 - Design system UI toolbox and motion

### Use the libraries broadly

- Every UI creation/change must actively use the established toolbox: shadcn/ui for accessible foundations, Animate UI for animated controls, Magic UI for polished accents and read-only number transitions, React Bits for distinctive visual treatments, and Motion (`motion/react`) for gestures, transitions and layout. Backend-only work needs no visual dependencies.
- Maximize useful reuse of Motion, Animate UI, React Bits and Magic UI across new screens and redesigned elements. Inspect all four for suitable components before designing; implement the suitable choices rather than merely noting that the libraries were consulted. Prefer existing library-based components over plain replacements or bespoke animation code.
- Use Animate UI broadly for buttons, tabs, popovers and other available animated controls; Motion for hover/press/release, entrances/exits, disclosure and layout; Magic UI for summaries, status accents and read-only numbers; React Bits for tasteful headers, borders, empty states and other suitable visual details. These are roles to evaluate, not permission to add placeholder UI.
- Combine complementary libraries across a screen wherever their roles fit. Make broad use of the toolbox while keeping each element coherent: avoid stacking several competing effects on one control, obscuring financial data, or adding continuous decoration to dense tables.
- Reuse `apps/web/src/components/ui`, `components/animate-ui`, `components/magic-ui` and `components/react-bits`. Registry aliases live in `apps/web/components.json`; check current official docs before adding components, use official registry source and retain attribution. Keep dependencies in the npm web workspace.
- Match Manrope typography, green accents, neutral surfaces, generous spacing, rounded panels, clear hierarchy and shared `app.css` tokens. Support light/dark themes; icon-only Lucide controls have accessible names. New screens use responsive `AppShell` and real empty/loading/error/success states and actions.

### Fast fluid interaction states

- With normal motion enabled, every changing visual state must transition smoothly into and out of its state. Cover hover/hover-out, active/pressed, pointer or keyboard release, focus/blur, selection, expanded/collapsed, loading and disabled appearance wherever applicable. No instant visual snapping, including when a pointer leaves or a press is cancelled.
- Default interaction timing: hover/color/border/shadow changes 120-200 ms; press feedback 80-120 ms; release/return 140-200 ms. Popovers/dialogs enter and exit in 160-240 ms; layout/disclosure transitions use 180-280 ms. These are design targets, not a claim that all existing controls already comply; align shared timing/easing defaults when implementing new UI.
- Start feedback immediately with zero deliberate delay, then interpolate over the short duration. Use gentle ease-out or a short well-damped Motion spring with minimal overshoot. Controls remain responsive; never delay the actual action, keyboard focus, validation, disabling or accurate data updates until an animation finishes.
- Declare CSS transitions on the base element so both entry and return animate; explicitly list the properties that change, such as color, background-color, border-color, box-shadow, opacity and transform. Never rely on hover-only transition declarations, `transition: all`, or zero-duration normal-motion overrides.
- Motion controls need defined resting, hover and pressed states with an explicit shared transition so release returns smoothly. Prefer `whileHover`/`whileTap` and existing animated controls; keyboard and touch feedback must work too. CSS and Motion must not compete to animate the same property on the same element.
- Animate both entrance and exit for conditionally mounted panels/overlays using the existing presence patterns or `AnimatePresence`; preserve Radix semantics and focus handling. Interrupted or rapidly repeated interactions continue from the current visual value without resetting, flashing, jumping or leaving a stuck pressed state.
- Prefer opacity/transform for movement and avoid layout shifts from hover or press. Keep timing/easing consistent through shared components and motion/style tokens; when introducing a new control, improve its reusable primitive where appropriate so sibling instances share the behaviour.

### Accessibility and verification

- Honour `MotionConfig reducedMotion="user"`, the existing reduced-motion hook and `prefers-reduced-motion` CSS. Reduced motion is the explicit exception to the no-instant-transition rule: remove nonessential movement/number animation and allow immediate or minimal non-spatial state changes. Essential focus, status and financial information remain visible and timely.
- Never animate editable values or use animation to calculate money. Read-only animated money rounds to integer pence and exposes the exact amount to assistive technology. Background effects stay finite, subtle and away from dense financial data.
- Preserve keyboard access, visible focus, labelled fields, contrast and Radix dialog focus management. Review hover-in/out, press/release/cancel, rapid repetition, keyboard/touch, enter/exit and interrupted states for desktop/mobile, both themes and reduced motion. Use Vitest for new logic; follow the standing preference in rule 20 instead of adding/running browser tests by default.
- Before finishing UI work, review actual library reuse and state transitions, including the return to rest. Explain any suitable library/component omitted for a concrete accessibility, clarity or performance reason; do not default to minimal library use out of convenience.

## 270 - Accessibility responsive behaviour and performance

- Preserve keyboard access, visible focus, field labels, sufficient contrast, semantic controls, meaningful validation and Radix dialog focus management.
- Financial meaning survives without color/hover/motion. Provide exact accessible money values, useful headings/status messages and chart/table alternatives where needed.
- Review changed UI for desktop/mobile, light/dark themes and reduced motion, including touch targets, overflow, forms, dialogs and dense tables. Do not launch browser verification unless the user requests it.
- When browser tests are explicitly requested, use role/label selectors and observable outcomes rather than implementation details or fragile timeouts. Cover changed principal flows and interaction regressions, including smooth state entry/return, press cancellation, keyboard/touch feedback and the reduced-motion exception in rule 260.
- Preserve lazy loading; avoid heavy effects in financial grids, unnecessary requests, render loops, duplicate calculations and third-party runtime assets.
- Do not cache API finances or show stale offline numbers for apparent speed. Before completion verify toolbox reuse, shell/tokens, touch/keyboard, themes, motion and relevant checks.

## 280 - PWA offline shell and quick update

- `requireAuth` covers every `/api/*` route except `/api/health`, `/api/auth/*` and the public `/api/agent-guide`; Bearer API tokens are checked per endpoint resource/action there.
- Create the auth client inside the request from `c.env`.
- Do not add CORS.
- The service worker (`apps/web/src/sw`) caches only the static shell and hashed assets; it must never cache `/api/*`, non-GET or cross-origin requests, and offline pages show `offline.html`, never stale numbers.
- `/sw.js` is served `no-cache` from `cloudflareHeadersFile`.
- Quick update (`/quick-update`): the queue is `quickUpdateQueue` (active accounts that are stale for their own `stale_after_days` or older than the chosen days, default 7).
- Edits stay in session storage and save in one `POST /api/balances/bulk` call at the end, so a session is one `bulk_update` audit event and every snapshot goes through `upsertBalanceSnapshot` for today in `Europe/London`.
- `needsConfirmation` asks before a change over 20% or a falling regular saver.
- Never animate the editable value.
- Preserve service-worker registration/update toast and static install metadata/icons without weakening cache/CSP boundaries.
- Test cache exclusions/offline fallback and quick-update queue/confirmation/draft recovery/bulk save when affected. Local passkeys use localhost, not an IP.

## 290 - Tests and verification

- Vitest includes `packages/*/src/**/*.test.ts`, `apps/*/src/**/*.test.ts` and `scripts/**/*.test.ts`; shared/DB aliases resolve source directly. Use isolated fixtures/dependencies, never production credentials/data.
- Focused commands: `npm run test:unit -- <test paths>` and `npm run test:e2e -- <spec paths>`. Extend nearby suites; avoid tests that only mirror implementation.
- Financial cases cover exact pence/signs, rounding, unknown vs zero, London/tax-year edges, plans/future exclusions and assumptions. API cases cover auth, cross-user reads/writes/links and atomic failures.
- Playwright runs Chromium mobile (Pixel 7) and desktop. Managed servers are real Hono on PGlite and Vite; migrations come from the ordered journal. Reuse `e2e/support/sign-in.ts`.
- `PLAYWRIGHT_NO_SERVER=1` requires suitable existing test servers; never aim tests at production. `FINANCE_E2E_WEB_PORT`/`FINANCE_E2E_API_PORT` support isolated ports/results.
- Default local checks are `typecheck`, `lint`, `agents:check` and relevant unit tests. Do not add or run Playwright/end-to-end tests unless explicitly requested, as specified in rule 20. Automatic CI uses lint, typechecks, generated-context checks and unit tests; browser tests are manual. `lint` checks security/config, not general formatting or complete type safety.
- Worker/runtime changes require local bundle validation below. Documentation/generator-only changes need generator tests/context checks, not unrelated browser suites.
- Run one focused verification batch after implementation/tests, then recheck failures or newly changed areas only. Report failed/pre-existing checks honestly without weakening them.

## 300 - Deployment operations and recovery

- `apps/api/wrangler.toml` configures Worker `finance`, `finance.humza.website/*`, Vite `../web/dist` assets, SPA fallback, API-first routing, disabled workers.dev/preview URLs and `[triggers] crons = []`. Preserve one origin.
- For local Worker validation on Windows, build required assets/packages then run `node node_modules/wrangler/bin/wrangler.js deploy --dry-run=true --config apps/api/wrangler.toml` directly and confirm `--dry-run: exiting now`. Do not use `npm exec`, which can consume the dry-run option. Deployment is separate.
- `deploy:worker` builds/publishes the app. Live migration/deployment requires the corresponding task authorization, not merely an implementation request.
- `.github/workflows/ci.yml` checks pull requests; `.github/workflows/deploy.yml` checks main pushes and automatically releases successful ones to the sole `production` environment. A manual dispatch on main retries the current commit. The production job builds first, verifies the checked SHA is still main's head with `scripts/production-release.mjs`, requires `DATABASE_URL` and `CLOUDFLARE_API_TOKEN`, then migrates and deploys Worker `finance` and its assets before a read-only health check. One non-cancelling `finance-production` concurrency group keeps migrations and deployment together; stale reruns skip release. Preserve production environment protections. Keep existing Worker secrets in Cloudflare; do not run `secrets:sync` or rotate auth credentials for routine CI releases. The account comes from Wrangler config. Do not add staging/preview sites. See `docs/deployment.md`.
- `secrets:sync` can pull Neon config, write local secret files and deploy. `secrets:rotate-auth` writes/deploys a new secret and invalidates previous sessions. Do not run casually or disclose values.
- Preserve rate-limit KV, observability and security headers. Diagnose with sanitized error/status information; never dump environment values or sensitive requests.
- Recovery respects statements, history/audit and supported backup versions. Avoid destructive resets/seeds on real data and preserve explicit archive/delete/restore confirmations.

## 310 - Keep rules and documents current

- Every new feature or meaningful change updates relevant numbered sections here and applicable `docs/`/README material in the same change. Documentation is part of completion, not an optional later task.
- Review impact on routes/screens, contracts, tables/migrations, money/date/sign semantics, ownership/security, defaults/preferences, financial sources/assumptions, imports/exports/backups, reminders, UI patterns, commands and deployment.
- Document actual implemented behaviour, named helpers/entry points, constraints, compatibility and tests. Replace stale statements rather than append contradictions; never claim research/planned features or disabled schedules are live.
- Statutory tables/source URLs stay authoritative in shared code. Update rule summaries alongside them and verify official sources when changing legal/tax rules. Do not silently promote future assumptions to confirmed facts.
- `AGENTS.md` is canonical. Level-two headings use `## 00 - Title`, then increasing multiples of 10 (10, 20, ...; three digits supported). Lower-level headings stay inside a category. Update the rule map if categories change; never edit generated rule copies.
- `npm run agents:sync` generates numbered always-on `.cursor/rules/*.mdc`, full `CLAUDE.md`, `.windsurfrules`, `.github/copilot-instructions.md` and `.aider.conf.yml` (reads AGENTS.md). It removes obsolete rules carrying the project generated banner while preserving unrelated handwritten rules.
- The same command generates ignore files from `scripts/ignore-base.mjs`, installs missing pinned skills from `skills-lock.json` and mirrors `.agents/skills` into `.claude/skills`/`.windsurf/skills`.
- Run sync after changes to this file, ignore sources or the skill lock, then `npm run agents:check`. Commit canonical/generated updates together. Missing, edited or stale generated instructions fail checks; test generator changes in `scripts/agents.test.ts`.
- Review rule/doc impact before finishing; if behaviour/guidance did not change, do not manufacture documentation churn. Never put secrets or personal financial records in guidance/examples.
