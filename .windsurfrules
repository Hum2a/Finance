<!-- do not edit — generated from AGENTS.md -->

# Finance - Agent Instructions

> Single source of truth for AI coding agents. Run `npm run agents:sync` after edits. Generated files carry a "do not edit" banner. If they drift, `npm run agents:check` fails.

## Project

**Finance** is a single-user personal finance tracker. TypeScript monorepo: React 19 + Vite and Hono on one Cloudflare Worker at `finance.humza.website` (the site and `/api/*`), Neon Postgres + Drizzle, npm workspaces + Turborepo.

The signed-in app is the savings sheet and dashboard. `GET /api/health` stays public. Sign-in is passwordless Better Auth (email OTP and magic link).

## Hard rules

1. Money is always integer pence. Never store pounds. Never use floating point for money. `MONEY_MINOR_UNIT` in `@finance/shared` is `pence`.
2. Calendar dates and "today" use `Europe/London`. `APP_TIMEZONE` in `@finance/shared` is that zone. Do not use the server's local zone or UTC as the user's calendar day.
3. npm workspaces only. Never pnpm or yarn. Scripts are `<domain>:<action>`. Bare names are only the aggregates `dev`, `build`, and `typecheck`.
4. On Workers, create the database and Better Auth inside the request (`createDb` / `createAuthDb` with `c.env.DATABASE_URL`). Never a module-scope database or auth client. Never read `process.env` at module load. Bindings exist only per request.
5. The web app and API share one origin on one Worker. The route is `finance.humza.website/*`. `/api/*` runs the Worker; other paths are static assets. Cookies are first-party. Do not add CORS for the web app.
6. Secrets stay out of git, out of the client bundle, and out of Cursor context. `DATABASE_URL`, `RESEND_API_KEY`, and `BETTER_AUTH_SECRET` are Worker secrets. `ALLOWED_EMAIL` is a non-secret var.
7. Auth is passwordless. Only `ALLOWED_EMAIL` may receive a code or sign in. Every other address gets the same generic response and no email. The first successful login creates the user. There is no sign-up screen.
8. Sessions last 90 days, refresh on use, and use an httpOnly, Secure, SameSite=Lax cookie. Secure is on when `WEB_ORIGIN` is https, so local http dev can still store the cookie.
9. OTP requests are limited to 5 per 15 minutes per IP and per email. Codes expire in 10 minutes and allow 5 attempts.
10. `requireAuth` covers every `/api/*` route except `/api/health` and `/api/auth/*`. Create the auth client inside the request from `c.env`. Do not add CORS.
11. Savings tables (`providers`, `accounts`, `balance_snapshots`, `rate_history`, `contributions`) each have `user_id`. Every query filters by it, including this single-user app. Latest balances go through `latestBalancesForUser`. A same-day balance is replaced with `upsertBalanceSnapshot` (unique on account and recorded day). Interest rates are integer basis points (`RATE_UNIT` is `basis_points`; 525 = 5.25% AER). The UK tax year starts on 6 April; derive the `2026/27` label with `ukTaxYear`. ISA limits are `ISA_ALLOWANCE_PENCE` (overall £20,000, Lifetime ISA £4,000) and are passed into `summariseIsaAllowance`. Deleting a provider or savings account sets `archived_at` unless the request has `confirm=true`.
12. `audit_events` records login, OTP requested, bulk balance update, delete, and restore. Never store the OTP, magic link, or a secret in `detail`. `OTP_TEST_HOOK=1` works only when `WEB_ORIGIN` is `http://` and is not `finance.humza.website`. Do not set that flag in production `wrangler.toml`. The route is `GET /api/auth/test/otp` and it returns 404 whenever the gate is off.

## Stack

- npm workspaces + Turborepo
- `apps/web`: React 19 + Vite + TypeScript, built into the Worker's static assets
- `apps/api`: Hono on that same Cloudflare Worker
- `packages/db`: Drizzle ORM + `@neondatabase/serverless` (`drizzle-orm/neon-http`). Migrations via drizzle-kit (`db:generate`, `db:migrate`)
- `packages/shared`: Zod schemas and types used by web and api
- Vitest (`test:unit`), Playwright (`test:e2e`, mobile and desktop projects)
- Better Auth passwordless sign-in (email OTP + magic link, Resend, allowlist)
- Changesets for version notes. Packages stay private

## Layout

- Shared contracts live in `packages/shared`. Web and API import them. Do not duplicate Zod schemas in either app.
- `packages/db` exports `createDb` (Neon HTTP) and `createAuthDb` (pooled, for Better Auth). Both are per-request and include the savings schema. Callers pass the URL in. Better Auth still receives only `authSchema` (its `account` table is not a savings account).
- `AGENTS.md` is the only file to edit for agent instructions. `agents:sync` writes `.cursor/rules/finance.mdc`, `CLAUDE.md`, `.windsurfrules`, `.github/copilot-instructions.md`, and `.aider.conf.yml`.
- Ignore files are generated from `scripts/ignore-base.mjs` by the same command: `.gitignore`, `.cursorignore`, `.cursorindexingignore`, and `.aiderignore`.
- Project skills are listed in `skills-lock.json`. The same command installs them into `.agents/skills` and copies them to `.claude/skills` and `.windsurf/skills`.

## UI and interaction standard (applies to every future prompt)

- Every prompt that creates or changes UI must use the established design system and the full UI toolbox: shadcn/ui for accessible controls, Animate UI for animated interactions, Magic UI for useful visual accents and number transitions, React Bits for distinctive decorative treatments, and Motion (`motion/react`) for transitions, layout, and gestures. Consult all five when planning new UI; compose appropriate components from this toolbox rather than introducing a separate visual style. Backend-only work does not need visual dependencies.
- Reuse `apps/web/src/components/ui`, `components/animate-ui`, `components/magic-ui`, and `components/react-bits`. Registry aliases live in `apps/web/components.json`; use official registry source and keep attribution when adapting components. Check current official docs before adding new library components. Keep dependencies in the npm web workspace.
- Match the Finance shell: Manrope typography, green accents, neutral surfaces, generous spacing, consistent rounded panels, clear data hierarchy, and shared CSS tokens in `app.css`. Support both light and dark themes. Use Lucide icons with accessible names on icon-only controls.
- New screens belong in the responsive `AppShell`. Include useful empty, loading, error, and success states. Controls must perform real actions using real data; do not add decorative buttons, fabricated financial data, or placeholder features.
- Add purposeful, restrained motion using the shared components and `MotionConfig reducedMotion="user"`. Honour `prefers-reduced-motion` in CSS and number animations. Keep background effects finite, subtle, and away from dense financial data. Never animate editable values or replace accurate financial calculations with animation math; any animated money display rounds to integer pence and exposes the exact amount to assistive technology.
- Preserve keyboard access, visible focus, labelled fields, sufficient contrast, and Radix focus management for dialogs. Verify new UI at desktop and mobile widths, in both themes, and with reduced motion. Add Playwright coverage for user-facing behaviour and Vitest coverage for new logic.
- Before finishing any UI prompt, check that the change reuses this toolbox, fits the existing visual system, works on touch and keyboard, and passes the relevant checks. Do not force every effect into every individual control; consistency, readability, and performance govern which components are used.

## Editing checklist

1. Match surrounding code style.
2. Keep diffs focused. Do not add product features unless asked.
3. New logic needs a Vitest test. User-visible behaviour needs a Playwright test.
4. Run `agents:sync` after changing this file, `scripts/ignore-base.mjs`, or `skills-lock.json`.
5. Never commit `.env`, `.dev.vars`, or secret values.
