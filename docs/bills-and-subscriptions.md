# Bills and subscriptions

Open **Bills & subscriptions** to add a bill, subscription or one-off invoice. Start with its name, expected amount, frequency and first due date. Account/card and category can be assigned later. Leave an unknown amount blank; zero means genuinely free. “Amount varies” labels the forecast as an estimate. The form previews the next dates before saving.

Schedules support every N days/weeks/months/years and a finite list of `date,amount` instalments, including a different final payment. Four weeks and one month differ. A 31st collection clamps in short months and returns to the 31st; explicit month-end and leap-day clamping are supported. Dates are London calendar dates, without guessed weekend or holiday shifting.

**Last collection date (optional)** sits beside the first date. Collections on that date are included; later expected collections stop. Leave it blank for ongoing payments. Saved receipts and occurrence exceptions remain in history. Change an existing schedule through **Edit future** and its effective date.

Choose **Selected instalment dates**, then **Build an instalment plan** for 1–120 dated payments every N days/weeks/months/years. Set a first amount and keep it level, increase/reduce it by a fixed amount, or increase/reduce it by a percentage each time. Each successive change uses the previous instalment, rounded to the nearest penny. The preview includes the final payment; **Use this instalment plan** replaces the draft list, which you can then edit manually.

**Adjust amounts** supports an exact replacement, a fixed increase/reduction, or a percentage increase/reduction for an ordinary bill, an individual occurrence, or the dated instalments in a draft. Instalments also support **Split a total equally**: spare pennies go to the earliest dates so the total stays exact. Existing-bill adjustments use only instalments on/after the revision date. Unknown amounts stay unknown for increases/reductions; explicit replacement or split amounts fill them. Negative/overflowing results are rejected. Preview, apply to the draft, review any manual final-payment changes, then save. These tools never create actual payments.

## Views and reminders

- **Upcoming** prioritises the next 30 days, with older unconfirmed collections after them. A passed date means “Needs confirmation”; it does not prove payment or failure. Snooze attention without changing the collection date.
- **Calendar** is a monthly agenda, useful on mobile as well as desktop. Filters cover name/tags, category, payment source, type and state.
- **All commitments** shows next collections, a 12-month cost, monthly equivalent and price changes. Select several bills to review a category/source/priority/pause change or archive/restore them together.
- **Review** explains recurring patterns and receipt matches. Review/edit a candidate, dismiss it, or revisit dismissed patterns. Confirm exact unambiguous receipts together; split, variable and ambiguous amounts use individual review.

Trials, renewal dates and cancel-by deadlines appear when within the chosen lead time. Cancellation can be requested or provider-confirmed; these fields never send a cancellation request. Pauses remove applicable expected dates without inventing catch-up bills.

Use **Cancellation & deadline reminders** when adding a bill, or **Reminders** beside an existing commitment. Cancellation, trial-end and renewal reminders have independent on/off switches. Enter a custom cancellation date, or leave it blank to use the explicit cancel-by deadline, estimated renewal-minus-notice date, or trial end, in that order. Cancellation reminders have their own 0–730-day lead time; blank inherits the bill's usual lead time. Changes through **Reminders** apply immediately, including to scheduled future revisions, and preserve terms, end dates, amounts and receipts.

**Deadlines to review** keeps overdue reminders until you dismiss them. Snooze seven days or choose a date using **Snooze through**; the reminder returns the following day. **Show snoozed and dismissed reminders** lets you restore a particular reminder. Disabling a reminder keeps its snooze/dismiss state, so restore a dismissed reminder if you want it again. Changing the deadline creates a new reminder key. A provider-confirmed cancellation suppresses cancellation prompts. The optional management link opens your provider's page; you still cancel with them directly.

**Calendar export** includes expected collections and enabled, unsnoozed/undismissed cancellation/trial/renewal deadlines in the next 12 months, with separate stable events and lead-time alarms. Your calendar app controls alert delivery. Downloads remain snapshots; re-export after changes and manage previously imported events in your calendar.

On opening, refresh or returning to the page, dates and evidence refresh. Opt-in automatic matching links existing exact receipts only when a fixed-price bill has an assigned source and exactly one unique, wholly unallocated merchant/date/amount match. It never creates a receipt. There is no cron, closed-app email or push service. Calendar downloads are snapshots; re-export after changes.

## Display, sorting and analytics

Bill names, amounts and dates use larger text and clearer contrast. Each collection shows a human-readable date, relative timing, payment source and state. **History** remains directly accessible; **More** reveals occurrence corrections and snoozing.

**Customise view** offers visual cards, a comfortable list or a compact list, with Forest, Ocean, Iris or Amber accents. Layout, colour, sorting and filters are saved in this browser, rather than changing financial records or being exported in backups. All styles support both themes and reduced motion.

