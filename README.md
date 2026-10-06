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
  <a href="AGENTS.md">Agent instructions</a>
</p>

<p align="center">
  <a href="https://github.com/Hum2a/Finance/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/Hum2a/Finance/actions/workflows/ci.yml/badge.svg"></a>
</p>

The accounts page is a spreadsheet of balances. The dashboard brings savings, allowance, interest and deposit protection into one view. Sign-in is a code or a magic link, and a passkey can be added afterwards from Settings.

Money is integer pence. Rates are integer basis points, so 525 is 5.25% AER. Calendar days and the UK tax year, which starts on 6 April, use `Europe/London`.

## What it keeps

| | |
| --- | --- |
| **Accounts** | Providers, balances, rates and net worth. Missing balances stay unknown. Opt-in [daily 1p challenges](docs/penny-challenge.md) catch up when you open the app. |
| **Payments** | Statements, transfers, ISA treatment and imports. [Guide](docs/account-activity.md) |
| **Credit cards** | Debt, statements, repayments and balance transfers. [Guide](docs/credit-cards.md) |
| **Interest** | Posted interest, plans, and Personal Savings Allowance. |
| **Goals** | Targets, a monthly forecast, and maturity rollover. |
| **Spending** | Emma and Monzo imports, posted card analytics, categories, recurring receipt badges, budgets and expected commitments. |
| **Bills & subscriptions** | Collection agenda, price revisions, trials/renewals, shared costs, payment reconciliation and calendar export. [Guide](docs/bills-and-subscriptions.md) |
| **Income** | Multiple payrolls, annual salary/take-home estimates, editable monthly pay, quick contract receipts, freelance records and a tax pot. [Guide](docs/income-and-tax.md) · [Payroll](docs/payroll.md) |
| **Reports** | One tax year, on screen, on paper, or as CSV. [Guide](docs/tax-year-reports.md) |
| **Quick update** | Stale balances, confirmed, then saved in one step. |
| **Audit** | Login, restores, deletes, and a versioned backup. |

Estimates say so. Planned payments stay plans until you confirm the date they actually happened.

## How it is built

One Cloudflare Worker, `finance`, serves `finance.humza.website`. The site is the Vite build. `/api/*` is Hono on the same origin, so cookies stay first-party.

| Piece | Role |
| --- | --- |
| `apps/web` | React 19, Vite, TypeScript |
| `apps/api` | Hono on the Worker |
| `packages/db` | Drizzle and Neon Postgres |
| `packages/shared` | Zod contracts and the financial calculations |
| Tests | Vitest and Playwright |
| Releases | Changesets. Packages stay private. |

npm workspaces and Turborepo. Node 22.

<details>
<summary><strong>Sign-in</strong></summary>

<br>

`POST /api/auth/login/request` with `{ "email" }` sends one message from `Finance <noreply@humza.website>`: a 6-digit code and a magic link. Any valid address receives that message. The reply is the same whether the account is new or already exists. The first successful code or magic link creates the person. A passkey never creates an account. There is no sign-up screen.

Sessions last 90 days and renew on use at most daily, with both browser-cookie and database expiry renewed together. They sit in an httpOnly, SameSite=Lax cookie, `Secure` when `WEB_ORIGIN` is https. Reopening the site restores a valid session; temporary session-check failures offer a retry. Sign-in returns to the requested app page. See [sign-in and session behaviour](docs/sign-in.md).

A code request is limited to 5 per 15 minutes per IP and per email, counted in the `RATE_LIMIT` KV namespace. Codes expire after 10 minutes and allow 5 attempts. Passkey verification uses the same limit.

</details>

<details>
<summary><strong>Run it locally</strong></summary>

<br>

```bash
npm install
npx playwright install chromium
copy .env.example .env
copy apps\api\.dev.vars.example apps\api\.dev.vars
```

| Name | Where | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `.env` and `.dev.vars` | Neon connection string. `neon env pull` writes it into `.env`. Drizzle reads `.env`. The Worker reads `.dev.vars` locally and a Worker secret in production. |
| `RESEND_API_KEY` | `.dev.vars` | Resend API key. Worker secret in production. |
| `BETTER_AUTH_SECRET` | `.dev.vars` | At least 32 characters. Worker secret in production. |
| `WEB_ORIGIN` | `.dev.vars` | `http://127.0.0.1:5173` locally. Production is `https://finance.humza.website`. |
| `OTP_TEST_HOOK` | `.dev.vars` only | `1` lets Playwright read the login code. Ignored unless `WEB_ORIGIN` is `http://` and is not `finance.humza.website`. |

Create the rate-limit namespace and put its id in `apps/api/wrangler.toml`:

```bash
npx wrangler kv namespace create finance-rate-limit
```

Apply the ordered migrations, then optionally load fake accounts for one user:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://127.0.0.1:5173. Vite is on 5173 and proxies `/api` to Wrangler on 8787. `db:seed` replaces savings rows for `SEED_USER_ID` (default `seed-user`, email `seed@finance.local`) and leaves every other person untouched. Schema changes go through `npm run db:generate`, then a reviewed migration. The journal in `packages/db/migrations` is the chain tests and production both run.

</details>

<details>
<summary><strong>Deploy</strong></summary>

<br>

`npm run deploy:worker` builds the Vite app and publishes Worker `finance` with that build as its assets. The route is `finance.humza.website/*`. `workers.dev` and preview URLs are off.

