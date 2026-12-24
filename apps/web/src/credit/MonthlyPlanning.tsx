import { useState, type ReactNode } from 'react';
import {
  addCalendarDays,
  addCalendarMonths,
  buildCreditInstallments,
  creditCardFigures,
  creditInstallmentPlanSchema,
  creditMonthSchema,
  creditMonthlyPlanning,
  creditRepaymentPlanningSchema,
  formatPence,
  type CreditCard,
  type CreditEntry,
  type CreditInstallmentPlan,
  type CreditOverview,
  type CreditRepaymentPlanning,
} from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { PayDisclosure } from '../income/PayDisclosure';
import { DateField } from '../components/date-field/DateField';
import { UnitField } from '../components/ui/UnitField';
import { BillInstalmentAdjuster } from '../bills/BillAmountTools';
import { amount, pounds } from '../bills/bill-form-values';
import { Dialog } from '../components/ui/dialog';
import { saveCreditPlanning } from './api';
import './monthly-planning.css';

type Callbacks = { onClose: () => void; onSaved: () => Promise<void> };
const currentPlan = (card: CreditCard) =>
  creditRepaymentPlanningSchema.parse(card.repaymentPlanning ?? {});

function PlanningDialog({
  title,
  children,
  onClose,
  onSave,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState('');
  return (
    <Dialog
      open
      title={title}
      description="Record your own plan. Payments and provider arrangements are confirmed separately."
      onClose={() => {
        if (!pending) onClose();
      }}
      drawer
    >
      <form
        className="activity-form credit-planning-form"
        onChange={() => setError('')}
        onSubmit={(event) => {
          event.preventDefault();
          setPending(true);
          setError('');
          void onSave()
            .then(onClose)
            .catch((error: unknown) =>
              setError(
                error instanceof Error ? error.message : 'Could not save. Your draft is retained.',
              ),
            )
            .finally(() => setPending(false));
        }}
      >
        <fieldset disabled={pending}>{children}</fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <AnimatedButton variant="ghost" disabled={pending} onClick={onClose}>
            Cancel
          </AnimatedButton>
          <AnimatedButton type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save payment plan'}
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}

export function CreditMonthlyView({
  data,
  onSettings,
  onInstallments,
  onRepay,
  onSaved,
}: {
  data: CreditOverview;
  onSettings: (card: CreditCard, month: string) => void;
  onInstallments: (card: CreditCard, plan: CreditInstallmentPlan | null) => void;
  onRepay: (cardId: string, amountPence: number) => void;
  onSaved: () => Promise<void>;
}) {
  const [month, setMonth] = useState(data.asOf.slice(0, 7));
  const validMonth = creditMonthSchema.safeParse(month);
  const summary = validMonth.success ? creditMonthlyPlanning(data, validMonth.data) : null;
  const [remove, setRemove] = useState<{ card: CreditCard; plan: CreditInstallmentPlan } | null>(
      null,
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const removePlan = async () => {
    if (!remove) return;
    setBusy(true);
    setError('');
    try {
      const planning = currentPlan(remove.card);
      await saveCreditPlanning(remove.card.id, remove.card.repaymentVersion, {
        ...planning,
        installments: planning.installments.filter((plan) => plan.id !== remove.plan.id),
      });
      await onSaved();
      setRemove(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not remove this plan.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="credit-monthly" data-testid="credit-monthly">
      <header className="panel-head">
        <div>
          <h2>Monthly card totals</h2>
          <p className="hint">
            Spending is counted when purchased. Installments describe repayments, so purchases are
            never counted twice.
          </p>
        </div>
        <label>
          Card month
          <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
        </label>
      </header>
      {!summary ? (
        <p role="alert">Choose a valid month.</p>
      ) : (
        <>
          <div className="credit-monthly-summary">
            <StarBorder>
              <div className="credit-monthly-metric">
                <span>Posted spending less refunds</span>
                <strong>
                  <MoneyTicker pence={summary.spendingPence} />
                </strong>
              </div>
            </StarBorder>
            <div className="credit-monthly-metric">
              <span>Actual repayments</span>
              <strong>
                <MoneyTicker pence={summary.paymentsPence} />
              </strong>
            </div>
            <div className="credit-monthly-metric">
              <span>Known repayment targets</span>
              <strong>
                <MoneyTicker pence={summary.targetPence} />
              </strong>
            </div>
            <div className="credit-monthly-metric">
              <span>Left against those targets</span>
              <strong>
                <MoneyTicker pence={summary.remainingPence} />
              </strong>
            </div>
          </div>
          {summary.unknownTargets > 0 && (
            <p className="hint">
              {summary.unknownTargets} card(s) have no target or statement minimum for this month.
            </p>
          )}
          <p className="hint">
            Actual totals exclude future, pending and planned movements. Targets never change debt
            or mark payments made. Add statements for actual minimums; future minimums and new
            spending are not guessed.
          </p>
          {summary.rows.map((row) => (
            <section
              className="credit-monthly-card"
              key={row.card.id}
              data-testid={`card-month-${row.card.id}`}
            >
              <header className="panel-head">
                <div>
                  <h3>
                    {row.card.name}
                    {row.card.archivedAt ? ' · archived' : ''}
                  </h3>
                  <p className="hint">{row.card.issuer}</p>
                </div>
                <div className="activity-actions">
                  <AnimatedButton
                    variant="outline"
                    disabled={!!row.card.archivedAt}
                    onClick={() => onSettings(row.card, month)}
                  >
                    Edit monthly plan
                  </AnimatedButton>
                  <AnimatedButton
                    variant="outline"
                    disabled={!!row.card.archivedAt}
                    onClick={() => onInstallments(row.card, null)}
                  >
                    Split a purchase
                  </AnimatedButton>
                </div>
              </header>
              <dl className="credit-monthly-figures">
                <div>
                  <dt>Spending</dt>
                  <dd>{formatPence(row.spendingPence)}</dd>
                </div>
                <div>
                  <dt>Repayments received</dt>
                  <dd>{formatPence(row.paymentsPence)}</dd>
                </div>
                <div>
                  <dt>Repayment target</dt>
                  <dd>{row.targetPence == null ? 'Not set' : formatPence(row.targetPence)}</dd>
                </div>
                <div>
                  <dt>Remaining target</dt>
                  <dd>
                    {row.remainingPence == null ? 'Unknown' : formatPence(row.remainingPence)}
                  </dd>
                </div>
                <div>
                  <dt>Installments scheduled</dt>
                  <dd>{formatPence(row.installmentPence)}</dd>
                </div>
                <div>
                  <dt>Interest & fees recorded</dt>
                  <dd>{formatPence(row.interestPence + row.feesPence)}</dd>
                </div>
                <div>
                  <dt>Statement minimum remaining</dt>
                  <dd>
                    {row.minimumRemainingPence == null
                      ? 'Not yet known for this month'
                      : formatPence(row.minimumRemainingPence)}
                  </dd>
                </div>
              </dl>
              {row.spendingLimitPence != null && (
                <p>
                  Monthly spending limit: {formatPence(row.spendingLimitPence)} ·{' '}
                  {row.spendingRoomPence! < 0
                    ? `${formatPence(-row.spendingRoomPence!)} over`
                    : `${formatPence(row.spendingRoomPence!)} left`}{' '}
                  (posted spending only)
                </p>
              )}
              {row.pendingPence > 0 && (
                <p className="hint">
                  {formatPence(row.pendingPence)} pending charges, separate from posted spending.
                </p>
              )}
              {row.minimumGapPence != null && row.minimumGapPence > 0 && (
                <p role="alert" className="entry-warning">
                  The remaining target is {formatPence(row.minimumGapPence)} below the unpaid
                  statement minimum. The issuer minimum still applies.
                </p>
              )}
              {row.installmentGapPence > 0 && (
                <p className="entry-warning">
                  This month's target is {formatPence(row.installmentGapPence)} below the
                  installment schedule. Change the provider arrangement separately.
                </p>
              )}
              {row.planning.payoffOn && (
                <p className="credit-payoff-date">
                  Planned final payment: {formatPence(row.planning.payoffAmountPence!)} on{' '}
                  {row.planning.payoffOn}. Earlier minimums still apply.
                </p>
              )}
              {(row.card.purchasePromoEndsOn || row.card.transferPromoEndsOn) && (
                <p className="hint">
                  Recorded promotions:{' '}
                  {row.card.purchasePromoEndsOn &&
                    `purchases through ${row.card.purchasePromoEndsOn}`}
                  {row.card.purchasePromoEndsOn && row.card.transferPromoEndsOn && ' · '}
                  {row.card.transferPromoEndsOn &&
                    `transfers through ${row.card.transferPromoEndsOn}`}
                  . Actual interest comes from statements.
                </p>
              )}
              {row.unknownMinimum && (
                <p className="hint">
                  Statement minimum not known for this month. This plan may need additional
                  repayments.
                </p>
              )}
              {row.remainingPence != null &&
                row.remainingPence > 0 &&
                month <= data.asOf.slice(0, 7) && (
                  <AnimatedButton
                    variant="outline"
                    disabled={!!row.card.archivedAt}
                    onClick={() => onRepay(row.card.id, row.remainingPence!)}
                  >
                    Record actual repayment
                  </AnimatedButton>
                )}
              <PayDisclosure label={`Installment plans for ${row.card.name}`}>
                {!row.planning.installments.length && (
                  <p className="hint">
                    Split a purchase into agreed monthly payments to see it here.
                  </p>
                )}
                {row.planning.installments.map((plan) => (
                  <article className="credit-installment" key={plan.id}>
                    <strong>{plan.name}</strong>
                    <p>
                      {plan.dates.length} installment(s) ·{' '}
                      {formatPence(plan.dates.reduce((sum, date) => sum + date.amountPence, 0))}{' '}
                      scheduled · final{' '}
                      {plan.dates
                        .map((date) => date.dueOn)
                        .sort()
                        .at(-1)}
                    </p>
                    <div className="activity-actions">
                      <AnimatedButton
                        variant="outline"
                        disabled={!!row.card.archivedAt}
                        onClick={() => onInstallments(row.card, plan)}
                      >
                        Edit installments
                      </AnimatedButton>
                      <AnimatedButton
                        variant="ghost"
                        disabled={!!row.card.archivedAt}
                        onClick={() => setRemove({ card: row.card, plan })}
                      >
                        Remove plan
                      </AnimatedButton>
                    </div>
                    <ul>
                      {plan.dates
                        .filter((date) => date.dueOn.slice(0, 7) === month)
                        .map((date) => (
                          <li key={date.dueOn}>
                            {date.dueOn} · {formatPence(date.amountPence)}
                          </li>
                        ))}
                    </ul>
                  </article>
                ))}
              </PayDisclosure>
            </section>
          ))}
        </>
      )}
      {remove && (
        <Dialog
          open
          title="Remove this installment plan?"
          description="Only the repayment plan is removed. Recorded purchases, repayments and card debt are retained."
          onClose={() => {
            if (!busy) setRemove(null);
          }}
        >
          <p>{remove.plan.name}</p>
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions">
            <AnimatedButton disabled={busy} variant="ghost" onClick={() => setRemove(null)}>
              Keep plan
            </AnimatedButton>
            <AnimatedButton disabled={busy} onClick={() => void removePlan()}>
              Remove installment plan
            </AnimatedButton>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function CreditPlanningForm({
  card,
  data,
  month,
  onClose,
  onSaved,
}: Callbacks & { card: CreditCard; data: CreditOverview; month: string }) {
  const base = currentPlan(card);
  const [regular, setRegular] = useState(pounds(base.regularMonthlyPence)),
    [limit, setLimit] = useState(pounds(base.spendingLimitPence));
  const [payoffOn, setPayoffOn] = useState(base.payoffOn ?? ''),
    [payoff, setPayoff] = useState(pounds(base.payoffAmountPence));
  const [override, setOverride] = useState(
    pounds(base.months.find((row) => row.month === month)?.targetPence),
  );
  const balance = creditCardFigures(card, data.entries, data.statements, data.asOf, data.balanceSnapshots ?? [])
    .balancePence;
  const zeroPromo = [
    card.purchasePromoAprBps === 0 ? card.purchasePromoEndsOn : null,
    card.transferPromoAprBps === 0 ? card.transferPromoEndsOn : null,
  ]
    .filter((date): date is string => !!date)
    .sort()[0];
  const parse = (): CreditRepaymentPlanning =>
    creditRepaymentPlanningSchema.parse({
      ...base,
      regularMonthlyPence: amount(regular),
      spendingLimitPence: amount(limit),
      payoffOn: payoffOn || null,
      payoffAmountPence: amount(payoff),
      months: [
        ...base.months.filter((row) => row.month !== month),
        ...(override.trim() ? [{ month, targetPence: amount(override) }] : []),
      ],
    });
  let preview: ReturnType<typeof creditMonthlyPlanning>['rows'][number] | null = null;
  try {
    preview = creditMonthlyPlanning(
      { ...data, cards: [{ ...card, repaymentPlanning: parse() }] },
      month,
    ).rows[0]!;
  } catch {
    /* Incomplete drafts stay editable. */
  }
  return (
    <PlanningDialog
      title={`Monthly plan · ${card.name}`}
      onClose={onClose}
      onSave={async () => {
        await saveCreditPlanning(card.id, card.repaymentVersion, parse());
        await onSaved();
      }}
    >
      <label>
        Regular monthly repayment
        <UnitField
          unit="£"
          value={regular}
          onChange={setRegular}
          placeholder="Use statement minimum when known"
        />
        <span className="hint">
          Added to installment payments. Blank uses only known statement minimums when no
          installments are scheduled. Enter 0 to plan no extra regular payment.
        </span>
      </label>
      <label>
        Monthly spending limit (optional)
        <UnitField unit="£" value={limit} onChange={setLimit} placeholder="No spending limit" />
      </label>
      <PayDisclosure label="Pay the remaining balance later" defaultOpen={!!base.payoffOn}>
        <p className="hint">
          For a 0% period, choose when to clear the remaining balance. This never removes earlier
          statement minimums.
        </p>
        {zeroPromo && (
          <AnimatedButton
            variant="outline"
            onClick={() => {
              setPayoffOn(addCalendarDays(zeroPromo, -1));
              if (!payoff && balance != null) setPayoff(pounds(Math.max(0, balance)));
              if (!regular) setRegular('0');
            }}
          >
            Use recorded 0% end date
          </AnimatedButton>
        )}
        <label>
          Final payment date
          <DateField
            value={payoffOn}
            min={card.openedOn}
            onChange={(event) => setPayoffOn(event.target.value)}
          />
        </label>
        <label>
          Planned final payment amount
          <UnitField
            unit="£"
            value={payoff}
            onChange={setPayoff}
            placeholder="Expected remaining balance"
          />
        </label>
        {balance != null && (
          <AnimatedButton variant="outline" onClick={() => setPayoff(pounds(Math.max(0, balance)))}>
            Use current balance ({formatPence(Math.max(0, balance))})
          </AnimatedButton>
        )}
        <AnimatedButton
          variant="ghost"
          onClick={() => {
            setPayoffOn('');
            setPayoff('');
          }}
        >
          Clear final payment
        </AnimatedButton>
        <p className="hint">
          Enter the amount you expect to remain after earlier repayments. This is your fixed target,
          not an interest or balance forecast. The final payment replaces the whole month's
          regular/installment target.
        </p>
        {zeroPromo && payoffOn > zeroPromo && (
          <p className="entry-warning">
            Your final payment is after the recorded 0% offer ends on {zeroPromo}. Check the
            provider terms.
          </p>
        )}
        {payoffOn &&
          base.installments.some((plan) => plan.dates.some((date) => date.dueOn > payoffOn)) && (
            <p className="entry-warning">
              Some installments extend beyond the final payment date. Review those plans too.
            </p>
          )}
        {!zeroPromo && (
          <p className="hint">
            Record any actual 0% offer and end date in Edit card. A later target does not make
            borrowing interest-free.
          </p>
        )}
      </PayDisclosure>
      <label>
        Override total repayment for {month}
        <UnitField
          unit="£"
          value={override}
          onChange={setOverride}
          placeholder="Use regular / installment / final target"
        />
        <span className="hint">
          Replaces this month's entire target. Blank restores the normal plan. Minimums and agreed
          installments remain visible.
        </span>
      </label>
      {preview && (
        <div className="credit-plan-preview" role="status">
          <strong>Preview for {month}</strong>
          <p>
            Target: {preview.targetPence == null ? 'Unknown' : formatPence(preview.targetPence)} ·
            actual repayments {formatPence(preview.paymentsPence)} · left{' '}
            {preview.remainingPence == null ? 'Unknown' : formatPence(preview.remainingPence)}
          </p>
          {preview.minimumGapPence != null && preview.minimumGapPence > 0 && (
            <p className="entry-warning">
              Below the unpaid statement minimum by {formatPence(preview.minimumGapPence)}.
            </p>
          )}
          {preview.installmentGapPence > 0 && (
            <p className="entry-warning">
              Below scheduled installments by {formatPence(preview.installmentGapPence)}.
            </p>
          )}
        </div>
      )}
    </PlanningDialog>
  );
}

export function CreditInstallmentForm({
  card,
  data,
  initial,
  purchase,
  onClose,
  onSaved,
}: Callbacks & {
  card: CreditCard;
  data: CreditOverview;
  initial: CreditInstallmentPlan | null;
  purchase?: CreditEntry | undefined;
}) {
  const [id] = useState(initial?.id ?? crypto.randomUUID()),
    [name, setName] = useState(initial?.name ?? purchase?.merchant ?? '');
  const [count, setCount] = useState('3'),
    [total, setTotal] = useState(pounds(purchase?.amountPence));
  const [first, setFirst] = useState(addCalendarMonths(data.asOf, 1));
  const [lines, setLines] = useState(
    initial?.dates.map((date) => `${date.dueOn},${pounds(date.amountPence)}`).join('\n') ?? '',
  );
  const [buildError, setBuildError] = useState('');
  const entries = () =>
    lines
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        const parts = line.split(',');
        if (parts.length !== 2) throw Error('Use date,amount on each line.');
        const pence = amount(parts[1]!);
        if (pence == null) throw Error('Enter each agreed installment amount.');
        return { dueOn: parts[0]!.trim(), amountPence: pence };
      });
  const writeDates = (dates: { dueOn: string; amountPence: number | null }[]) =>
    setLines(dates.map((date) => `${date.dueOn},${pounds(date.amountPence)}`).join('\n'));
  return (
    <PlanningDialog
      title={`${initial ? 'Edit installments' : 'Split a purchase'} · ${card.name}`}
      onClose={onClose}
      onSave={async () => {
        const plan = creditInstallmentPlanSchema.parse({ id, name, dates: entries() });
        const base = currentPlan(card);
        await saveCreditPlanning(card.id, card.repaymentVersion, {
          ...base,
          installments: [...base.installments.filter((row) => row.id !== id), plan],
        });
        await onSaved();
      }}
    >
      <label>
        Purchase / plan name
        <input
          value={name}
          required
          maxLength={160}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <p className="hint">
        This only plans repayments. It does not add a purchase or change card debt. Record a new
        purchase separately if it is missing.
      </p>
      <PayDisclosure label="Build monthly installments" defaultOpen={!initial}>
        <label>
          Total to repay, including agreed interest or fees
          <UnitField unit="£" value={total} onChange={setTotal} />
        </label>
        <label>
          Number of card installments
          <input
            type="number"
            min="1"
            max="120"
            value={count}
            onChange={(event) => setCount(event.target.value)}
          />
        </label>
        <label>
          First card installment
          <DateField
            value={first}
            min={card.openedOn}
            onChange={(event) => setFirst(event.target.value)}
          />
        </label>
        <AnimatedButton
          variant="outline"
          onClick={() => {
            try {
              const pence = amount(total);
              if (!pence) throw Error('Enter a positive total to repay.');
              writeDates(buildCreditInstallments(pence, Number(count), first));
              setBuildError('');
            } catch (error) {
              setBuildError(error instanceof Error ? error.message : 'Check the plan.');
            }
          }}
        >
          Build this card plan
        </AnimatedButton>
        <p className="hint">
          Splits the exact total, putting spare pennies in the earliest payments. Copies your agreed
          amount; no interest rate or bank allocation is guessed. Building replaces the draft list.
        </p>
        {buildError && <p role="alert">{buildError}</p>}
      </PayDisclosure>
      <label>
        Card installments — one date,amount per line
        <textarea
          value={lines}
          onChange={(event) => setLines(event.target.value)}
          placeholder={'2026-11-06,100.00\n2026-12-06,100.00'}
          required
        />
        <span className="hint">
          Use pounds, including any issuer-confirmed interest. Correct dates/amounts individually or
          adjust a selected group below.
        </span>
      </label>
      <BillInstalmentAdjuster entries={entries} onApply={writeDates} />
      <p className="hint">
        Receipts are compared to the card's monthly target, not assigned to individual purchase
        plans. Updating a plan never rewrites an actual repayment.
      </p>
    </PlanningDialog>
  );
}
