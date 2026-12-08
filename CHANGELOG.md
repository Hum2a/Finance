# Changelog

History of [Hum2a/Finance](https://github.com/Hum2a/Finance), reconstructed from the git log and the unused notes in `.changeset/`. Dates are the commit dates on `main`.

Packages stay private and are still version `0.0.0`. Changeset files record intent for a future private version bump. They have not been consumed into npm releases, so this file does not pretend those bumps already shipped. The live app is whatever `main` last deployed to [https://finance.humza.website](https://finance.humza.website).

## Unreleased

- Repository documentation: contributing guide, security policy, code of conduct, support notes, changelog, issue forms, pull request template, code owners and editor config.
- Architecture and development guides. Agent workflow notes now live in `docs/development.md`.

## 2026-11-07

- Launch-video notes and still, kept out of the product UI. No financial records are in that material.

## 2026-10-06

- Automatic production release: a successful push to `main` migrates and deploys Worker `finance` after checks. Pull requests do not deploy.
- Emma and Monzo spending import, including the local `emma:import` command, account mapping and duplicate handling.
- Monthly credit-card repayment plans, separate from posted purchases and repayments.
- Steadier sessions, including renewal of the cookie and the stored expiry together.

## 2026-10-05

- Bills display preferences and analytics: layouts, filters, and figures that stay exact when the chart is only a visual ratio.

## 2026-10-04

- Bills and subscriptions: schedules, revisions, receipts, reminders, shared costs and version 5 backups.
- Payroll sources and payments, annual take-home estimates, tax codes, and quick contract receipts.
- PayPal and Revolut as account providers.
- Optional daily 1p challenge that catches up when the app opens.
- Passwordless login email through Resend, and a slotted code entry.
- Spending CSV import into categories and budgets.
- Production cron triggers removed. Reminder preferences remain. The morning job does not run until a schedule is added again.
- Documentation and the Finance mark.

## 2026-10-01

- Initial tracker: accounts, balances, interest, goals, ISA and Lifetime ISA rules, Personal Savings Allowance, FSCS exposure, forecasts, maturity rollover, tax-year reports, freelance income and the tax pot.
- Account activity with statements, linked transfers and editable posted movements.
- Reference rates, real returns and idle-cash comparisons.
- Passkeys, the installable shell, and quick update for stale balances.
- Email reminder rendering, with delivery still depending on a schedule that production does not enable.
- Forced row security, versioned JSON backup, and the private changeset workflow.
