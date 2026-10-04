# Bills and subscriptions — feature plan

Status: implemented locally, 4 October 2026, across the three delivery slices below. See [the operating guide](../bills-and-subscriptions.md) for current behaviour. Database migrations 0023–0025 require the normal release workflow; this work does not apply a production migration or deployment. Background reminders remain disabled.

Implementation choices: the calendar uses a responsive monthly agenda; matching rules live in revision configuration rather than a separate table. Payday planning shows expected commitments, without a remaining-cash figure. Reserve suggestions use explicitly earmarked amounts rather than inferring reserve balances. Discovery is bounded and visibly reports an incomplete ledger above 10,000 receipts per ledger; automatic reconciliation stops in that case. Attachments/OCR, live FX, bank feeds, email/push delivery and provider actions remain separate projects as scoped below. Week-grid display, provider templates and hypothetical cancellation-savings figures are optional follow-ups; no unverified notice fees or savings are invented.

## Recommendation

Add a dedicated **Bills & subscriptions** page at `/bills`, connected to Spending, Accounts, Credit cards and Income. Bills answer “What must I pay, when, and what needs attention?” Spending continues to answer “What actually went out?” Both use the same payment evidence, rather than two spending ledgers.

The page should work immediately with manual entry, become easier after CSV imports, and remain useful without bank connections or background jobs. The core is accurate recurring obligations and payment reconciliation; convenience comes from progressive forms, useful defaults, visible exceptions and quick correction.

## Baseline before implementation

- Spending has Overview, Transactions, Import and Budgets, monthly category/merchant summaries, search, merchant categorisation rules and Emma/Monzo CSV imports. `packages/shared/src/spending.ts` and `apps/api/src/spending/routes.ts` own those contracts and routes.
- Spending transactions belong to savings/current accounts; their sign is negative for money out. Imports never alter savings balances or create contributions. The `manual` source exists, but the current Spending routes have no manual transaction creation endpoint.
- Transactions are currently returned with a 5,000-row cap. Recurrence discovery and complete totals must not mistake this capped result for all history.
- Credit cards have a separate posted/pending/planned ledger, authoritative statements, actual minimum payments and atomic linked cash repayments. They are not savings account types.
- Income supports multiple payrolls, editable monthly receipts and annual take-home estimates. A payroll suggestion is not confirmed future income.
- Production cron triggers are disabled. In-app due checks can run on opening/refresh; scheduled emails cannot be promised under the current architecture.

## Product scope

Track rent, mortgage payments, council tax, utilities, broadband, mobile, insurance, streaming, software, memberships, childcare, regular charitable payments, annual renewals and irregular invoices. Support regular commitments and one-off bills in one place.

Use `bill`, `subscription` and `one-off` as useful types, without requiring a particular provider catalogue. Reuse spending categories; add optional household/work/other tags and essential/optional labels. A label must not automatically change tax treatment or make a payment deductible.

Credit-card repayments, loan payments and tax deadlines should be visible alongside other commitments through integrations with their existing records. They must retain their financial meaning: paying a card is not a second purchase, a loan repayment is not entirely an expense, and a tax estimate is not a confirmed invoice.

### The first minute

**Add bill** initially asks for just a name, amount, frequency and next due date. Payment account and category are useful optional fields. “Amount varies” permits an unknown amount without entering a fake zero. Show the next three dates and what the selected schedule means before saving.

Offer three entry paths:

1. Add a bill directly.
2. Turn an existing transaction into a recurring bill, prefilling its merchant, amount, account, category and date.
3. Review possible recurring payments found in imported history, accept/edit/dismiss in a batch.

Optional details expand as needed: payment method, contractual renewal, trial, cancellation notice, price changes, shared cost, notes and reminder preferences. Keep provider-specific templates editable; never invent actual charges or contractual terms.

## Page structure

| View | Purpose and important content |
| --- | --- |
| Upcoming | Default view: due today, next 7/30 days, earlier payments needing confirmation, failed payments and cancellation deadlines. Search and filter by account, category, type, essential/optional and status. |
| Calendar | Month/week agenda with exact collection dates, amount certainty and payment states. Use the same occurrences as Upcoming. On mobile, prefer an agenda to a cramped month grid. |
| All commitments | Compact list/table of active bills, trial/paused/ending states, next amount/date, payment source and renewal. Archive remains searchable. |
| Review | Recurring candidates, unmatched receipts, ambiguous matches, price differences, suspected duplicates and missing variable amounts. One inbox with an explanation for every suggestion. |

