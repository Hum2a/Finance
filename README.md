<p align="center">
  <img src="docs/brand/mark.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Finance</h1>

<p align="center">
  A private UK ledger for savings, spending, credit and tax.<br>
  Each signed-in person sees only their own rows.
</p>

<p align="center">
  <a href="https://finance.humza.website"><strong>finance.humza.website</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="docs/README.md">Guides</a>
  &nbsp;&middot;&nbsp;
  <a href="CONTRIBUTING.md">Contributing</a>
  &nbsp;&middot;&nbsp;
  <a href="AGENTS.md">Agent instructions</a>
</p>

<p align="center">
  <a href="https://github.com/Hum2a/Finance/actions/workflows/deploy.yml"><img alt="Deploy status" src="https://github.com/Hum2a/Finance/actions/workflows/deploy.yml/badge.svg"></a>
  <a href="https://finance.humza.website"><img alt="Live app" src="https://img.shields.io/badge/live-finance.humza.website-32684b"></a>
  <img alt="Node.js 22 or newer" src="https://img.shields.io/badge/node-22%2B-339933?logo=nodedotjs&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white">
  <img alt="Private repository" src="https://img.shields.io/badge/repository-private-6b7280">
</p>

Finance is Humza Butt’s personal finance tracker. The accounts page is a spreadsheet of balances. The dashboard brings savings, allowance, interest and deposit protection into one view. Sign-in is a code or a magic link, and a passkey can be added afterwards from Settings.

Money is integer pence. Rates are integer basis points, so 525 is 5.25% AER. Calendar days and the UK tax year, which starts on 6 April, use `Europe/London`. Estimates say so. Planned payments stay plans until you confirm the date they actually happened.

