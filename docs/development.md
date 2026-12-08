# Development

Local setup, the commands that guard a change, and how coding agents should read this repo. Install, environment names and `npm run dev` are in the [README](../README.md#getting-started). Deployment is in [deployment](deployment.md).

## Daily checks

Finish the change, then run one focused batch:

```bash
npm run typecheck
npm run lint
npm run agents:check
npm run test:unit
```

`lint` checks security and config. It is not a formatter and it is not a full typecheck. New calculation, ownership and atomic-write logic needs a Vitest file next to the code. `npm run test:unit -- <path>` runs one file.

Playwright (`npm run test:e2e`) covers mobile and desktop browser flows. It is available when you want it. It is not part of the default local check or the automatic release job. Do not point it at production.

`npm run db:seed` replaces one user’s savings rows. Keep it on isolated development data.

## Changesets

Packages are private (`"access": "restricted"` in `.changeset/config.json`). `npx changeset` records a note in `.changeset/` when a change is worth a version. Nothing is published to npm. The repository [changelog](../CHANGELOG.md) is a history of the git log. It is not generated from those notes until a version command consumes them. Package versions in this repo are still `0.0.0`.

## Secrets

`DATABASE_URL`, `RESEND_API_KEY` and `BETTER_AUTH_SECRET` are Worker secrets. Example files list the names with empty values. Do not print `.env`, `.dev.vars`, Neon credentials, OTPs or magic links into chat, commits or issues. Personal Emma exports stay in `imports/private/`, which git ignores.

## For coding agents

[AGENTS.md](../AGENTS.md) is the only source of project instructions. It has numbered categories from `00` through `310`: workflow, architecture, financial features, security, UI, verification and operations. Read it before changing the project.

`npm run agents:sync` writes one always-on `.cursor/rules/<number>-<title>.mdc` per section, plus Claude, Windsurf, Copilot and Aider copies that read `AGENTS.md`. Edit the canonical file. Generated copies carry a banner and are replaced on the next sync. A renamed or removed section drops its old rule. Handwritten rules without that banner stay.

Headings look like `## 00 - Project and rule map`, with numbers rising in multiples of 10. The numbers organise topics. They do not rank them.

New UI follows the design and motion rule in category 260: Motion, Animate UI, React Bits and Magic UI, with smooth transitions into and out of hover, press and release. Reduced motion is the exception. Editable amounts stay exact and still.

When behaviour changes, update the affected category and the feature guide in the same change. Category 310 treats that as part of finishing. After editing `AGENTS.md`, `scripts/ignore-base.mjs` or `skills-lock.json`, run `npm run agents:sync` and then `npm run agents:check`.

`docs/prompts/` holds the original feature briefs. `docs/decisions/` holds research. The guides and the code are what the app does today.

Windows commands in this repo should work in PowerShell. The direct Wrangler dry-run used to validate a Worker bundle is documented in category 300. Do not use `npm exec` for that dry-run, because it can swallow the flag.
