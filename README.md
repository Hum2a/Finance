# Finance

Personal finance tracker for savings, net worth, credit cards, spending, goals, freelance income and tax-year reports. Each signed-in person sees only their own rows. The accounts page is a spreadsheet for balances; the dashboard brings together savings, allowance, interest and risk summaries. Sign-in is passwordless, with registered passkeys also supported.

Money is integer pence. Interest rates are integer basis points (5.25% AER is 525). Dates and the UK tax year (from 6 April) use `Europe/London`. See [AGENTS.md](AGENTS.md).

## Stack

- npm workspaces + Turborepo
- `apps/web`: React 19 + Vite + TypeScript, served as static assets from the Worker
- `apps/api`: Hono on the same Cloudflare Worker at `finance.humza.website` (same origin, no CORS)
- `packages/db`: Drizzle ORM + Neon Postgres
- `packages/shared`: Zod schemas and types
- Vitest and Playwright
- Changesets (packages stay private)

## Auth

`POST /api/auth/login/request` with `{ "email" }` sends one Resend message from `Finance <noreply@humza.website>` with a 6-digit code and a magic link for any valid address. The response is the same whether or not the account already exists. The first successful code or magic link creates the user. A passkey cannot create an account.

Sessions last 90 days, refresh on use, and use an httpOnly, SameSite=Lax cookie. The cookie is `Secure` when `WEB_ORIGIN` is https.

OTP requests are capped at 5 per 15 minutes per IP and per email via the `RATE_LIMIT` KV namespace. Codes expire after 10 minutes and allow 5 attempts.

## Local setup

Node 22 (`/.nvmrc`). Package manager is npm.

```bash
npm install
npx playwright install chromium
copy .env.example .env
copy apps\api\.dev.vars.example apps\api\.dev.vars
```

Fill in `.env` and `apps/api/.dev.vars`:

| Name | Where | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `.env` and `.dev.vars` | Neon connection string. `neon env pull` writes it into `.env`. Drizzle reads `.env`. The Worker reads `.dev.vars` locally and a Worker secret in production. |
| `RESEND_API_KEY` | `.dev.vars` | Resend API key. Worker secret in production. |
| `BETTER_AUTH_SECRET` | `.dev.vars` | At least 32 characters. Worker secret in production. |
| `WEB_ORIGIN` | `.dev.vars` | `http://127.0.0.1:5173` locally. Production is `https://finance.humza.website`. |
| `OTP_TEST_HOOK` | `.dev.vars` only | `1` lets Playwright read the login code. Ignored unless `WEB_ORIGIN` is `http://` and is not `finance.humza.website`. |

Create the rate-limit namespace and put the id in `apps/api/wrangler.toml`:

```bash
npx wrangler kv namespace create finance-rate-limit
```

Apply the schema and optional fake accounts:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://127.0.0.1:5173. `db:seed` replaces savings rows for `SEED_USER_ID` (default `seed-user`) and does not touch other users.

`packages/db/migrations/0000_init.sql` creates the auth tables, savings tables, and `audit_events`. `npm run db:generate` is for later schema changes.

## DNS

The zone is `humza.website` on Cloudflare.

1. Point `finance.humza.website` at Cloudflare (proxied) on the `humza.website` zone.
2. Deploy the Worker `finance`. Its route is `finance.humza.website/*` (`apps/api/wrangler.toml`). That one Worker serves the Vite build and `/api/*`.
3. Remove any older Pages project or `finance.humza.website/api/*` route so they do not also answer the hostname.
4. Leave cookies first-party. Do not add CORS for the web app.

## Resend

The login email is sent from `noreply@humza.website`. In Resend, add the domain `humza.website` and publish the SPF and DKIM records it shows on the Cloudflare zone. Sending stays disabled until those records verify. The API key is `RESEND_API_KEY`, set with `wrangler secret put`, not in git.

## Export, backup, and audit

Signed-in routes:

- `GET /api/export/csv` downloads a zip of one CSV per table.
- `GET /api/backup` downloads a version 4 JSON backup of financial records and supported preferences. Notification delivery history and operational leases/tokens are excluded.
- `POST /api/backup/restore` with `{ "confirm": true, "backup": { ... } }` restores that user's records inside a transaction. Versions 1-4 are accepted, with older versions preserving omitted optional domains/preferences. Incomplete domain groups or invalid links are rejected; a pre-card backup cannot replace an existing card workspace while omitting its debt and linked cash. Ownership is rewritten to the signed-in user, without touching auth users or sessions. The Audit page provides the explicit replacement confirmation.
- `GET /api/audit` lists login, OTP requested, bulk update, delete, and restore. The log never stores the code or the magic link.

The Audit page is `/audit`.

## Security headers