The zone is `humza.website` on Cloudflare.

1. Point `finance.humza.website` at Cloudflare (proxied) on the `humza.website` zone.
2. Deploy Worker `finance`. Its route is `finance.humza.website/*` in `apps/api/wrangler.toml`.
3. Remove any older Pages project or extra route for that hostname so only this Worker answers it.

Login mail is sent from `noreply@humza.website`. In Resend, add the domain `humza.website` and publish the SPF and DKIM records on the Cloudflare zone. Sending stays off until those records verify. The key is the `RESEND_API_KEY` secret.

```bash
npm run secrets:sync
```

That refreshes `.env` from the linked Neon branch, copies `DATABASE_URL`, `RESEND_API_KEY` and `BETTER_AUTH_SECRET` into `apps/api/.dev.vars`, and deploys those Worker secrets. It leaves `DATABASE_URL_UNPOOLED`, `NEON_BRANCH` and `OTP_TEST_HOOK` where they are. A missing name stops the command and is printed without its value.

`npm run secrets:rotate-auth` writes a new `BETTER_AUTH_SECRET` and deploys it. Sessions signed with the previous secret stop working.

GitHub Actions runs lint, typechecks, generated-context checks and unit tests on main pushes and pull requests. Every successful push to `main` automatically builds the app, applies production migrations and deploys the single production Worker. Releases are serialized; old reruns cannot replace the latest main commit. A manual workflow dispatch on main retries the current commit. No staging or preview site is created. Playwright remains available for explicit manual runs.

The `production` GitHub environment needs only `DATABASE_URL` and `CLOUDFLARE_API_TOKEN`. The Cloudflare account is in Wrangler config; login and email secrets remain on the Worker and are preserved across releases. Environment approval rules, if added, will hold the release until approved. See [automatic production deployment](docs/deployment.md) for setup, retry and recovery.

</details>

<details>
<summary><strong>Backup, audit and row access</strong></summary>

<br>

| Route | What it does |
| --- | --- |
| `GET /api/export/csv` | A zip, one CSV per table. |
| `GET /api/backup` | Version 5 JSON of financial records, bills and supported preferences. Delivery history, leases and tokens stay out. |
| `POST /api/backup/restore` | `{ "confirm": true, "backup": { ... } }` replaces that person's records in one transaction. Versions 1–5 restore. Older files preserve omitted sections when retained links remain valid. Incomplete groups and broken links are rejected. A backup from before credit cards cannot replace an existing card workspace. Ownership is rewritten to the signed-in person. Auth users and sessions stay. |
| `/api/bills` | User-owned definitions and effective-dated revisions, receipt allocations, review/bulk changes, attention and duplicate reconciliation. Reads never post payments. |
| `GET /api/audit` | Login, OTP requested, bulk update, delete and restore. The log never stores the code or the magic link. |

The Audit page is `/audit`, and that is where a restore is confirmed.

The Worker connects as the `finance_app` role. That role cannot bypass row security, so a query returns a financial row only when it belongs to the signed-in person. In the Neon SQL editor, which uses the table owner, set the person first:

```sql
select set_config('app.user_id', '<id>', false);
```

Static files (`apps/web/public/_headers`) and Worker responses share `SECURITY_HEADERS` from `@finance/shared`: `script-src 'self'`, no third-party script hosts, HSTS, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`. `style-src` allows `'unsafe-inline'` because the UI sets React `style` attributes.

Production cron is empty. The reminder handler remains in the Worker and can still be tested from Settings. [Email reminders](docs/email-reminders.md) describes what it would send at 07:00 London time if a schedule were added again.

</details>

<details>
<summary><strong>Scripts</strong></summary>

<br>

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

`npm run test:e2e` starts the real Hono app on PGlite, with the OTP hook on, and Vite. The flow reads the code from `GET /api/auth/test/otp`. It stays idle when `PLAYWRIGHT_NO_SERVER=1`.

</details>

<details>
<summary><strong>For agents</strong></summary>

<br>

[AGENTS.md](AGENTS.md) is the only source of project instructions. It has 32 numbered categories, `00` through `310`: workflow, architecture, financial features, security, UI, verification and operations. Read it before changing the project.

`npm run agents:sync` writes one always-on `.cursor/rules/<number>-<title>.mdc` per section, plus Claude, Windsurf, Copilot and Aider copies that read `AGENTS.md`. Edit the canonical file. Generated copies carry a banner and are replaced on the next sync. A renamed or removed section drops its old rule. Handwritten rules without that banner stay.

Headings look like `## 00 - Project and rule map`, with numbers rising in multiples of 10. The numbers organise topics. They do not rank them.

New UI follows the [design and motion rule](.cursor/rules/260-design-system-ui-toolbox-and-motion.mdc): Motion, Animate UI, React Bits and Magic UI, with smooth transitions into and out of hover, press and release. Reduced motion is the exception. Editable amounts stay exact and still.

When behaviour changes, update the affected category and the feature guide in the same change. The [maintenance rule](.cursor/rules/310-keep-rules-and-documents-current.mdc) treats that as part of finishing. After editing `AGENTS.md`, `scripts/ignore-base.mjs` or `skills-lock.json`, run `npm run agents:sync` and then `npm run agents:check`.

`docs/prompts/` holds the original feature briefs. `docs/decisions/` holds research. The guides and the code are what the app does today.

</details>