Keep paid/history details in a bill drawer or dialog, rather than crowding the main page with another tab. Remember view, filters and sort order; deep-link to a bill or occurrence from Spending and the dashboard.

Top summaries should distinguish **expected this month**, **confirmed paid**, **remaining expected**, and **unknown amounts**. Add upcoming annual renewals and next-payday commitments as secondary information. Never display “£0 remaining” as a complete answer when some amounts are unknown.

## Scheduling and amounts

- Frequencies: one-off; every N days/weeks/months/years; weekly, fortnightly, four-weekly, monthly, quarterly and yearly presets. Four-weekly is not monthly.
- Preserve the original anchor: a bill on the 31st clamps to February's last day and returns to the 31st in March. Support explicit “last day of month” separately. Define a leap-day annual policy visibly.
- Support exact dates and an expected collection window. Keep nominal due date separate from an estimated bank collection date. Default to the stated date; optional weekend shifting is clearly approximate unless an explicit, sourced UK holiday calendar is added and tested.
- Seasonal bills and instalments use a finite selected-month/date schedule: for example, the user's actual council-tax instalments. Do not assume 10 or 12 payments. Support a final different instalment and fixed end date.
- Fixed amount, known scheduled price changes, and variable amount are separate modes. A variable bill can have an entered invoice amount or a labelled expected amount/range from selected history. Unknown is null; a genuine free trial is known zero.
- Show individual payments, full upcoming 12-month cost and a labelled monthly equivalent derived from that same horizon, rounded once in pence. Calendar forecasts use actual generated occurrences, not “monthly amount × 12” for every frequency.
- Price changes create effective-dated revisions. Compare old/new cost over the same horizon and explain incomplete variable costs. Recorded past payments never change when the advertised price changes.
- Users can change one occurrence or all future occurrences. Preview affected dates/amounts first. Historical schedule revisions, confirmed payments and original versus corrected dates remain available.

## Accurate payment tracking

Treat the recurring bill, its scheduled occurrence, and the actual payment as distinct things.

Occurrence states include upcoming, due, awaiting confirmation, partially paid, paid, skipped, waived and failed. A due date passing does not prove a failed payment. Show **Needs confirmation** when evidence is missing; reserve confirmed overdue/unpaid wording for an explicit unpaid status or a known invoice with an outstanding balance. A reminder snooze changes attention timing, not the due date or paid status.

**Mark paid** opens a small confirmation with actual amount, paid date and source. It can link an existing payment or create one manual payment. For ordinary account spending, a new manual receipt creates a canonical Spending transaction and an allocation in one transaction. It changes Spending totals but does not silently alter a savings-account snapshot or create a contribution. State this consequence clearly; optional balance reconciliation belongs to the existing activity workflow.

For a card purchase, reuse the card's posted-entry workflow and ownership/atomicity rules; do not create an extra cash expense. Card repayments reuse the card-repayment workflow and are excluded from purchase spending. Manual bill entry itself never moves money at a bank.

Payment reconciliation must support:

- One charge paying multiple bills, and multiple charges paying one bill, with explicit amount allocations.
- Partial payments, overpayments, credits and refunds. Keep net spend separate from settlement: a refund changes Spending, but only an explicit correction reopens a settled obligation or carries credit to the next occurrence.
- Expected amount versus actual paid amount, without treating a variation as an automatic unpaid remainder. Let the user confirm the final invoice amount, accept the payment as full settlement, or keep a known remainder.
- The account/card actually used overriding the usual payment source for that occurrence only.
- A manually recorded receipt later appearing in an import. Offer **This is the same payment** to merge evidence atomically, retaining one canonical expense and its allocations; never add a second charge just to mark the bill matched.
- Existing duplicate imports across different CSV sources. Similarity is a review suggestion, not proof that identical payments are duplicates.
- Corrections/deletions/unlinks recomputing settlement and all affected totals. Explain the impact on bill evidence before deleting a linked source. Do not leave a bill falsely paid after its evidence is removed.

A payment amount can only be allocated once within its available magnitude, even with concurrent edits. Require posted eligible evidence: pending card entries may appear as “collection pending” but cannot settle the bill. Transfers, repayments and income cannot accidentally satisfy a spending bill merely because their merchant text matches.

