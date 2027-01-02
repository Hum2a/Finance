<p align="right"><a href="README.md">Guides</a> · <a href="../README.md">Finance</a></p>

# Credit cards

Open **Credit cards** to add a card using the issuer picker, including American Express, Barclaycard, MBNA and Capital One. Enter its name, last four digits if useful, credit limit, purchase APR and opening balance. No full card numbers, expiry dates, CVVs or bank credentials are stored.

## Balances and activity

Debt is positive integer pence. Purchases, cash advances, interest and fees increase debt; repayments and refunds reduce it. A negative closing balance means the issuer holds money in credit for you. Debt and credit balances appear separately.

Choose whether the opening balance is at the start of the day or at closing. A start-of-day balance includes new movements on that date, useful for a fresh card. A closing balance and dated statements already include that date's transactions. Later posted movements update debt until the next checkpoint. A dated balance snapshot (recorded manually, from Emma, or via the API, one per card per day through `POST /api/credit/balances/bulk`) is a closing checkpoint like a statement: it already includes that day's movements, and on the same day it takes precedence over a statement, which takes precedence over the opening balance. Record historical transactions to explain spending and reconcile statements; do not count them twice by moving the opening checkpoint onto an earlier date without adjusting its balance.

Pending charges reserve available credit without changing posted debt. Pending refunds and repayments do not free credit until confirmed. Planned entries are excluded; confirm the actual posted date when they happen. The Direct Debit setting records your arrangement and never posts a payment automatically.

## Statements and repayments

Copy the actual closing balance, minimum payment and due date from the issuer's statement. The schedule can suggest a closing and due date, but verify both. The minimum is not guessed from a percentage. This distinction follows [MoneyHelper's credit-card guide](https://www.moneyhelper.org.uk/en/everyday-money/credit/simple-guide-to-credit-cards).

Assign repayments to a statement, or use receipt-date matching. A receipt on the statement closing day is already included in that statement and does not count again towards its subsequent payment. Unassigned repayments before the next statement are matched to the earlier cycle. Explicit assignments override this matching. Later statements supersede older unpaid cycles rather than adding the same rolling debt to the current minimum twice.

Refunds reduce current debt but do not automatically satisfy minimum repayments. A late warning records whether logged repayments received by the due date covered the minimum, even if it was paid later. Record issuer-confirmed corrections where its treatment differs.

Optionally link a posted repayment to an active non-ISA cash account. Enter the actual cash debit date and the card's receipt date. Both records save, edit and delete together. Do not also add a separate cash withdrawal. The cash movement is classified as a card repayment, reducing cash balances without inflating withdrawals or new-funding analytics. Manage that linked movement in **Credit cards**.

## Balance transfers, card lifecycle and analytics

Use the balance-transfer form to reduce debt on one card, add it to the other, and record its exact fee. Both sides and the fee save, edit and delete together. Plans remain excluded until confirmed. Debt in transit between two tracked cards remains part of the overall debt history. Transfers are excluded from purchase and repayment totals; fees remain visible as a cost.

Purchase and transfer promotional APRs and their end dates are separate. They are reminders and context; actual charged interest is recorded from the issuer. Frozen and closed cards retain their balances. Archiving preserves debt and history; restore before editing it. Available credit is never counted as savings or net cash.

Spending analytics separate purchases less refunds, repayments, actual interest and fees. Add categories to purchases and refunds for category totals. The payoff planner is an approximation using a fixed APR, monthly interest and fixed payments, with no new spending or fees. It does not model promotional expiry, mixed rates or the issuer's repayment allocation. The [FCA repayment-allocation rules](https://handbook.fca.org.uk/handbook/conc6/conc6s7) explain why a simple fixed-rate model cannot replace the issuer's figures.

## Monthly totals and payment plans

Choose **Monthly totals & plans**, or the matching button on a card. Pick a month to see posted spending less refunds, actual repayments, interest/fees, installment payments, your repayment target and the amount left against it. Pending charges remain separate. The card filter also controls the combined totals.

**Edit monthly plan** sets an optional monthly spending limit and regular repayment. Installments are added to the regular amount. A total override replaces the entire target for just the selected month; clearing it restores the normal schedule. If there is no manual target or installment, Finance uses the latest issuer statement's unpaid minimum when its due date is in that month. Unknown future minimums stay unknown.

Use **Split purchase** on recorded activity, or **Split a purchase** in the monthly view, for a Flex-style repayment plan. Enter the agreed total including any known interest/fees, number of months and first date, then build the list. Spare pennies go to the earliest payments and month-end dates keep their original anchor. Edit individual lines or select any group in **Choose installments to adjust**. Apply exact amounts, fixed changes, percentages or a total split repeatedly; each change uses the current draft. Saved plans can be reopened and edited or removed. Purchases are recorded once; creating a plan never creates another charge. Actual repayments are compared to the card's monthly target, without guessing allocation to individual purchases. Check your agreed schedule against [Monzo's installment guidance](https://monzo.com/help/monzo-flex/Choosing-an-instalment-plan).

For a longer 0% period, open **Pay the remaining balance later**. Set a final date and the fixed amount you expect to repay then. **Use recorded 0% end date** chooses the day before the earliest recorded zero-rate offer ends; verify the appropriate offer for your balance. **Use current balance** copies today's known debt for editing. The final target replaces regular/installment targets in that month; regular targets stop afterward, while any later explicit installments stay visible for correction. This is your manual target, not a forecast of future interest or debt. Earlier statement minimums still apply, including during a [Lloyds 0% period](https://www.lloydsbank.com/credit-cards/help-and-guidance/0-percent-credit-cards-explained.html). Finance highlights targets below known unpaid minimums or agreed installments. Provider arrangements must be changed separately.

Targets never post payments or move money. **Record actual repayment** uses the existing repayment form; confirm its actual amount/date and any linked cash debit. Plans save with a version check to prevent overwriting another open editor. Card edits retain them. Full CSV/JSON backups preserve plans, while older card backups restore without a plan.

## Import, export and backups

Import up to 200 rows into one card with `date` (YYYY-MM-DD) and `amount` (pounds). Optional: `type`, `status`, `merchant`, `category`, `note`, `card_id`. Repayments and refunds can use positive input amounts; the preview converts them to reductions. Correct errors and review possible duplicates before saving. Import saves atomically. Linked cash repayments and balance transfers use their forms.

Filtered CSV exports preserve exact dates, pounds and pence, categories, notes and linkage IDs. Full JSON and ZIP exports include all card, statement, balance-snapshot and movement data (`credit_balance_snapshots.csv` in the ZIP); backups from before balance snapshots restore with none. Restore validates their relationships. A backup predating credit cards cannot replace an existing card workspace because it would omit its debt and linked cash records.

## Publishing

Apply pending migrations in journal order before publishing the updated app and API, including `0026_lean_madelyne_pryor.sql` for repayment planning/version fields and `0028_naive_pixie.sql` for balance snapshots. Local verification uses an isolated database and does not migrate production.

Cashflow source groups (`GET /api/cashflow/upcoming`) carry the funding source's `connectionStatus`, a derived `connectionStale` flag (`bank_down` / `needs_renewal`) and `staleSources` listing the source id when stale; account overview rows carry `connectionStale` too.