Static assets (`apps/web/public/_headers`, copied into the Vite build) and Worker responses send the same set from `SECURITY_HEADERS` in `@finance/shared`: a strict CSP (`script-src 'self'`, no third-party script hosts), HSTS, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`. `style-src` allows `'unsafe-inline'` because the UI sets React `style` attributes.

## Tests and CI

`npm run test:e2e` starts `apps/api/src/e2e-server.ts` (the real Hono app on PGlite, with the OTP hook on) and Vite. The flow test reads the code from `GET /api/auth/test/otp`, adds an account, saves a balance, and checks the total. It does not run when `PLAYWRIGHT_NO_SERVER=1`.

GitHub Actions (`.github/workflows/ci.yml`) runs typecheck, lint, unit tests, and e2e on every push and pull request. On `main`, the `migrate` job then runs `npm run db:migrate`, and `deploy` runs `deploy:worker` and `secrets:sync`. Both jobs use the GitHub environment `production`. Add required reviewers on that environment so migrate and deploy wait for approval. Secrets for those jobs: `DATABASE_URL`, `RESEND_API_KEY`, `BETTER_AUTH_SECRET`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Web on port 5173 and API on port 8787 |
| `npm run dev:web` | Vite only. Proxies `/api` to the Worker |
| `npm run dev:api` | `wrangler dev` on `127.0.0.1:8787` |
| `npm run build` | Turborepo build |
| `npm run typecheck` | `tsc -b` |
| `npm run lint` | Checks CSP, frame denial, and that the OTP hook is not in production wrangler vars |
| `npm run db:generate` | `drizzle-kit generate` |
| `npm run db:migrate` | `drizzle-kit migrate` (needs `DATABASE_URL`) |
| `npm run db:seed` | Replace one user's savings rows with fake accounts |
| `npm run test:unit` | Vitest |
| `npm run test:e2e` | Playwright (mobile + desktop), plus the desktop OTP flow |
| `npm run deploy:worker` | Build the site and deploy the one Worker |
| `npm run secrets:sync` | Pull Neon env, then upload Worker secrets |
| `npm run secrets:rotate-auth` | Generate a new `BETTER_AUTH_SECRET` and upload it |
| `npm run agents:sync` | Regenerate agent instructions, ignore files, and project skills |
| `npm run agents:check` | Fail if those generated files drift |

## Deploy

`npm run deploy:worker` builds the Vite app and publishes Worker `finance` with that build as its assets. The hostname route is `finance.humza.website/*`. `workers.dev` is off. There is no second Worker.

Put `DATABASE_URL`, `RESEND_API_KEY`, and `BETTER_AUTH_SECRET` in `.env` (Neon writes `DATABASE_URL` on `neon env pull`). Then:

```bash
npm run secrets:sync
```

That refreshes `.env` from the linked Neon branch, copies those three values into `apps/api/.dev.vars`, and deploys Worker `finance` with those secrets. It does not upload `DATABASE_URL_UNPOOLED`, `NEON_BRANCH`, or `OTP_TEST_HOOK`. A missing name fails the command and is printed without its value.

`npm run secrets:rotate-auth` generates a new `BETTER_AUTH_SECRET`, writes it to `.env` and `apps/api/.dev.vars`, and deploys that same Worker with the new secret. Other Worker secrets stay as they are. Sessions signed with the previous secret stop working.

The Worker connects as `finance_app`. That role has no bypass of row security, so a query returns rows only for the signed-in user. The Neon SQL editor, using the table owner, sees no financial rows until `select set_config('app.user_id', '<id>', false)`.

## Agents

[AGENTS.md](AGENTS.md) is the canonical source for all project instructions. It has 32 numbered categories, from `00` through `310`, covering workflow, architecture, financial features, security, UI, verification and operations. Every agent should read it before changing the project.

`npm run agents:sync` generates one always-applicable `.cursor/rules/<number>-<title>.mdc` per numbered section, along with complete instructions for Claude, Windsurf and Copilot and an Aider configuration that reads `AGENTS.md`. Edit the canonical file rather than generated copies. Renaming/removing a section removes its obsolete generated rule; handwritten rules without the project banner are preserved. The previous single `finance.mdc` is replaced by the numbered files.

Use level-two headings such as `## 00 - Project and rule map`, with numbers increasing in multiples of 10. Use level-three headings within categories. Numbering organizes topics, rather than establishing precedence.

New UI follows the [design and motion rule](.cursor/rules/260-design-system-ui-toolbox-and-motion.mdc): broadly reuse Motion, Animate UI, React Bits and Magic UI, and provide fast, smooth transitions into and out of interaction states, including hover, press and release. Reduced-motion preferences are an explicit exception; editable financial values remain exact and unanimated.

For each new feature or meaningful behaviour change, update the affected categories and feature docs in the same change. The [maintenance rule](.cursor/rules/310-keep-rules-and-documents-current.mdc) makes this part of completing the work; it covers contracts, data, security, calculations, compatibility, UI and operational changes.

After editing `AGENTS.md`, `scripts/ignore-base.mjs` or `skills-lock.json`, run `npm run agents:sync` and then `npm run agents:check`. Include canonical and generated changes together. The check detects missing, edited and obsolete generated rules, ignore drift and skill-mirror drift. The sync also regenerates ignore files and restores/mirrors pinned project skills. Generator changes have focused tests in `scripts/agents.test.ts`.
