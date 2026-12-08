# Support

Finance is a private personal ledger maintained by [Humza Butt](https://github.com/Hum2a). It is not a hosted product with a help desk, status page or support contract.

## Using the app

The live site is [https://finance.humza.website](https://finance.humza.website). Sign in with the email code or magic link. Passkeys are added afterwards from Settings. Feature behaviour is described in the [guides](docs/README.md).

Estimates are labelled as estimates. They are not tax advice, and the app does not file with HMRC or move money at a bank.

## Questions and bugs

If you have access to this repository:

- Report a defect with the bug form. Leave out real balances, account numbers, emails and secrets.
- Request a change with the feature form.
- For a how-to, start with the [guides](docs/README.md). Issue forms are the two templates on [new issue](https://github.com/Hum2a/Finance/issues/new/choose).
- Report a vulnerability through [SECURITY.md](SECURITY.md).

There is no service-level agreement. The owner reads issues when working on the project.

## Running it yourself

Setup is in the [README](README.md#getting-started). You need your own Neon database, and your own Resend and Cloudflare credentials if you send mail or deploy. `npm run db:seed` is for an isolated development user. Do not point it at a database that holds records you need to keep.

Production deploys from `main`. Recovery notes are in [deployment](docs/deployment.md).
