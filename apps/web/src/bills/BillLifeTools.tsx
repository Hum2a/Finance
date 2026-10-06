import { useState, type ReactNode } from 'react';
import {
  addCalendarDays,
  addCalendarMonths,
  billChangeDate,
  billConfigSchema,
  billDates,
  billFromTemplate,
  billManageInputSchema,
  billOccurrences,
  billPlanProgress,
  billQuickInputSchema,
  compareBillPlans,
  latestBillRevision,
  quickBillConfig,
  formatPence,
  type Bill,
  type BillConfig,
  type BillsWorkspace,
} from '@finance/shared';
import { Dialog } from '../components/ui/dialog';
import { DateField } from '../components/date-field/DateField';
import { UnitField } from '../components/ui/UnitField';
import { AnimatedButton } from '../components/animate-ui/button';
import {
  MoneyTicker,
  NumberTicker,
} from '../components/magic-ui/number-ticker';
import { PayDisclosure } from '../income/PayDisclosure';
import { billWrite } from './api';
import { amount, pounds } from './bill-form-values';

export function BillToolDialog({
  title,
  description,
  children,
  saveLabel = 'Save changes',
  onClose,
  onSave,
  closeAfterSave = true,
}: {
  title: string;
  description: string;
  children: ReactNode;
  saveLabel?: string;
  onClose: () => void;
  onSave: () => Promise<void>;
  closeAfterSave?: boolean;
}) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState('');
  return (
    <Dialog
      open
      title={title}
      description={description}
      onClose={onClose}
      className="bill-dialog"
    >
      <form
        className="income-form bills-form"
        onChange={() => setError('')}
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          setPending(true);
          void onSave()
            .then(() => {
              if (closeAfterSave) onClose();
            })
            .catch((e: unknown) =>
              setError(
                e instanceof Error
                  ? e.message
                  : 'Could not save. Your draft is retained.'
              )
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
        <div className="income-actions">
          <AnimatedButton type="submit" disabled={pending}>
            {pending ? 'Saving…' : saveLabel}
          </AnimatedButton>
          <AnimatedButton variant="ghost" disabled={pending} onClick={onClose}>
            Cancel
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}

export function BillManagement({
  bill,
  config,
  today,
  onClose,
  onSaved,
}: {
  bill: Bill;
  config: BillConfig;
  today: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [care, setCare] = useState(config.care),
    [cancellation, setCancellation] = useState(config.cancellation),
    [stopOn, setStopOn] = useState(config.cancellationOn ?? ''),
    [fee, setFee] = useState(pounds(config.care.exitFeePence));
  const change = (patch: Partial<typeof care>) =>
    setCare((v) => ({ ...v, ...patch }));
  const reviewed = () =>
    change({
      reviewedOn: today,
      reviewOn: care.reviewEveryMonths
        ? addCalendarMonths(today, care.reviewEveryMonths)
        : null,
    });
  const date = (
    label: string,
    field: 'requestedOn' | 'followUpOn' | 'confirmedOn' | 'reviewOn',
    max?: string
  ) => (
    <label>
      {label}
      <DateField
        value={care[field] ?? ''}
        {...(max ? { max } : {})}
        onChange={(e) => change({ [field]: e.target.value || null })}
      />
    </label>
  );
  return (
    <BillToolDialog
      title={`Manage ${bill.name}`}
      description="Track what you arranged with the provider, and choose when to review it again."
      onClose={onClose}
      onSave={async () => {
        if (cancellation === 'requested' && !care.requestedOn)
          throw Error('Enter when you requested cancellation.');
        if (cancellation === 'confirmed' && (!care.confirmedOn || !stopOn))
          throw Error(
            'Enter the confirmation date and the effective cancellation date.'
          );
        const body = billManageInputSchema.parse({
          version: bill.version,
          care: { ...care, exitFeePence: amount(fee) },
          cancellation,
          cancellationOn: stopOn || null,
        });
        await billWrite(`/${bill.id}/manage`, body, 'PUT');
        await onSaved();
      }}
    >
      <h3>Cancellation tracking</h3>
      {config.url && (
        <a href={config.url} target="_blank" rel="noreferrer">
          Manage with provider
        </a>
      )}
      <div className="income-actions">
        <AnimatedButton
          variant="outline"
          onClick={() => {
            setCancellation('requested');
            setStopOn('');
            change({
              requestedOn: today,
              followUpOn: addCalendarDays(today, 7),
              confirmedOn: null,
            });
          }}
        >
          I requested cancellation
        </AnimatedButton>
        <AnimatedButton
          variant="outline"
          onClick={() => {
            setCancellation('confirmed');
            change({ confirmedOn: today, followUpOn: null });
            if (!stopOn) setStopOn(today);
          }}
        >
          Provider confirmed
        </AnimatedButton>
      </div>
      <label>
        Cancellation status
        <select
          aria-label="Cancellation status"
          value={cancellation}
          onChange={(e) => {
            setCancellation(e.target.value as typeof cancellation);
            if (e.target.value === 'requested') change({ confirmedOn: null });
          }}
        >
          <option value="none">Not cancelling</option>
          <option value="requested">Requested — awaiting confirmation</option>
          <option value="confirmed">Confirmed by provider</option>
        </select>
      </label>
      {cancellation !== 'none' && (
        <>
          {date('Cancellation requested on', 'requestedOn', today)}
          {cancellation === 'requested' && date('Follow up on', 'followUpOn')}
          {cancellation === 'confirmed' &&
            date('Provider confirmed on', 'confirmedOn', today)}
          <label>
            Cancellation effective from
            <DateField
              value={stopOn}
              onChange={(e) => setStopOn(e.target.value)}
            />
          </label>
          <label>
            Provider reference
            <input
              maxLength={160}
              value={care.reference ?? ''}
              onChange={(e) => change({ reference: e.target.value || null })}
            />
          </label>
          <p className="hint">
            Confirmation stops future scheduled collections from the effective
            date. Recorded payments stay in history. New matching recorded
            charges appear in Review for you to check.
          </p>
        </>
      )}
      <h3>Regular reviews</h3>
      <label className="bills-check">
        <input
          type="checkbox"
          checked={care.priceReminder}
          onChange={(e) => change({ priceReminder: e.target.checked })}
        />
        Remind me before price changes
      </label>
      <label>
        Review this commitment
        <select
          aria-label="Review this commitment"
          value={care.reviewEveryMonths}
          onChange={(e) => {
            const months = Number(e.target.value);
            change({
              reviewEveryMonths: months,
              reviewOn: months ? addCalendarMonths(today, months) : null,
            });
          }}
        >
          <option value="0">Only when I choose</option>
          {[1, 3, 6, 12, 24].map((n) => (
            <option key={n} value={n}>
              Every {n} month{n === 1 ? '' : 's'}
            </option>
          ))}
          {![0, 1, 3, 6, 12, 24].includes(care.reviewEveryMonths) && (
            <option value={care.reviewEveryMonths}>
              Every {care.reviewEveryMonths} months
            </option>
          )}
        </select>
      </label>
      {care.reviewEveryMonths > 0 &&
        date('Next subscription review', 'reviewOn')}
      <AnimatedButton variant="outline" onClick={reviewed}>
        Keep it — reviewed today
      </AnimatedButton>
      {care.reviewedOn && (
        <p role="status" className="hint">
          Reviewed {care.reviewedOn}
          {care.reviewOn ? ` · next review ${care.reviewOn}` : ''}
        </p>
      )}
      <PayDisclosure label="Cancellation costs">
        <label>
          Known exit fee
          <UnitField
            unit="£"
            value={fee}
            onChange={setFee}
            placeholder="Blank means unknown; enter 0 for no fee"
          />
        </label>
        <p className="hint">
          Used by the savings preview. Check the contract before relying on this
          amount.
        </p>
      </PayDisclosure>
    </BillToolDialog>
  );
}

export function BillQuickActions({
  bill,
  data,
  today,
  startAction,
  onClose,
  onSaved,
}: {
  bill: Bill;
  data: BillsWorkspace;
  today: string;
  startAction?: 'pause';
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const config = latestBillRevision(data, bill.id)!.config,
    earliest = billChangeDate(data, bill.id, today);
  const [action, setAction] = useState<'end_after' | 'pause' | 'skip'>(
      startAction ?? 'end_after'
    ),
    [count, setCount] = useState('12'),
    [months, setMonths] = useState('1'),
    [effective, setEffective] = useState(earliest);
  const next = billOccurrences(
    data,
    today,
    addCalendarMonths(today, 24),
    today
  ).find(
    (r) =>
      r.billId === bill.id &&
      !['paid', 'partial', 'skipped', 'waived'].includes(r.status)
  );
  let preview: BillConfig | null = null,
    issue = '';
  const input = {
    version: bill.version,
    effectiveFrom: effective,
    action,
    ...(action === 'end_after'
      ? { count: Number(count) }
      : action === 'pause'
      ? { pauseMonths: Number(months) }
      : { occurrenceId: next?.id }),
  };
  try {
    if (action !== 'skip')
      preview = quickBillConfig(config, billQuickInputSchema.parse(input));
  } catch (e) {
    issue = e instanceof Error ? e.message : 'Check the schedule.';
  }
  return (
    <BillToolDialog
      title={`Quick actions for ${bill.name}`}
      description="Choose a shortcut, check the preview, then save the schedule you arranged."
      onClose={onClose}
      saveLabel="Save this action"
      onSave={async () => {
        if (issue) throw Error(issue);
        if (action === 'skip' && !next)
          throw Error('There is no unsettled future collection to skip.');
        await billWrite(`/${bill.id}/quick`, billQuickInputSchema.parse(input));
        await onSaved();
      }}
    >
      <label>
        Action
        <select
          aria-label="Action"
          value={action}
          onChange={(e) => setAction(e.target.value as typeof action)}
        >
          <option value="end_after">
            End after a number of remaining collections
          </option>
          <option value="pause">Pause for a number of months</option>
          <option value="skip">
            Skip the next collection without receipts
          </option>
        </select>
      </label>
      {action !== 'skip' && (
        <label>
          Apply from
          <DateField
            min={earliest}
            value={effective}
            onChange={(e) => setEffective(e.target.value)}
          />
          <span className="hint">
            Recorded occurrences and earlier schedule revisions are protected.
          </span>
        </label>
      )}
      {action === 'end_after' && (
        <label>
          Remaining collections
          <input
            type="number"
            min="1"
            max="120"
            required
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        </label>
      )}
      {action === 'pause' && (
        <label>
          Months to pause
          <input
            type="number"
            min="1"
            max="24"
            required
            value={months}
            onChange={(e) => setMonths(e.target.value)}
          />
        </label>
      )}
      <div className="bill-qol-preview" role="status">
        {action === 'skip' ? (
          <p>
            {next
              ? `Skip ${next.dueOn} · ${
                  next.amountPence == null
                    ? 'amount unknown'
                    : formatPence(next.amountPence)
                }`
              : 'No unsettled future collection.'}
          </p>
        ) : (
          preview && (
            <>
              <p>
                {action === 'pause'
                  ? `Paused ${preview.pauseFrom} to ${preview.pauseUntil} (inclusive)`
                  : `Final collection: ${preview.endOn}`}
              </p>
              <p className="hint">
                Next dates:{' '}
                {billDates(preview, effective, addCalendarMonths(effective, 24))
                  .slice(0, 5)
                  .map((r) => r.dueOn)
                  .join(', ') || 'None in the next two years'}
              </p>
            </>
          )
        )}
        {issue && <p className="error">{issue}</p>}
      </div>
      <p className="hint">
        Arrange pauses or skipped collections with the provider separately.
        Skipping uses the next eligible collection without receipts, leaving
        partially paid collections intact. It does not create a payment or move
        money.
      </p>
    </BillToolDialog>
  );
}

export function BillProgress({
  data,
  billId,
  today,
}: {
  data: BillsWorkspace;
  billId: string;
  today: string;
}) {
  const progress = billPlanProgress(data, billId, today);
  if (!progress) return null;
  return (
    <div className="bill-progress" aria-label="Installment progress">
      <p>
        <strong>
          <NumberTicker value={progress.paid} /> of{' '}
          <NumberTicker value={progress.total} /> paid
        </strong>
        {progress.partial ? ` · ${progress.partial} partially paid` : ''}
      </p>
      <progress
        aria-label="Paid installments"
        value={progress.paid}
        max={Math.max(1, progress.total)}
      />
      <p>
        <MoneyTicker pence={progress.remainingPence} /> remaining
        {progress.unknownCount
          ? ` plus ${progress.unknownCount} unknown amount(s)`
          : ''}
      </p>
      <p className="hint">
        {progress.nextOn
          ? `Next unsettled: ${progress.nextOn}`
          : 'No unsettled collections'}{' '}
        · {progress.finalOn ? `Final: ${progress.finalOn}` : 'No collections'}
      </p>
      {(progress.skipped > 0 || progress.waived > 0) && (
        <p className="hint">
          {progress.skipped} skipped · {progress.waived} waived — counted
          separately from paid
        </p>
      )}
      {progress.incomplete && (
        <p className="hint">
          This very long plan shows its first 5,000 collections. Totals are
          incomplete.
        </p>
      )}
    </div>
  );
}

export function BillComparison({
  bill,
  config,
  onClose,
  onSaved,
}: {
  bill: Bill;
  config: BillConfig;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [monthly, setMonthly] = useState(
      pounds(
        config.care.comparison?.monthlyPence ??
          (config.frequency === 'months' && config.interval === 1
            ? config.amountPence
            : null)
      )
    ),
    [annual, setAnnual] = useState(
      pounds(
        config.care.comparison?.annualPence ??
          (config.frequency === 'years' ||
          (config.frequency === 'months' && config.interval === 12)
            ? config.amountPence
            : null)
      )
    );
  let comparison: ReturnType<typeof compareBillPlans> | null = null;
  try {
    const m = amount(monthly),
      a = amount(annual);
    if (m != null && a != null) comparison = compareBillPlans(m, a);
  } catch {
    /* Keep editable draft. */
  }
  return (
    <BillToolDialog
      title={`Compare plans for ${bill.name}`}
      description="Compare provider prices before committing to an upfront annual payment."
      onClose={onClose}
      saveLabel="Remember comparison"
      onSave={async () => {
        const m = amount(monthly),
          a = amount(annual);
        if (m == null || a == null)
          throw Error('Enter both prices, including 0 for a free plan.');
        compareBillPlans(m, a);
        await billWrite(
          `/${bill.id}/manage`,
          {
            version: bill.version,
            care: {
              ...config.care,
              comparison: { monthlyPence: m, annualPence: a },
            },
            cancellation: config.cancellation,
            cancellationOn: config.cancellationOn,
          },
          'PUT'
        );
        await onSaved();
      }}
    >
      <label>
        Monthly plan price
        <UnitField unit="£" value={monthly} onChange={setMonthly} />
      </label>
      <label>
        Annual plan price
        <UnitField unit="£" value={annual} onChange={setAnnual} />
      </label>
      {comparison ? (
        <div className="bill-qol-preview" role="status">
          <p>
            Monthly plan over a year:{' '}
            <MoneyTicker pence={comparison.monthlyYearPence} />
          </p>
          <p>
            Annual payment upfront:{' '}
            <MoneyTicker pence={comparison.annualPence} /> ·{' '}
            <MoneyTicker pence={comparison.annualMonthlyPence} />
            /month equivalent
          </p>
          <p>
            <strong>
              {comparison.differencePence >= 0
                ? 'Annual plan saves '
                : 'Monthly plan saves '}
              <MoneyTicker pence={Math.abs(comparison.differencePence)} /> over
              12 months
            </strong>
          </p>
          <p>
            {comparison.breakEvenMonths == null
              ? 'The monthly plan is free; the annual payment does not break even.'
              : `Annual price equals ${comparison.breakEvenMonths} monthly payment(s), rounded up.`}
          </p>
          <p className="hint">
            Assumes the same service, unchanged prices and no refunds, discounts
            or exit fees. An annual plan may cost more if you stop before that
            many months.
          </p>
        </div>
      ) : (
        <p className="hint">Enter both prices to see the comparison.</p>
      )}
      <p className="hint">
        Remembering these prices does not change your payment schedule.
      </p>
    </BillToolDialog>
  );
}

export function BillSaveTemplate({
  bill,
  onClose,
  onSaved,
}: {
  bill: Bill;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(`${bill.name} template`.slice(0, 160));
  return (
    <BillToolDialog
      title="Save a reusable template"
      description="Reuse the schedule and price plan. Payment sources, receipts and cancellation tracking start fresh."
      saveLabel="Save template"
      onClose={onClose}
      onSave={async () => {
        await billWrite(`/${bill.id}/template`, {
          version: bill.version,
          name,
        });
        await onSaved();
      }}
    >
      <label>
        Template name
        <input
          required
          maxLength={160}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
    </BillToolDialog>
  );
}

export function BillUseTemplate({
  bill,
  config,
  today,
  onClose,
  onUse,
}: {
  bill: Bill;
  config: BillConfig;
  today: string;
  onClose: () => void;
  onUse: (initial: {
    name: string;
    config: BillConfig;
    type: Bill['type'];
  }) => void;
}) {
  const [name, setName] = useState(bill.name.replace(/ template$/i, '')),
    [date, setDate] = useState(today);
  return (
    <BillToolDialog
      title={`Use ${bill.name}`}
      description="Choose a new first date, then check the bill before saving."
      saveLabel="Continue to bill"
      closeAfterSave={false}
      onClose={onClose}
      onSave={async () => {
        if (!name.trim()) throw Error('Enter a name.');
        onUse({
          name,
          config: billFromTemplate(config, date),
          type: bill.type,
        });
      }}
    >
      <label>
        New bill name
        <input
          required
          maxLength={160}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        New first collection
        <DateField value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <p className="hint">
        Relative price stages, trial dates and installment dates move with this
        date. Choose the payment source in the next step.
      </p>
    </BillToolDialog>
  );
}

export function blankBillTemplate(today: string) {
  return billConfigSchema.parse({ anchorOn: today, template: true });
}