## Smart matching and discovery

Use deterministic suggestions rather than requiring an external AI service. Combine normalized merchant aliases, payer account/card, frequency, date window and amount/range. Keep category rules separate: “always categorise this merchant” does not mean “every payment belongs to this bill.”

Show the reason for a candidate, the observed dates/amounts, and confidence. Two observations can suggest a candidate with lower confidence; stronger history improves confidence. Variable amounts and merchant renames remain possible. Handle multiple subscriptions to the same merchant and multiple payments on the same day without choosing arbitrarily.

Review is the default. Batch confirmation is available, and a user can later opt into automatic linking for a narrowly specified rule when there is exactly one eligible occurrence and payment. Auto-linking existing evidence may never create payments, post a plan, silently change an amount, or steal a previous allocation. Ambiguity always returns to Review.

Discovery and matching run when imports complete or the workspace is refreshed. Query the requested history completely through bounded pagination/server-side aggregation, rather than scanning only the existing capped browser list. Dismissals are remembered but can be revisited; old catch-up candidates do not bury upcoming deadlines.

## Subscription lifecycle and useful extras

- Trials: free-until date, known first paid collection, price thereafter, whether renewal is enabled/unknown, and a user-entered cancel-by date. Never imply a trial was cancelled merely because a reminder was dismissed.
- Contract renewal and collection are separate events. Show commitment end, notice period, explicit cancellation deadline and renewal decision. Prefer an entered contractual deadline over an inferred one; label any calendar-day calculation as an estimate.
- Pause with from/until dates and a resume preview. Record missed versus waived obligations explicitly; resuming a subscription must not invent back-payments. Keep service pause separate from temporarily hiding reminders.
- Cancellation has requested and provider-confirmed stages, effective date and any final known bill. Archive preserves payments/history. “Cancel subscription” means record/manage cancellation, not send a request to the provider.
- Price history and a compact increase badge; show estimated future savings from cancelling only optional future charges, excluding existing commitments, notice-period payments and unknown fees. Keep realized savings separate from hypothetical savings.
- Shared bills: record full cash outflow plus the user's share and actual reimbursements. Spending still records the full debit; personal share is a separate view. Do not net an expected reimbursement into the bank balance or count both a reimbursement and reduced bill cost as savings.
- Annual renewals: a visible monthly reserve suggestion and optional existing goal/account link. This is earmarking context, not a transfer. Exclude any amount already explicitly reserved when showing the remaining reserve need; missing reserve balances remain unknown.
- Optional note, safe provider-management link and last-reviewed date. Do not collect provider passwords, full card numbers or Direct Debit credentials. File attachments/OCR are a later enhancement requiring separate storage/privacy design, not a prerequisite.
- Duplicate a bill, bulk-edit categories/payment sources, quick mark-paid, reversible unlink/skip, and keyboard-friendly batch review. Undo only where safe and conflict-free; otherwise preview a corrective action.
- Preserve drafts on failure, prevent repeated saves, remember useful defaults and show exactly what changed. Every suggestion is editable; no opaque “smart” status.

## Spending, budgets, accounts and income integration

Spending gains a small **Bills this month** summary and a **Recurring** filter/badge on transactions. Transaction actions include create bill, link to occurrence, view bill and unlink. Existing import/category actions remain available. A bill's posted evidence counts once in spending; expected occurrences only appear as projections.

Budgets show confirmed spending alongside remaining expected bills by category. These commitments sit inside the category budget, rather than being added on top of it. Distinguish actual budget remaining from estimated room after upcoming commitments. Offer copy-last-month/template budgets with a preview, explicit selected-month save and no overwriting existing months. Bulk categorisation and server-side filtering/pagination are worthwhile companion improvements.

Build a shared spending-evidence adapter for cash transactions and eligible posted card purchases/refunds/fees, with a visible source filter. Prevent duplicate representations of the same charge; card repayments remain transfers. Keep existing cash-only analytics clearly labelled until this adapter is delivered.

Accounts show upcoming collections and missing payment-source assignments. Credit-card spending and the eventual cash repayment appear on different timelines. A subscription charged to a card must not reduce current-account cash on its purchase date.

