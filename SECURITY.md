# Security

Finance stores personal financial records. The repository is private. The live app is [https://finance.humza.website](https://finance.humza.website), served by Cloudflare Worker `finance`.

## Reporting a vulnerability

Write to the maintainer, [Humza Butt](https://github.com/Hum2a), through a [private security advisory](https://github.com/Hum2a/Finance/security/advisories/new) on this repository.

Do not put exploit steps, session cookies, magic links, one-time codes or live financial data in a normal GitHub issue or pull request. If you are unsure whether something is sensitive, use the advisory.

Include:

- What you found, and which route, screen or job is involved
- The effect (for example, another person’s rows, a forged session, or a backup that restores the wrong owner)
- How far you got, without attaching real customer data
- The commit or the production date you tested, if you know it

Humza reviews reports himself. There is no bug-bounty programme and no guaranteed response window. Please allow a reasonable interval before any further disclosure. He will reply on the advisory when there is something useful to say.

## Supported versions

| Version | Supported |
| --- | --- |
| `main`, deployed to finance.humza.website | Yes |
| Older commits and local branches | No |

Packages in this repo are private and are not published to npm. There is no separate supported release line.

## What helps

These boundaries are intentional. A report that breaks one of them is in scope:

- Authentication and sessions (email code, magic link, passkeys, cookie flags, session renewal)
- Forced Postgres row security and the `finance_app` role
- Ownership checks on linked records, imports, backups and restores
- Worker secrets, CSP, and caching of `/api/*` or financial responses
- Export and spreadsheet formula injection

## Out of scope

- The production cron list is empty on purpose. A reminder that does not send overnight is not, by itself, a vulnerability.
- Missing open-banking connections. The app does not talk to banks.
- Social-engineering of the account holder, or physical access to an unlocked browser session.
- Third-party outages at Neon, Resend, Cloudflare or GitHub.
- Findings that require a leaked `.env`, Worker secret or database owner credential that was never committed here.

## Secrets in git

If you see a credential, one-time code or personal export in the tree, report it the same way and do not copy the value into the advisory body. Name the file and the commit. Rotate the secret after the report is seen. `npm run secrets:rotate-auth` replaces `BETTER_AUTH_SECRET` and signs everyone out. Database and Resend keys are rotated in their own dashboards and then updated as Worker secrets.
