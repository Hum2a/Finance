<p align="right"><a href="README.md">Guides</a> · <a href="../README.md">Finance</a></p>

# Credit cards

Open **Credit cards** to add a card using the issuer picker, including American Express, Barclaycard, MBNA and Capital One. Enter its name, last four digits if useful, credit limit, purchase APR and opening balance. No full card numbers, expiry dates, CVVs or bank credentials are stored.

## Balances and activity

Debt is positive integer pence. Purchases, cash advances, interest and fees increase debt; repayments and refunds reduce it. A negative closing balance means the issuer holds money in credit for you. Debt and credit balances appear separately.

Choose whether the opening balance is at the start of the day or at closing. A start-of-day balance includes new movements on that date, useful for a fresh card. A closing balance and dated statements already include that date's transactions. Later posted movements update debt until the next statement. Record historical transactions to explain spending and reconcile statements; do not count them twice by moving the opening checkpoint onto an earlier date without adjusting its balance.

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

## Import, export and backups

Import up to 200 rows into one card with `date` (YYYY-MM-DD) and `amount` (pounds). Optional: `type`, `status`, `merchant`, `category`, `note`, `card_id`. Repayments and refunds can use positive input amounts; the preview converts them to reductions. Correct errors and review possible duplicates before saving. Import saves atomically. Linked cash repayments and balance transfers use their forms.

Filtered CSV exports preserve exact dates, pounds and pence, categories, notes and linkage IDs. Full JSON and ZIP exports include all card, statement and movement data. Restore validates their relationships. A backup predating credit cards cannot replace an existing card workspace because it would omit its debt and linked cash records.

## Publishing

Apply the savings-activity migration if it is still pending, then `0002_credit_cards.sql`, before publishing the updated app and API. Local verification uses an isolated database and does not migrate production.
