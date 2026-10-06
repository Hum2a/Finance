import { useState, type FormEvent } from 'react';
import {
  addCalendarDays,
  addCalendarMonths,
  billConfigSchema,
  billDates,
  billInputSchema,
  formatPence,
  parsePercentToBps,
  type Bill,
  type BillConfig,
  type BillRevision,
} from '@finance/shared';
import { Dialog } from '../components/ui/dialog';
import { UnitField } from '../components/ui/UnitField';
import { DateField } from '../components/date-field/DateField';
import { AnimatedButton } from '../components/animate-ui/button';
import { PayDisclosure } from '../income/PayDisclosure';
import { billWrite } from './api';
import { BillAmountTools, BillInstalmentBuilder } from './BillAmountTools';
import { BillReminderFields } from './BillReminders';
import { BillPricePlan } from './BillPricePlan';
import { sourceValue, parseSource, pounds, amount } from './bill-form-values';
export { sourceValue, parseSource, pounds, amount } from './bill-form-values';

export type BillOptions = {
  sources: { value: string; name: string }[];
  categories: { id: string; name: string }[];
  goals: { id: string; name: string }[];
};
export function BillForm({
  bill,
  revision,
  initial,
  minimumEffective,
  today,
  options,
  onClose,
  onSaved,
}: {
  bill?: Bill | undefined;
  revision?: BillRevision | undefined;
  initial?:
    | { name: string; config: BillConfig; type?: Bill['type'] }
    | undefined;
  minimumEffective?: string;
  today: string;
  options: BillOptions;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const base =
    revision?.config ??
    initial?.config ??
    billConfigSchema.parse({ anchorOn: today });
  const [name, setName] = useState(bill?.name ?? initial?.name ?? ''),
    [type, setType] = useState(bill?.type ?? initial?.type ?? 'bill');
  const [config, setConfig] = useState(base),
    [price, setPrice] = useState(pounds(base.amountPence));
  const [minimum, setMinimum] = useState(pounds(base.minPence)),
    [maximum, setMaximum] = useState(pounds(base.maxPence));
  const [share, setShare] = useState(pounds(base.shareBps)),
    [reserve, setReserve] = useState(pounds(base.reservePence));
  const [dates, setDates] = useState(
    base.dates.map((d) => `${d.dueOn},${pounds(d.amountPence)}`).join('\n')
  );
  const earliest =
    minimumEffective ??
    (revision ? addCalendarDays(revision.effectiveFrom, 1) : today);
  const [effective, setEffective] = useState(
    today > earliest ? today : earliest
  );
  const [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const [pricePlanValid, setPricePlanValid] = useState(true);
  const change = (patch: Partial<BillConfig>) =>
    setConfig((c) => ({ ...c, ...patch }));
  let preview: ReturnType<typeof billDates> = [];
  const instalments = () =>
    dates
      .split('\n')
      .filter((s) => s.trim())
      .map((line) => {
        const columns = line.split(',');
        if (columns.length > 2)
          throw Error('Each instalment uses date,amount on its own line.');
        return {
          dueOn: columns[0]!.trim(),
          amountPence: amount(columns[1] ?? ''),
        };
      })
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const writeDates = (
    entries: { dueOn: string; amountPence: number | null }[]
  ) =>
    setDates(
      entries.map((d) => `${d.dueOn},${pounds(d.amountPence)}`).join('\n')
    );
  try {
    const entries = config.frequency === 'dates' ? instalments() : [];
    const anchor =
      !bill && entries.length ? entries[0]!.dueOn : config.anchorOn;
    preview = billDates(
      {
        ...config,
        anchorOn: anchor,
        dates: entries,
        amountPence: amount(price),
      },
      bill && !base.template ? effective : anchor,
      addCalendarMonths(bill && !base.template ? effective : anchor, 12)
    ).slice(0, 3);
  } catch {
    /* Keep the draft while dates are incomplete. */
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      if (!pricePlanValid)
        throw Error(
          'Correct the price changes before saving. Your draft is retained.'
        );
      const entries = config.frequency === 'dates' ? instalments() : [];
      const body = billInputSchema.parse({
        name,
        type,
        config: {
          ...config,
          anchorOn:
            !bill && entries.length ? entries[0]!.dueOn : config.anchorOn,
          amountPence: amount(price),
          minPence: amount(minimum),
          maxPence: amount(maximum),
          shareBps: parsePercentToBps(share),
          reservePence: amount(reserve) ?? 0,
          dates: entries,
        },
      });
      await billWrite(
        bill ? `/${bill.id}${base.template ? '/template' : ''}` : '',
        bill
          ? {
              ...body,
              version: bill.version,
              ...(!base.template ? { effectiveFrom: effective } : {}),
            }
          : body,
        bill ? (base.template ? 'PUT' : 'PATCH') : 'POST'
      );
      await onSaved();
      onClose();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Could not save. Your draft is retained.'
      );
    } finally {
      setPending(false);
    }
  }
  const date = (
    label: string,
    field:
      | 'endOn'
      | 'trialEndsOn'
      | 'renewalOn'
      | 'cancelBy'
      | 'pauseFrom'
      | 'pauseUntil'
      | 'cancellationOn'
  ) => (
    <label>
      {label}
      <DateField
        value={config[field] ?? ''}
        onChange={(e) => change({ [field]: e.target.value || null })}
      />
    </label>
  );
  return (
    <Dialog
      open
      title={
        base.template
          ? bill
            ? 'Edit bill template'
            : 'Create bill template'
          : bill
          ? 'Edit future bills'
          : 'Add bill or subscription'
      }
      description="Start with the essentials. Extra details are optional."
      onClose={onClose}
      testId="bill-form"
      className="bill-dialog"
    >
      <form className="income-form bills-form" onSubmit={(e) => void submit(e)}>
        <fieldset disabled={pending}>
          <label>
            Name
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rent, broadband, streaming…"
              required
            />
          </label>
          <label>
            Type
            <select
              aria-label="Type"
              value={type}
              onChange={(e) => {
                setType(e.target.value as typeof type);
                if (e.target.value === 'one_off') change({ frequency: 'once' });
              }}
            >
              <option value="bill">Bill</option>
              <option value="subscription">Subscription</option>
              <option value="one_off">One-off invoice</option>
            </select>
          </label>
          <label>
            Expected amount
            <UnitField
              unit="£"
              value={price}
              onChange={setPrice}
              placeholder="Leave unknown amounts blank"
            />
          </label>
          <label className="bills-check">
            <input
              type="checkbox"
              checked={config.variable}
              onChange={(e) => change({ variable: e.target.checked })}
            />
            Amount varies (shown as an estimate)
          </label>
          {config.frequency !== 'dates' && (
            <BillAmountTools
              values={() => [amount(price)]}
              onApply={(values) => setPrice(pounds(values[0]))}
            />
          )}
          <label>
            Frequency
            <select
              aria-label="Frequency"
              value={config.frequency}
              onChange={(e) => {
                if (e.target.value === 'dates') setPricePlanValid(true);
                change({
                  frequency: e.target.value as BillConfig['frequency'],
                  ...(e.target.value === 'dates' ? { priceStages: [] } : {}),
                });
              }}
            >
              <option value="months">Monthly / quarterly</option>
              <option value="weeks">Weekly / fortnightly / four-weekly</option>
              <option value="years">Yearly</option>
              <option value="days">Every few days</option>
              <option value="dates">Selected instalment dates</option>
              <option value="once">One-off</option>
            </select>
          </label>
          {!['once', 'dates'].includes(config.frequency) && (
            <label>
              Every (number of {config.frequency})
              <input
                type="number"
                min="1"
                max="120"
                value={config.interval}
                onChange={(e) => change({ interval: Number(e.target.value) })}
              />
            </label>
          )}
          <label>
            First due date / schedule anchor
            <DateField
              required
              value={config.anchorOn}
              onChange={(e) =>
                change({ anchorOn: e.target.value, collectionDay: null })
              }
            />
          </label>
          {date('Last collection date (optional)', 'endOn')}
          <p className="hint">
            A collection scheduled on this date is included. Later collections
            stop. Leave blank for ongoing payments. Saved receipts and
            occurrence history remain.
          </p>
          {config.frequency === 'dates' && (
            <>
              <BillInstalmentBuilder
                anchorOn={config.anchorOn}
                price={price}
                onApply={(entries) => {
                  writeDates(entries);
                  if (!bill) change({ anchorOn: entries[0]!.dueOn });
                }}
              />
              <label>
                Instalments — one date,amount per line
                <textarea
                  value={dates}
                  onChange={(e) => setDates(e.target.value)}
                  placeholder={'2026-11-01,100.00\n2026-12-01,95.00'}
                />
                <span className="hint">
                  Amounts are pounds. Leave the amount blank if unknown.
                </span>
              </label>
              <BillAmountTools
                allowSplit
                values={() =>
                  instalments()
                    .filter((d) => !bill || d.dueOn >= effective)
                    .map((d) => d.amountPence)
                }
                onApply={(values) => {
                  let i = 0;
                  writeDates(
                    instalments().map((d) =>
                      !bill || d.dueOn >= effective
                        ? { ...d, amountPence: values[i++]! }
                        : d
                    )
                  );
                }}
              />
              <p className="hint">
                Adjustments apply to instalments from the revision date onward.
                Edit any line manually for a different final payment.
              </p>
            </>
          )}
          {bill && !base.template && (
            <label>
              Apply changes from
              <DateField
                required
                value={effective}
                min={earliest}
                onChange={(e) => setEffective(e.target.value)}
              />
              <span className="hint">
                A new revision preserves older payments. Choose a date after
                saved future occurrences.
              </span>
            </label>
          )}
          {config.frequency !== 'dates' && (
            <BillPricePlan
              config={config}
              onValidityChange={setPricePlanValid}
              onChange={(patch) => {
                change(patch);
                if (patch.amountPence !== undefined)
                  setPrice(pounds(patch.amountPence));
              }}
            />
          )}
          {!!preview.length && (
            <div className="bill-preview">
              <strong>Next dates {bill ? 'under this revision' : ''}</strong>
              {preview.map((r) => (
                <span key={r.ordinal}>
                  {r.dueOn} ·{' '}
                  {r.amountPence == null
                    ? 'Unknown'
                    : formatPence(r.amountPence)}
                  {config.variable ? ' estimated' : ''}
                </span>
              ))}
            </div>
          )}
          <label>
            Payment account or card
            <select
              aria-label="Payment account or card"
              value={sourceValue(config.source)}
              onChange={(e) => change({ source: parseSource(e.target.value) })}
            >
              <option value="">Assign later</option>
              {options.sources.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Category
            <select
              aria-label="Category"
              value={config.categoryId ?? ''}
              onChange={(e) => change({ categoryId: e.target.value || null })}
            >
              <option value="">Uncategorised</option>
              {options.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <PayDisclosure label="Schedule & matching details">
            <label className="bills-check">
              <input
                type="checkbox"
                checked={config.monthEnd}
                onChange={(e) =>
                  change({ monthEnd: e.target.checked, collectionDay: null })
                }
              />
              Always last day of the month
            </label>
            <p className="hint">
              Otherwise the original day is retained: 31 January → 28 February →
              31 March. Leap-day yearly bills clamp to February's last day.
              Weekends are not shifted.
            </p>
            <label>
              Merchant aliases (comma separated)
              <input
                value={config.aliases.join(', ')}
                onChange={(e) =>
                  change({
                    aliases: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <label>
              Matching window (days either side)
              <input
                type="number"
                min="0"
                max="31"
                value={config.windowDays}
                onChange={(e) => change({ windowDays: Number(e.target.value) })}
              />
            </label>
            <label className="bills-check">
              <input
                type="checkbox"
                checked={config.autoMatch}
                onChange={(e) => change({ autoMatch: e.target.checked })}
              />
              Automatically link a single exact posted receipt on refresh
            </label>
            <p className="hint">
              Requires an assigned payment source, fixed amount, matching
              merchant and one unallocated receipt for exactly one occurrence.
              Ambiguity stays in Review. This never creates a payment.
            </p>
            <label>
              Expected minimum
              <UnitField unit="£" value={minimum} onChange={setMinimum} />
            </label>
            <label>
              Expected maximum
              <UnitField unit="£" value={maximum} onChange={setMaximum} />
            </label>
            <label>
              Payment method
              <select
                aria-label="Payment method"
                value={config.method}
                onChange={(e) =>
                  change({ method: e.target.value as BillConfig['method'] })
                }
              >
                {[
                  'unknown',
                  'direct_debit',
                  'card',
                  'standing_order',
                  'manual',
                ].map((s) => (
                  <option key={s} value={s}>
                    {s.replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </label>
            <label className="bills-check">
              <input
                type="checkbox"
                checked={config.essential}
                onChange={(e) => change({ essential: e.target.checked })}
              />
              Essential commitment
            </label>
            <label>
              Tags (comma separated)
              <input
                value={config.tags.join(', ')}
                onChange={(e) =>
                  change({
                    tags: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
          </PayDisclosure>
          <PayDisclosure label="Trials, renewal, pause & cancellation">
            {date('Free through (trial)', 'trialEndsOn')}
            {date('Contract renewal date', 'renewalOn')}
            {date('Explicit cancel-by deadline', 'cancelBy')}
            <label>
              Notice period (calendar days, estimated deadline)
              <input
                type="number"
                min="0"
                max="730"
                value={config.noticeDays}
                onChange={(e) => change({ noticeDays: Number(e.target.value) })}
              />
            </label>
            <label>
              Renewal arrangement
              <select
                aria-label="Renewal arrangement"
                value={config.renewal}
                onChange={(e) =>
                  change({ renewal: e.target.value as BillConfig['renewal'] })
                }
              >
                <option value="unknown">Unknown</option>
                <option value="automatic">Automatic</option>
                <option value="manual">Manual decision</option>
              </select>
            </label>
            {date('Pause from', 'pauseFrom')}
            {date('Paused through (leave blank for indefinite)', 'pauseUntil')}
            <label>
              Cancellation progress
              <select
                aria-label="Cancellation progress"
                value={config.cancellation}
                onChange={(e) =>
                  change({
                    cancellation: e.target.value as BillConfig['cancellation'],
                  })
                }
              >
                <option value="none">No cancellation</option>
                <option value="requested">Requested — awaiting provider</option>
                <option value="confirmed">Provider confirmed</option>
              </select>
            </label>
            {date('Cancellation effective date', 'cancellationOn')}
            <p className="hint">
              These fields track your arrangement. They do not contact the
              provider. Paused dates are excluded; resuming does not invent
              back-payments.
            </p>
          </PayDisclosure>
          <PayDisclosure label="Cancellation & deadline reminders">
            <BillReminderFields
              value={config.reminders}
              onChange={(reminders) => change({ reminders })}
            />
          </PayDisclosure>
          <PayDisclosure label="Shared costs, annual reserve & notes">
            <label>
              Your share
              <UnitField unit="%" value={share} onChange={setShare} />
            </label>
            <p className="hint">
              Spending still records the full payment. Record actual
              reimbursements separately.
            </p>
            <label>
              Already earmarked for this bill
              <UnitField unit="£" value={reserve} onChange={setReserve} />
            </label>
            <label>
              Reserve account (context only)
              <select
                aria-label="Reserve account (context only)"
                value={config.reserveAccountId ?? ''}
                onChange={(e) =>
                  change({ reserveAccountId: e.target.value || null })
                }
              >
                <option value="">None</option>
                {options.sources
                  .filter((s) => s.value.startsWith('account:'))
                  .map((s) => (
                    <option key={s.value} value={s.value.slice(8)}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Linked goal
              <select
                aria-label="Linked goal"
                value={config.goalId ?? ''}
                onChange={(e) => change({ goalId: e.target.value || null })}
              >
                <option value="">None</option>
                {options.goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Provider management link
              <input
                type="url"
                value={config.url ?? ''}
                onChange={(e) => change({ url: e.target.value || null })}
                placeholder="https://…"
              />
            </label>
            <label>
              Remind me (days before)
              <input
                type="number"
                min="0"
                max="90"
                value={config.leadDays}
                onChange={(e) => change({ leadDays: Number(e.target.value) })}
              />
            </label>
            <label>
              Original currency (optional context)
              <input
                value={config.originalCurrency ?? ''}
                maxLength={3}
                onChange={(e) =>
                  change({
                    originalCurrency: e.target.value.toUpperCase() || null,
                  })
                }
              />
            </label>
            <label>
              Original currency amount (context only)
              <input
                value={config.originalAmount ?? ''}
                onChange={(e) =>
                  change({ originalAmount: e.target.value || null })
                }
              />
            </label>
            <p className="hint">
              Calculations use the GBP amount you enter. No exchange rate or
              balance transfer is inferred.
            </p>
            <label>
              Notes
              <textarea
                value={config.notes ?? ''}
                onChange={(e) => change({ notes: e.target.value || null })}
                maxLength={2000}
              />
            </label>
          </PayDisclosure>
        </fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="income-actions">
          <AnimatedButton type="submit" disabled={pending}>
            {pending
              ? 'Saving…'
              : base.template
              ? 'Save template'
              : bill
              ? 'Save future revision'
              : 'Save bill'}
          </AnimatedButton>
          <AnimatedButton variant="ghost" disabled={pending} onClick={onClose}>
            Cancel
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}
