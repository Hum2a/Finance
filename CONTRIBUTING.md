# Contributing

Finance is a private repository owned by [Humza Butt](https://github.com/Hum2a) (`Hum2a`). It is not open source. There is no public contribution programme, bounty or “good first issue” queue meant for outside callers. People with access to the repository can still use this guide so changes stay reviewable.

## Before you change behaviour

1. Read [AGENTS.md](AGENTS.md) and the feature guide under [docs/](docs/README.md) for the area you are touching.
2. Look at `git status` and leave unrelated work alone.
3. Trace the change through the shared contract, database, API, UI, exports and tests when those layers exist for the feature.

Documentation-only edits still need to match the code. Do not describe a planned or disabled path as if it were live. Production cron is empty. Open banking is research only.

## Branches and pull requests

- Branch from `main`.
- Open a pull request against `main`. Do not merge it yourself unless you are the owner and the checks you care about have passed.
- Use the pull request template. Say what changed, how you checked it, and any assumption a reviewer should see.
- A successful push to `main` can migrate the production database and deploy [finance.humza.website](https://finance.humza.website). Treat that branch as production.

## Checks

```bash
npm run typecheck
npm run lint
npm run agents:check
npm run test:unit
```

Add or extend a Vitest file for new financial logic, ownership rules and atomic writes. Playwright is optional unless the task asks for a browser run. Details are in [Development](docs/development.md).

If you edit `AGENTS.md`, `scripts/ignore-base.mjs` or `skills-lock.json`, run `npm run agents:sync` and commit the generated files with the canonical edit. Do not hand-edit the generated rule copies.

Add a changeset with `npx changeset` when the change is worth a private package note. Packages are not published to npm.

## Data and secrets

- Do not commit `.env`, `apps/api/.dev.vars`, credentials, OTPs, magic links or personal bank exports.
- Do not put real balances, account numbers, card data or customer emails in issues, pull requests or fixtures.
- `imports/private/` is gitignored. Never force-add it.
- Audit details stay minimal: ids, amounts, counts or delivery keys. Never the note body or the email body.

## Code style

The repo uses TypeScript strictness, 2-space indentation and LF line endings (see `.editorconfig`). Match the surrounding file. Money stays integer pence. Dates that mean a calendar day stay `YYYY-MM-DD` in `Europe/London`.

## Conduct and security

Be decent to the people who can see this repo. [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) is the Contributor Covenant. Vulnerability reports go through [SECURITY.md](SECURITY.md), not a normal issue full of exploit detail.
