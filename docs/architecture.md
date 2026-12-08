# Architecture

How Finance is put together. Behaviour of each feature lives in the [guides](README.md). Coding rules live in [AGENTS.md](../AGENTS.md).

## One origin

Cloudflare Worker `finance` serves `https://finance.humza.website/*`.

- Paths under `/api/*` run the Hono app in `apps/api`.
- Every other path is the Vite build from `apps/web/dist`, with the SPA fallback.
- Cookies are first-party. The app does not add CORS.
- `workers.dev` and preview URLs are disabled in `apps/api/wrangler.toml`.
- Production cron triggers are an empty list, so a deploy removes schedules. The `scheduled` handler remains in the Worker for tests. Nothing invokes it in production.

`apps/api/src/index.ts` is the Worker entry. `app.ts` builds the app per request: database, Better Auth, middleware and feature route registrars. Database clients and auth are created inside the request from bindings. They are never module-scope singletons.

## Packages

| Package | Owns |
| --- | --- |
| `@finance/web` | Routes in `apps/web/src/main.tsx`, pages, forms and same-origin API adapters |
| `@finance/api` | HTTP, auth, exports, and the writes that must be atomic |
| `@finance/shared` | Zod contracts and pure calculations: money, London dates, ISA, interest, bills, tax, credit |
| `@finance/db` | Drizzle schema, balance queries, and `packages/db/migrations` |

Shared code does not import the browser, the Worker or a live database. Web and API import contracts from `@finance/shared` rather than copying them.

Money is integer pence. Rates are integer basis points. “Today” is a `Europe/London` calendar date, not a truncated UTC timestamp. UK tax years start on 6 April. Report paths use dash years such as `2026-27`.

## Who can see a row

`requireAuth` covers every `/api/*` route except `/api/health` and `/api/auth/*`. The signed-in user comes from the session. Submitted `user_id` values are not trusted.

Migration `0018_row_level_security` creates the `NOLOGIN` role `finance_app` with `NOBYPASSRLS`, grants it table access, and forces row security on every table. Financial policies allow a row only when `user_id` equals `app.user_id`. An unset setting matches nothing. The Worker sets that value on a pinned connection (`createAuthDb`, `max: 1`, `SET ROLE finance_app`) for request and scheduled work. The Neon HTTP client has no session and is not used for interactive transactions.

Auth-table policies allow the login email, the session token, or the passkey credential for that request. User creation is allowed only when the new email equals `app.login_email` for that request.

## What a request writes

Statements are end-of-day checkpoints and already include same-day movements. Latest balances use `latestBalancesForUser`. A same-day statement uses `upsertBalanceSnapshot`.

Transfers, rollovers, linked card payments, opted-in Lifetime ISA bonus plans, imports and restores save in one transaction. Provider, account and goal deletion archives unless `confirm=true`.

JSON backup is version 5. Versions 1–5 still restore, with defaults for sections an older file omits. Restore rewrites ownership to the signed-in person and does not replace auth users or sessions. CSV export is the wider dump, including notification delivery history that JSON leaves out.

## What this app does not do

- It does not connect to banks. `docs/decisions/2026-10-01-open-banking-ais.md` is research.
- It does not move money. Penny-challenge deposits, bill schedules, card plans and payroll suggestions are records in this ledger.
- It does not submit returns to HMRC. Tax figures are estimates with their assumptions shown.
- It does not cache `/api/*` in the service worker. Offline pages show `offline.html`, never stale numbers.