“Before next payday” uses a selected payroll source/date or a manually entered date. Future salary is labelled expected; irregular contracts are excluded unless explicitly entered as forecast income. Support multiple payroll sources without assuming the next date is the user's only income.

Cash planning is an **estimated committed outgoings** view, not an unconditional “safe to spend” figure. Only offer a remaining-cash estimate with clear balance dates, stale/unknown data warnings, included accounts, pending items and assumptions about untracked spending. Reuse authoritative activity balance helpers; subtract only unpaid obligations after the balance checkpoint. Do not subtract historical payments already included in the balance, or subtract both card purchases and their repayment from cash.

Surface existing card statement obligations and tax payments read-only using their existing calculations and stable references. Avoid independent editable copies that disagree with Credit cards or Income; repayment/tax recording opens the original flow. Loan principal/interest and freelance deductibility require explicit existing-domain integration, not category guesses.

## Reminders without cron

Calculate attention items from London today on authenticated opening, refresh and return after a day change. The first release shows due payments, upcoming renewals, trial deadlines, unconfirmed collections and price changes in-app. No GET request posts payments and no timer/cron is needed for recurrence correctness.

Allow per-bill lead time, dismissal and snooze, with stable occurrence/milestone keys. Export an optional `.ics` calendar using London date-only events, stable event IDs and user-chosen alarms. Explain that downloaded calendar files are snapshots and later bill edits require re-import/update; they are not a live calendar sync.

Do not promise email while the app is closed or background push delivery. Integrating with the retained notification machinery can be a separately authorized enhancement, but production schedules remain disabled. Persist neither successful-delivery logs nor operational leases in JSON backups.

## Proposed technical shape

Names below are suggestions to refine during implementation, not new public contracts yet.

| Storage | Purpose |
| --- | --- |
| `bills` | User-owned identity, type, category, default payment source, lifecycle, notes, tags and archive state. Payment source is a validated cash-account/card union; absence is allowed. |
| `bill_revisions` | Effective-dated schedule/price/contract settings, original anchor, amount certainty and explicit renewal/trial metadata. Retain previous versions. |
| `bill_occurrences` | Materialized snapshots only where history, an override or settlement needs persistence. Stable logical key from bill/revision/ordinal; original due date remains distinct from an override. Untouched future occurrences are computed over a bounded range. |
| `bill_payment_allocations` | Exact pence assigned to a canonical cash transaction or credit entry, with source kind, settlement metadata and optional refund/credit attribution. Exactly one evidence reference per allocation. |
| `bill_match_rules` | User-confirmed aliases/windows/source constraints and optional auto-link preference. |
| `bill_attention_state` | Milestone-specific snooze/dismissal and candidate-review decisions. Not payment or email-delivery state. |

Prefer normalized versions and links over a duplicate financial ledger. User scoping, composite ownership foreign keys, forced RLS, grants, amount/date checks, unique logical occurrence keys and atomic writes are mandatory. Handle user-owned account/card/category deletion and archive explicitly. Settlement states derive from evidence plus explicit waived/full-settlement adjustments, not unchecked boolean fields.

Shared `bills.ts` contracts and calendar/settlement/matching helpers feed API and UI. Reuse `calendar.ts`, integer-pence parsing, existing credit/payment helpers and the common query/error patterns. Proposed API groups: bill CRUD/archive/revisions; bounded occurrence/summary reads; preview future edits; transactional settlement/link/unlink/bulk review; candidate discovery. Add explicit manual cash-transaction creation and duplicate-evidence reconciliation where missing. Use idempotency keys and row locks for settlements/merges; optimistic version checks protect edits from two open tabs.

Reads compute bounded upcoming occurrences without database mutations. Mutations materialize the required occurrence snapshot and associated evidence atomically. Editing a schedule resolves any conflicting materialized future occurrences explicitly; never orphan a linked payment or generate an old and new obligation for the same logical charge.

Every mutation invalidates affected bills, spending, budgets, card summaries and account/context queries. Minimal audit events contain IDs/counts/amounts only. Extend shared audit actions and the hand-written database check if existing actions are insufficient.

CSV exports include definitions, revisions, exceptions and allocations. Introduce JSON backup version 5 deliberately, preserving versions 1–4; bills form an all-or-nothing optional group. Older backups without bills preserve them only when retained evidence/account/category references remain valid; reject destructive mixed restores that would sever those links and explain how to supply a complete backup. Validate all ownership, references, schedules and unique keys before an atomic restore. Notification delivery state remains excluded.

