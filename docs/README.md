<p align="center">
  <img src="brand/mark.svg" width="56" height="56" alt="">
</p>

<h1 align="center">Guides</h1>

<p align="center">
  How the live app behaves.<br>
  <a href="../README.md">Back to Finance</a>
</p>

These notes match the code. Amounts are integer pence. Dates are London calendar days. A plan stays a plan until the receipt date is confirmed. Each query is limited to the signed-in person, and Postgres row security enforces the same boundary.

| Guide | Open it when you are |
| --- | --- |
| [Architecture](architecture.md) | Seeing how the Worker, packages and row security fit together |
| [Development](development.md) | Running checks, writing a changeset, or pointing a coding agent at the rules |
| [Account activity](account-activity.md) | Recording payments, statements, transfers or an ISA movement |
| [Daily 1p challenges](penny-challenge.md) | Setting up a saver that catches up calculated daily deposits when you open the app |
| [Credit cards](credit-cards.md) | Adding a card, a statement, a repayment or a balance transfer |
| [Spending imports](spending-imports.md) | Importing an Emma or Monzo CSV, choosing accounts and reviewing skipped rows |
| [Bills and subscriptions](bills-and-subscriptions.md) | Tracking commitments, renewals, receipts, shared costs and reserves |
| [Income and tax](income-and-tax.md) | Logging freelance cash, salary, or the tax pot |
| [Payroll and contracts](payroll.md) | Handling several jobs, monthly payroll, short roles or paid contract work |
| [Tax-year reports](tax-year-reports.md) | Reading or exporting one tax year |
| [Sign-in and sessions](sign-in.md) | Checking OTP, magic link, passkeys, 90-day sessions and redirect safety |
| [API tokens & MCP](api-tokens-mcp.md) | Creating scoped Bearer tokens, connecting agents to `/api/mcp`, or auditing calls |
| [API versioning](api-versioning.md) | Checking stability guarantees, deprecation rules and MCP protocol versions |
| [Data retention & privacy](data-retention.md) | Checking what is stored, exported, minimised and logged |
| [Email reminders](email-reminders.md) | Checking what a morning email would contain |
| [Production deployment](deployment.md) | Setting up automatic main releases, retrying a failed release or checking credentials |

Production has no cron trigger. Reminder preferences and the Settings test send still work. The morning job itself waits until a schedule is added again.

[AGENTS.md](../AGENTS.md) is the instruction file for coding agents. The folders below are history, kept so the original briefs stay readable:

| Folder | What it is |
| --- | --- |
| [prompts](prompts/README.md) | The briefs used to build each feature |
| [decisions](decisions/2026-10-01-open-banking-ais.md) | Research on open banking. The app does not connect to banks. |

The [Bills and subscriptions design](plans/bills-and-subscriptions.md) records the feature rationale and acceptance scenarios. The [bills guide](bills-and-subscriptions.md) documents implemented behaviour and its limits.
