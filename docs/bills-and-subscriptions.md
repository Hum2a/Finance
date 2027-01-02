# Bills and subscriptions

Open **Bills & subscriptions** to add a bill, subscription or one-off invoice. Start with its name, expected amount, frequency and first due date. Account/card and category can be assigned later. Leave an unknown amount blank; zero means genuinely free. “Amount varies” labels the forecast as an estimate. The form previews the next dates before saving.

Schedules support every N days/weeks/months/years and a finite list of `date,amount` instalments, including a different final payment. Four weeks and one month differ. A 31st collection clamps in short months and returns to the 31st; explicit month-end and leap-day clamping are supported. Dates are London calendar dates, without guessed weekend or holiday shifting.

**Last collection date (optional)** sits beside the first date. Collections on that date are included; later expected collections stop. Leave it blank for ongoing payments. Saved receipts and occurrence exceptions remain in history. Change an existing schedule through **Edit future** and its effective date.

Choose **Selected instalment dates**, then **Build an instalment plan** for 1–120 dated payments every N days/weeks/months/years. Set a first amount and keep it level, increase/reduce it by a fixed amount, or increase/reduce it by a percentage each time. Each successive change uses the previous instalment, rounded to the nearest penny. The preview includes the final payment; **Use this instalment plan** replaces the draft list, which you can then edit manually.

**Adjust amounts** supports an exact replacement, a fixed increase/reduction, or a percentage increase/reduction for an ordinary bill, an individual occurrence, or the dated instalments in a draft. Instalments also support **Split a total equally**: spare pennies go to the earliest dates so the total stays exact. Existing-bill adjustments use only instalments on/after the revision date. Unknown amounts stay unknown for increases/reductions; explicit replacement or split amounts fill them. Negative/overflowing results are rejected. Preview, apply to the draft, review any manual final-payment changes, then save. These tools never create actual payments.

## Views and reminders

For dated plans, **Choose installments to adjust** offers individual checkboxes, select-all/clear and an inclusive date range. Apply one change, select another group, then apply another: overlapping selections use their current revised amounts. Reopen a saved bill through **Edit future** to make further adjustments. Only dates on/after the revision's effective date are selectable; earlier saved receipts/history remain intact.

**Record payment** starts with that collection's due date, including historical and future collections. Change it when the actual payment happened on another day. A future default cannot be posted as an actual receipt. Selecting existing evidence uses its recorded date; returning to manual entry restores the collection date. Refunds and reimbursements start with today's London date because their receipt dates may differ from the original collection.

**Introductory prices & future changes** offers a quick trial → introductory offer → standard price setup, or up to 24 editable stages. Each stage applies on/after its London start date; the trial is zero through its inclusive end. Blank stage amounts remain unknown. Invalid drafts block saving. Quick setup keeps the collection cadence; check the preview against provider terms. Dated installments retain explicit amounts and use existing amount tools.

Finite plans show **Installment progress** in All commitments and Details & history: paid/total, partial payments, known remaining pence plus unknown amounts, next unsettled date and final date. Skipped/waived collections are separate from paid. Receipts and occurrence corrections are authoritative. Calculations limited to selected commitments also limit their saved history; other bills cannot inflate their counts or totals. Very long histories are marked incomplete after the bounded 5,000-collection calculation.

**Manage & review** records an actual cancellation request, optional follow-up date/reference, confirmation and effective cancellation date. Presets fill today's dates; no provider action is sent. Request/confirmation/completed-review dates cannot be in the future. Management applies immediately across revisions while preserving prices, cadence and materialized receipts. Confirmation suppresses unmaterialized collections from its effective date. **Review** flags possible positive recorded charges on/after that date, using a linked payment or assigned source plus exact normalized name/alias. Check final invoices and ambiguous merchants; dismiss individual flags. Only evidence loaded in the review range is checked, rather than a bank feed.