Sort by next date, latest date, largest/smallest collection, name or attention. Unknown amounts/dates sort last. Choose a 7/30/90-day or 12-month upcoming window; earlier unresolved items remain available. Additional filters cover exact amount bands, importance, schedule, payment method and snoozed collections. **Clear filters** resets filtering without resetting appearance. Calendar days stay chronological, with the chosen ordering inside each day.

**Analytics** follows the selected month and collection filters: a six-month expected outlook, category/source breakdowns, largest monthly commitments, settlement counts and receipt/refund/reimbursement totals. Click a breakdown to filter the calendar or a commitment to open its history. **Exact chart figures** provides a readable table. Known totals explicitly add unknown invoices; variable costs remain estimates. Receipts are attributed to their collection month, and net allocated receipts are payments less refunds and reimbursements, rather than all bank/card spending.

## Confirming actual payments

**Record payment** lets you choose an existing receipt or create a manual receipt, with the actual date, amount and account/card. A single charge can be allocated across bills; several receipts can settle one bill. Clear “fully settles” to keep a partial balance. For variable invoices, confirm a different amount as full settlement or edit that individual occurrence's final invoice amount.

A manual cash receipt changes Spending, without changing account balance statements or creating a savings contribution. Reconcile balances through Activity where necessary. A manual card receipt creates a posted purchase/refund and updates tracked debt, without a duplicate cash debit. Pending/planned card entries, transfers and repayments cannot settle a bill. No bank payment is sent.

Refunds and shared-cost reimbursements remain separate from payment settlement. They change actual spending but do not silently reopen a bill or reduce a future charge. History shows full payment, refunds, reimbursement, actual receipt dates and your expected share. Linked receipts remain available outside the selected discovery range. Unlinking keeps the source receipt and recalculates settlement. Removing a source receipt also reopens any unsupported settlement; incompatible edits require unlinking first.

If an imported charge duplicates a manual bill receipt, Review offers **This is the same payment**. Confirm the dates/details: the imported receipt survives with its bank information and all allocations, and the manual duplicate is removed in one save. Similar amounts are suggestions, not proof of duplicates.

## Changes, reserves and other finances

Edit one collection to correct its date, invoice amount, note or explicit skipped/waived/failed/unpaid state. Edit future terms to create an effective-dated revision; previous receipts and price history remain. Choose a revision date after saved future exceptions/payments; correct those exceptions individually. Conflicting edits from another window are rejected. Archive retains history.

Shared costs record the full bank/card charge, your percentage share and actual reimbursements separately. Annual reserve suggestions subtract only your explicitly earmarked amount and divide the remaining need over monthly calendar saving opportunities, starting today and ending before the next charge. Goal/account links provide context; their whole balance is never assumed reserved, and no transfer happens.

Spending shows recurring receipt badges and a recurring filter, a bills summary, source-aware cash/card analytics and category budgets with remaining expected commitments inside the budget. Receipt actions can create a bill, link a receipt to an existing collection or open bill history for corrections/unlinking. Review highlights matching receipts with different amounts. Copy-last-month previews missing category budgets and leaves existing budgets untouched. Cash receipt history is paginated, so totals do not stop at the old 5,000-row cap.

“Before next payday” accepts a manual date or a selected role's expected payroll date. It shows commitments, not guaranteed available cash or confirmed income. Existing card statement minimums and tax obligations link to their original workspaces. Loan monthly amounts remain context where a reliable collection date is absent; principal/interest is not guessed. Cards and repayments remain separate timelines.

## Data and limits

All amounts calculate in integer GBP pence. Original foreign-currency details are descriptive only; enter the actual GBP invoice/payment and no exchange rate is invented. Missing amounts, incomplete sources and forecast assumptions stay visible.

Upcoming calculations span the previous/next 12 months; the calendar can compute another selected month. Every saved occurrence remains in history. Review starts with 400 days of receipts and supports another start date. Above 10,000 records per ledger, a warning marks discovery incomplete; narrow the range. Automatic matching is disabled on incomplete evidence. Future schedules use a bounded two-year calculation window.

JSON export version 5 and CSV include definitions, revisions, occurrence exceptions, allocations and attention preferences. All five JSON sections must appear together or all be omitted. Versions 1–4 still restore; omitted bills are preserved only when account/card/category/goal and receipt links remain valid. Incompatible restores fail atomically. Notification delivery history, secrets and operational leases stay outside JSON.

Reminder switches/custom dates/lead times, inclusive end dates and explicit instalment amounts are retained in revision JSON and `bill_revisions.csv`. Older configurations without reminder settings restore with enabled switches and the usual inherited lead time. No additional migration or backup version is needed for these settings.

The five tables use user-scoped queries, forced RLS and composite ownership foreign keys. Migrations 0023–0025 create them and protect correction/deletion integrity. The usual migration/build/release workflow is required before this feature is available on the production Worker.