There is no public demo account and no screenshot in this README. The signed-in app holds real financial records, and the [live site](https://finance.humza.website) is the place to use it.

## Contents

- [What it keeps](#what-it-keeps)
- [How it is built](#how-it-is-built)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Deployment](#deployment)
- [Backup, audit and row access](#backup-audit-and-row-access)
- [Contributing](#contributing)
- [Licence](#licence)
- [Contact](#contact)

## What it keeps

| | |
| --- | --- |
| **Accounts** | Providers, balances, rates and net worth. Missing balances stay unknown. Opt-in [daily 1p challenges](docs/penny-challenge.md) catch up when you open the app. |
| **Payments** | Statements, transfers, ISA treatment and imports. [Guide](docs/account-activity.md) |
| **Credit cards** | Debt, statements, repayments, balance transfers and monthly plans. [Guide](docs/credit-cards.md) |
| **Interest** | Posted interest, plans, and Personal Savings Allowance. |
| **Goals** | Targets, a monthly forecast, and maturity rollover. |
| **Spending** | Emma and Monzo imports, posted card analytics, categories and budgets. [Guide](docs/spending-imports.md) |
| **Bills** | Collection agenda, price revisions, trials, shared costs, reconciliation and calendar export. [Guide](docs/bills-and-subscriptions.md) |
| **Income** | Payroll, take-home estimates, contract receipts, freelance records and a tax pot. [Guide](docs/income-and-tax.md) · [Payroll](docs/payroll.md) |
| **Reports** | One tax year, on screen, on paper, or as CSV. [Guide](docs/tax-year-reports.md) |
| **Quick update** | Stale balances, confirmed, then saved in one step. |
| **Audit** | Login, restores, deletes, paginated filterable log, and a versioned backup. |
| **API & MCP** | Scoped Bearer tokens (`fin_live_…`), `POST /api/mcp`, and public `/api/agent-guide`. [Guide](docs/api-tokens-mcp.md) |

Signed-in pages: `/` accounts, `/dashboard`, `/activity`, `/cards`, `/interest`, `/goals`, `/spending`, `/bills`, `/income`, `/reports`, `/quick-update`, `/settings` and `/audit`. `/login` is the only signed-out page.

## How it is built

One Cloudflare Worker, `finance`, serves [finance.humza.website](https://finance.humza.website). The site is the Vite build. `/api/*` is Hono on the same origin, so cookies stay first-party. There is no staging site and no bank feed. Open-banking notes in `docs/decisions/` are research only.

| Piece | Role |
| --- | --- |
| `apps/web` | React 19, Vite, TypeScript, Tailwind CSS 4 |
| `apps/api` | Hono on the Cloudflare Worker, Better Auth |
| `packages/db` | Drizzle and Neon Postgres |
| `packages/shared` | Zod contracts and the financial calculations |
| Tests | Vitest, and Playwright when you ask for it |
| Releases | Changesets. Packages stay private and are not published to npm. |

npm workspaces and Turborepo. Node 22. The shape of the Worker, database role and request lifecycle is in [Architecture](docs/architecture.md).

Sign-in sends one message from `Finance <noreply@humza.website>`: a 6-digit code and a magic link. Any valid address receives the same reply, whether the account is new or already exists. The first successful code or magic link creates the person. A passkey never creates an account. Sessions last 90 days. See [sign-in and session behaviour](docs/sign-in.md).

## Project structure

```text
apps/web/          React app, routes, service worker, static icons
apps/api/          Worker entry, feature routes, Wrangler config
packages/shared/   Contracts and pure calculations (pence, tax years, ISA, bills)
packages/db/       Schema, factories, and the ordered migration journal
e2e/               Playwright flows
scripts/           Lint, agent sync, secrets, Emma import, release checks
docs/              Behaviour guides, architecture, and historical briefs
imports/           Local import guide; personal CSVs stay in imports/private/
.changeset/        Notes for private package versions
.github/           CI, issue forms, pull request template, code owners
```

## Getting started

### Prerequisites

- Node.js 22 or newer (`.nvmrc`) and npm 10 or newer. The lockfile is pinned to npm 11.19.1.
- A Neon Postgres database for local Drizzle commands.
- A Resend API key if you want login email. The Worker will not send mail without it.
- Cloudflare Wrangler access only when you deploy. Local `npm run dev` still needs the Worker bindings in `apps/api/.dev.vars`.

### Install

```bash
npm install
```

Playwright’s Chromium build is only needed for `npm run test:e2e`:

```bash
npx playwright install chromium
```

### Environment

Copy the examples. Never commit `.env` or `apps/api/.dev.vars`.

```powershell
Copy-Item .env.example .env
Copy-Item apps\api\.dev.vars.example apps\api\.dev.vars
```

```bash
cp .env.example .env
cp apps/api/.dev.vars.example apps/api/.dev.vars
```

| Name | Where | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `.env` and `.dev.vars` | Neon connection string. `neon env pull` writes it into `.env`. Drizzle reads `.env`. The Worker reads `.dev.vars` locally and a Worker secret in production. |
| `RESEND_API_KEY` | `.dev.vars` | Resend API key. Worker secret in production. |
| `BETTER_AUTH_SECRET` | `.dev.vars` | At least 32 characters. Worker secret in production. |
| `WEB_ORIGIN` | `.dev.vars` | `http://127.0.0.1:5173` locally. Production is `https://finance.humza.website`. |
| `OTP_TEST_HOOK` | `.dev.vars` only | `1` lets Playwright read the login code. Ignored unless `WEB_ORIGIN` is `http://` and is not `finance.humza.website`. Never set it in production Wrangler vars. |

Create the rate-limit namespace and put its id in `apps/api/wrangler.toml` before relying on login limits locally:

```bash
npx wrangler kv namespace create finance-rate-limit
```

### Run

Apply the ordered migrations, then optionally load fake accounts for one user:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://127.0.0.1:5173. Vite is on 5173 and proxies `/api` to Wrangler on 8787.

`db:seed` replaces savings rows for `SEED_USER_ID` (default `seed-user`, email `seed@finance.local`) and leaves every other person untouched. Use it on isolated development data. Schema changes go through `npm run db:generate`, then a reviewed migration. The journal in `packages/db/migrations` is the chain tests and production both run.

Day-to-day checks, changesets and coding-agent rules are in [Development](docs/development.md).

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Web on port 5173 and API on port 8787 |
| `npm run dev:web` | Vite only. Proxies `/api` to the Worker |
| `npm run dev:api` | `wrangler dev` on `127.0.0.1:8787` |
| `npm run build` | Turborepo build |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | Checks CSP, frame denial, and that the OTP hook is absent from production Wrangler vars |
| `npm run db:generate` | `drizzle-kit generate` |
| `npm run db:migrate` | `drizzle-kit migrate` (needs `DATABASE_URL`) |
| `npm run db:seed` | Replace one user's savings rows with fake accounts |
| `npm run emma:import` | Preview a local Emma CSV; `--setup` maps accounts, `--apply` imports after review. [Guide](imports/README.md) |
| `npm run test:unit` | Vitest |
| `npm run test:e2e` | Playwright on mobile and desktop, including the OTP flow |
| `npm run deploy:worker` | Build the site and deploy the Worker |
| `npm run secrets:sync` | Pull Neon env, then upload Worker secrets |
| `npm run secrets:rotate-auth` | Generate a new `BETTER_AUTH_SECRET` and upload it |
| `npm run agents:sync` | Regenerate agent instructions, ignore files and project skills |
| `npm run agents:check` | Fail if those generated files drift |
| `npm run assets:bank-logos` | Import selected bank logos from `apps/web/public/banks/sources.json` |
| `npm run web:icons` | Regenerate PWA icons |

`npm run test:e2e` starts the real Hono app on PGlite, with the OTP hook on, and Vite. The flow reads the code from `GET /api/auth/test/otp`. It stays idle when `PLAYWRIGHT_NO_SERVER=1`.

## Deployment

`npm run deploy:worker` builds the Vite app and publishes Worker `finance` with that build as its assets. The route is `finance.humza.website/*`. `workers.dev` and preview URLs are off. The zone is `humza.website` on Cloudflare.

1. Point `finance.humza.website` at Cloudflare (proxied) on the `humza.website` zone.
2. Deploy Worker `finance`. Its route is `finance.humza.website/*` in `apps/api/wrangler.toml`.
3. Remove any older Pages project or extra route for that hostname so only this Worker answers it.

Login mail is sent from `noreply@humza.website`. In Resend, add the domain `humza.website` and publish the SPF and DKIM records on the Cloudflare zone. Sending stays off until those records verify. The key is the `RESEND_API_KEY` secret.

```bash
npm run secrets:sync
```

That refreshes `.env` from the linked Neon branch, copies `DATABASE_URL`, `RESEND_API_KEY` and `BETTER_AUTH_SECRET` into `apps/api/.dev.vars`, and deploys those Worker secrets. It leaves `DATABASE_URL_UNPOOLED`, `NEON_BRANCH` and `OTP_TEST_HOOK` where they are. A missing name stops the command and is printed without its value.

`npm run secrets:rotate-auth` writes a new `BETTER_AUTH_SECRET` and deploys it. Sessions signed with the previous secret stop working.

GitHub Actions runs lint, typechecks, generated-context checks and unit tests on main pushes and pull requests. Every successful push to `main` builds the app, applies production migrations and deploys the single production Worker. Releases are serialized. A manual workflow dispatch on main retries the current commit. Playwright stays a manual run. The `production` GitHub environment needs `DATABASE_URL` and `CLOUDFLARE_API_TOKEN`. Setup, retry and recovery are in [automatic production deployment](docs/deployment.md).

Production cron is empty. The reminder handler remains in the Worker and can still be tested from Settings. [Email reminders](docs/email-reminders.md) describes what it would send at 07:00 London time if a schedule were added again.

## Backup, audit and row access

| Route | What it does |
| --- | --- |
| `GET /api/export/csv` | A zip, one CSV per table. |
| `GET /api/backup` | Version 5 JSON of financial records, bills and supported preferences. Delivery history, leases and tokens stay out. |
| `POST /api/backup/restore` | `{ "confirm": true, "backup": { ... } }` replaces that person's records in one transaction. Versions 1–5 restore. Older files preserve omitted sections when retained links remain valid. Incomplete groups and broken links are rejected. A backup from before credit cards cannot replace an existing card workspace. Ownership is rewritten to the signed-in person. Auth users and sessions stay. |
| `/api/bills` | User-owned definitions and effective-dated revisions, receipt allocations, review and attention. Reads never post payments. |
| `GET /api/audit` | Login, OTP requested, bulk update, delete and restore. The log never stores the code or the magic link. |

The Audit page is `/audit`, and that is where a restore is confirmed.

The Worker connects as the `finance_app` role. That role cannot bypass row security, so a query returns a financial row only when it belongs to the signed-in person. In the Neon SQL editor, which uses the table owner, set the person first:

```sql
select set_config('app.user_id', '<id>', false);
```

Static files (`apps/web/public/_headers`) and Worker responses share `SECURITY_HEADERS` from `@finance/shared`: `script-src 'self'`, no third-party script hosts, HSTS, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`. `style-src` allows `'unsafe-inline'` because the UI sets React `style` attributes.

## Contributing

This is a private repository maintained by [Humza Butt](https://github.com/Hum2a). It is not an open-source project and it does not accept drive-by public contributions. If you have been invited to work in the repo, read [CONTRIBUTING.md](CONTRIBUTING.md), [Development](docs/development.md) and [AGENTS.md](AGENTS.md) before changing behaviour. Report vulnerabilities through [SECURITY.md](SECURITY.md).

## Licence

All rights reserved. Finance is a private repository owned by Humza Butt. There is no open-source licence. Do not copy, publish or redistribute the source, or any financial records it holds, without permission from the owner.

## Contact

- Humza Butt — [GitHub @Hum2a](https://github.com/Hum2a)
- Live app — [https://finance.humza.website](https://finance.humza.website)
- Questions about using the repo — [GitHub issues](https://github.com/Hum2a/Finance/issues), described in [SUPPORT.md](SUPPORT.md)
- Security — [SECURITY.md](SECURITY.md)