Choose a 1–24-month review cadence, next review date, or turn reviews off. Due reviews offer **Keep it**, **Pause**, and **Start cancellation**. Keep advances the review; a quick pause also advances an overdue review. Starting cancellation opens tracking so you can arrange it before recording the request. Reviews stop during requested/confirmed cancellation. Management also switches price-change reminders immediately and records a known exit fee; blank means unknown and zero means no fee. Follow-ups, reviews and prices use existing snooze/dismiss/restore controls and calendar alarms.

**Quick actions** previews an inclusive end after 1–120 remaining collections, a 1–24-calendar-month pause with schedule resumption, or skipping the next eligible future collection without receipts. Partial/settled collections cannot be skipped. End/pause actions create revisions after existing revisions and saved future occurrences; skip creates one exception. Arrange changes separately with providers. No action creates payment evidence or moves money.

**Templates** supports creating, editing, archiving/restoring and using reusable setups; **More options → Save as template** copies a commitment. **Use template** asks for a name and first date, then opens the ordinary form for review. Relative trial/end/installment/price-stage dates shift by the calendar-day offset from the template anchor. The chosen anchor supplies the collection day; month-end is retained only if the chosen date is month-end. Sources, automatic matching, reserves, cancellation/reviews/comparisons and receipts start fresh. Templates stay out of totals/reminders, cannot contain occurrences, and cannot become commitments in place.

**Planning → Compare plans** shows yearly monthly cost, annual upfront price, exact difference, monthly equivalent and break-even monthly payments rounded up. Free monthly plans never break even with a positive annual fee. Assumes the same service and unchanged prices, excluding refunds, discounts and exit fees. Remember comparison stores inputs without changing the schedule.

**Planning → Plan collection dates** selects active monthly/quarterly commitments, day 1–31 and the first day of an effective month. Preview that month's dates and collections through a chosen payday, plus next-year counts/costs. Short months clamp; original anchor month and cadence remain intact. Existing price stages/end dates can change a moved collection's price or final count. Confirm you arranged dates with providers before saving. The version-checked batch is atomic and rejects saved-future/revision conflicts; first-of-month transitions prevent duplicate same-cycle obligations.

**Planning → Preview cancellation savings** uses stop dates allowing recorded notice days, plus explicit known/unknown exit fees assumed payable on the stop date. It totals avoidable remaining amounts in the next 12 months, including price stages/partial balances and excluding paid/skipped/waived collections. A stop date beyond the preview year contributes neither savings nor exit fees to that year. Unknown costs and variable estimates remain visible; missing costs prevent a complete net figure. These are full collection amounts excluding reimbursements/personal shares. The preview saves no cancellation or schedule changes. Check contractual notice rules, fees and final invoices with providers.

- **Upcoming** prioritises the next 30 days, with older unconfirmed collections after them. A passed date means “Needs confirmation”; it does not prove payment or failure. Snooze attention without changing the collection date.
- **Calendar** is a monthly agenda, useful on mobile as well as desktop. Filters cover name/tags, category, payment source, type and state.
- **All commitments** shows next collections, a 12-month cost, monthly equivalent and price changes. Select several bills to review a category/source/priority/pause change or archive/restore them together.
- **Review** explains recurring patterns and receipt matches. Review/edit a candidate, dismiss it, or revisit dismissed patterns. Confirm exact unambiguous receipts together; split, variable and ambiguous amounts use individual review.

Trials, renewal dates and cancel-by deadlines appear when within the chosen lead time. Cancellation can be requested or provider-confirmed; these fields never send a cancellation request. Pauses remove applicable expected dates without inventing catch-up bills.

Use **Cancellation & deadline reminders** when adding a bill, or **Reminders** beside an existing commitment. Cancellation, trial-end and renewal reminders have independent on/off switches. Enter a custom cancellation date, or leave it blank to use the explicit cancel-by deadline, estimated renewal-minus-notice date, or trial end, in that order. Cancellation reminders have their own 0–730-day lead time; blank inherits the bill's usual lead time. Changes through **Reminders** apply immediately, including to scheduled future revisions, and preserve terms, end dates, amounts and receipts.

