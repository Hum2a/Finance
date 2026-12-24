# Automatic production deployment

The sole live app is `https://finance.humza.website`, served by Cloudflare Worker `finance`. There is no staging site, branch preview or extra Worker. Wrangler disables `workers.dev`, preview URLs and production cron triggers.

Push a commit to `main` to release it. `.github/workflows/deploy.yml` runs lint, typechecks, instruction consistency and the full Vitest suite. Pull requests run those checks via `.github/workflows/ci.yml` without deployment. A manual `Deploy` workflow dispatch on main retries the current commit. Playwright is available for explicit manual runs and is not part of automatic release checks.

After checks pass, the `production` job installs dependencies and builds shared, database and web packages. It verifies the checked-out SHA is still the latest main commit using `scripts/production-release.mjs`, checks deployment credentials, then applies ordered database migrations before deploying the Worker and Vite assets. A final read-only `/api/health` request verifies that the site responds; it does not verify sign-in or database-backed workflows.

Migrations and deployment share a non-cancelling `finance-production` concurrency group. A running release finishes before the next starts; pending work is coalesced and stale commits skip production mutations. A new commit arriving after the head check can let the current release finish, followed by the newer successful release. A failed check or migration prevents deployment. A deployment failure after migrations may leave the database upgraded with the prior Worker version still live; investigate compatibility before rollback. Worker rollback does not roll back database changes.

## Credentials

Configure two secrets in the repository's **production** GitHub environment:

| Secret | Purpose |
| --- | --- |
| `DATABASE_URL` | The production Neon connection used to apply reviewed migrations |
| `CLOUDFLARE_API_TOKEN` | Deploy the existing `finance` Worker and its configured route |

The Cloudflare account ID is already in `apps/api/wrangler.toml`. Give the token **Editor** access to the existing `finance` Worker and **Workers Routes Write** on `humza.website`. The corresponding legacy permissions are Workers Scripts Edit and Workers Routes Edit. Prefer scoping access to this Worker and zone. See [Cloudflare Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/).

The Worker's `DATABASE_URL`, `RESEND_API_KEY` and `BETTER_AUTH_SECRET` remain in Cloudflare. Routine releases do not copy or rotate them. If the database connection changes, update the migration secret and the Worker binding deliberately together. Never put secret values in source, workflow text or command arguments. Token values go directly into the GitHub environment secret interface or protected CLI stdin.

GitHub Actions must be enabled. For fully automatic releases, the production environment must not require reviewers or a wait timer. Existing environment protections remain authoritative; the workflow does not bypass them. No production secrets are exposed to pull-request checks.

## Retry and verification

Open **Actions → CI → Run workflow**, choose `main`, and run it to retry the current commit. Rerunning an older commit verifies its checks but skips releasing it if main has advanced. Fix a failed check with a new commit rather than bypassing it. Release failures appear in the production job and do not count as successful deployments.

The release preflight has unit coverage for current main pushes/manual retries, older commits, branches, tags, pull requests and required credentials. [GitHub concurrency documentation](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) describes the pending-run behaviour.

## Migration rollback, forward-fix & disaster recovery

Finance intentionally runs a **single production Worker** (no staging/preview site) with local PGlite + Vitest verification before merge.

1. **Additive migrations first**: never rewrite or delete an applied migration in `packages/db/migrations/`. Prefer forward-fix migrations over destructive down-migrations.
2. **Before risky migrations**: create a Neon branch snapshot so you can compare or restore point-in-time if needed.
3. **Worker rollback**: rolling back the Worker in Cloudflare does **not** roll back Postgres migrations. Confirm schema compatibility with the previous Worker version first.
4. **Point-in-time recovery (Neon)**: use Neon's point-in-time restore onto a new branch, verify row counts and RLS (`select set_config('app.user_id', '<id>', false);`), then swap `DATABASE_URL` deliberately in both GitHub `production` secrets and Worker secrets.
5. **Health verification**: check `GET /api/health` (fast liveness) and `GET /api/health?deep=1` (DB connectivity, migrations table, KV binding, Resend key configured).
6. **Secret rotation**: `npm run secrets:rotate-auth` invalidates existing sessions and re-keys future token encryptions — plan token rotation alongside auth-secret rotation so Settings copy continues to work.