GBP is the calculation currency. Foreign-currency bills can initially retain original currency/amount as descriptive context, with user-entered actual GBP charges for settlement and an explicitly estimated GBP forecast. Do not invent an exchange rate or treat unsupported currencies as GBP. Live FX and new bank feeds are separate projects.

## Design and interaction

Use the existing Finance shell, Manrope, green accents, shared tokens and accessible compact lists. Reuse shadcn dialog/command foundations; Animate UI buttons/tabs/popovers; Motion disclosure, layout, gestures and presence; Magic UI read-only summaries; React Bits restrained header/empty-state accents. Inspect official registries before adding any missing component. No dense-table decorative effects or animation of editable money.

Follow the established fast hover, press and release durations, including smooth return states. Preserve focus, touch targets, cancellation feedback and reduced motion. Prefer progressive disclosure over a huge initial form. Explicit paid/estimated/unknown badges survive without colour. Useful empty/error/loading/success states and mobile agenda actions are part of delivery, not optional polish.

## Delivery sequence

| Slice | Complete, usable result |
| --- | --- |
| 1. Accurate core | Dedicated page; simple add/edit/archive; fixed/variable/one-off schedules; finite instalments; generated agenda; one-occurrence overrides; revisions; manual cash payment/linking; settlement/history; in-app attention; ownership, export/restore and tests. Includes partial/unknown amounts and duplicate-safe manual-to-import reconciliation. |
| 2. Less administration | Create from transaction; recurring discovery; explained matching/review and bulk confirmation; price history, trials, renewal/cancellation/pause flows; Spending integration; recurring filters; budget commitments and copy-month preview. |
| 3. Whole-finance view | Card evidence and source-aware Spending; derived card/tax commitments; shared bills/reimbursements; annual reserve goals; account/payday forecasts with missing-data warnings; calendar export and advanced convenience actions. |

Do not call slice 1 the whole feature: it is the working foundation. Design the history/evidence schema for the full scope now so later slices do not require abandoning payment history. Complete each slice across contracts, persistence, routes, UI, tests, exports and documentation before starting its verification batch.

## Acceptance scenarios and verification

1. Add a monthly subscription in four main fields; exact dates/amounts appear immediately, and no payment or account debit is created.
2. A four-weekly charge, a 31st-of-month bill and a leap-day renewal forecast correctly across year boundaries; original anchors do not drift.
3. A finite selected-month bill has exactly the entered instalments, including a different final amount; excluded months never become missed payments.
4. A variable bill without an invoice shows an unknown/range and incomplete totals; entering one actual month does not rewrite others.
5. Import one payment, link it once, and see one expense. Manual receipt then imported evidence can be merged without double counting; ambiguous identical charges remain for review.
6. Split a charge across two bills, pay a bill in parts, and process a refund without over-allocating, inventing a remainder or losing history.
7. Record a price change, pause, cancellation request and final charge; saved historical payments remain intact and only applicable future occurrences change.
8. A card subscription affects posted card spending; its eventual repayment does not count as another expense or duplicate cash reduction. Pending charges do not settle bills.
9. A shared bill shows full cash debit, personal share and actual reimbursement separately. Annual reserve context does not create a bank transfer.
10. On returning after several London days, the agenda is current without cron. A missing imported receipt is “needs confirmation,” and no expected payment becomes paid on its own.
11. Cash/payday estimates disclose stale balances, unknown costs and expected income; figures never claim completeness from the 5,000-row cap or an incomplete ledger.
12. Cross-user reads, joins, allocations and restores fail; retry/concurrent settlement is idempotent; a failed merge/restore rolls back fully.
13. Full backup round trip preserves revisions, overrides, evidence and review preferences; incompatible partial/old restores protect retained links.
14. Principal add/review/pay/edit/refund/pause/cancel flows work on mobile and desktop, keyboard and touch, both themes and reduced motion; hover/press/release return smoothly.

Use focused Vitest calculation/ownership/atomicity suites and Playwright user flows. Verify typecheck, security lint, agent sync/check, relevant build and the direct Worker dry-run after implementation. Update canonical AGENTS rules, README and feature/export/reminder documents alongside implemented behaviour. No production migration, deployment, cron, external provider action or bank connection is implied by this plan.
