---
'@finance/shared': minor
'@finance/db': minor
'@finance/api': minor
'@finance/web': minor
---

Add net worth. New account types cover workplace pensions, SIPPs, loans, student loans, mortgages and other liabilities (amounts owed are recorded as positive balances, with optional APR, monthly payment and end date). A dashboard Net worth panel shows cash, investments and pensions less liabilities and credit-card debt, with a history chart, and the allocation view gains a category breakdown. Net savings, ISA, rate, interest, forecast and FSCS figures are unchanged by pensions and liabilities. Each account can set how many days before its balance counts as stale, and the Accounts sheet can group by category with net subtotals. Apply migration 0011_net_worth before publishing.