**Deadlines to review** keeps overdue reminders until you dismiss them. Snooze seven days or choose a date using **Snooze through**; the reminder returns the following day. **Show snoozed and dismissed reminders** lets you restore a particular reminder. Disabling a reminder keeps its snooze/dismiss state, so restore a dismissed reminder if you want it again. Changing the deadline creates a new reminder key. A provider-confirmed cancellation suppresses cancellation prompts. The optional management link opens your provider's page; you still cancel with them directly.

**Calendar export** includes expected collections and enabled, unsnoozed/undismissed cancellation/trial/renewal, review, follow-up and price-change deadlines in the next 12 months, with separate stable events and lead-time alarms. Applicable price stages in scheduled future revisions can remind before those revisions take effect; stages superseded by a new revision or after the end/cancellation date are excluded. Your calendar app controls alert delivery. Downloads remain snapshots; re-export after changes and manage previously imported events in your calendar.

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

Reminder switches/custom dates/lead times, inclusive end dates, explicit instalment amounts, price stages, collection days, management state and template flags are retained in revision JSON and `bill_revisions.csv`. Older configurations default to enabled deadline switches, inherited lead time, no stages/collection-day override, inactive reviews, unknown exit fees and ordinary commitments. No additional migration or backup version is needed. Restore rejects template occurrences and mixed template/commitment revisions.

The five tables use user-scoped queries, forced RLS and composite ownership foreign keys. Migrations 0023–0025 create them and protect correction/deletion integrity. The usual migration/build/release workflow is required before this feature is available on the production Worker.

## Reconciliation-only payments, bulk confirmation, metadata patch & cleanup

- **Reconciliation-only payments (`POST /api/bills/occurrences/:id/pay`)**:
  - Accepts optional `reconcileOnly` (alias `skipLedgerEntry`). When set with `evidenceId: null` — or when omitted and `paidOn` is on or before the source's latest balance snapshot / statement checkpoint (`reason: 'covered_by_snapshot'`) — no `transactions` or `credit_entries` row is created; the allocation is recorded with `reconciled_only = true` so historical confirmations never double-count against newer snapshots.
  - Responses include `{ saved: true, occurrence, ledgerEntryCreated, reason?, balanceBeforePence, balanceAfterPence }`.
- **Bulk occurrence confirmation (`POST /api/bills/occurrences/pay/bulk`)**:
  - Accepts a raw array `[...]` or `{ dryRun?, atomic?, reconcileOnly?, items }` (max 200 items), with `action: 'pay' | 'skip' | 'unskip' | 'waive'`.
  - Returns per-item `{ occurrenceId, ok, status, error?, ledgerEntryCreated? }` plus `summary: { ok, failed }`.
- **In-place metadata patch (`PATCH /api/bills/:id/metadata`)**:
  - Updates non-schedule fields (`name`, `aliases`, `notes`, `source`, `method`, `categoryId`, `tags`, `essential`) in place across `all_revisions` (default) or `current_and_future` with optimistic concurrency (`version`). Schedule and amount fields are rejected with `400` pointing to `PATCH /api/bills/:id`.
- **Revisions & duplicate cleanup**:
  - `GET /api/bills/:id/revisions` lists revisions with config summaries and materialised occurrence counts.
  - `DELETE /api/bills/:id/revisions/:revisionId` deletes an unallocated revision (refusing the only revision or revisions with allocations with `409`).
  - `GET /api/bills/occurrences/duplicates?from&to&windowDays` lists same-bill occurrences from different revisions within `windowDays`.
  - `POST /api/bills/occurrences/duplicates/resolve` moves allocations to `keepId` and marks `removeIds` as `disposition: 'superseded'` so they are excluded from `/api/bills/occurrences` and `/api/cashflow/upcoming`.

Usage-based bills (`billingModel: 'usage_variable'`, optional `monthlyBudgetPence` / `allowMultipleCharges`) may take several charges inside `windowDays`. Once the cycle closes, an occurrence with charges settles as `paid` at its actual total (`usageActualPence` vs `usageBudgetPence`); one with no charge becomes `no_charge` instead of staying in `needs_confirmation`.
