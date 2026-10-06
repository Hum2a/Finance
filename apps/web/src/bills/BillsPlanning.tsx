import { useState } from 'react';
import {
  addCalendarDays,
  addCalendarMonths,
  billChangeDate,
  billCollectionDay,
  billCollectionDayInputSchema,
  billOccurrences,
  billSummary,
  isBillTemplate,
  latestBillRevision,
  previewBillSavings,
  formatPence,
  type Bill,
  type BillsWorkspace,
} from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { DateField } from '../components/date-field/DateField';
import { UnitField } from '../components/ui/UnitField';
import { Dialog } from '../components/ui/dialog';
import { PayDisclosure } from '../income/PayDisclosure';
import { BillToolDialog } from './BillLifeTools';
import { billWrite } from './api';
import { amount, pounds } from './bill-form-values';

const active = (data: BillsWorkspace) =>
  data.bills.filter(
    (b) =>
      !b.archivedAt &&
      !isBillTemplate(data, b.id) &&
      latestBillRevision(data, b.id)?.config.cancellation !== 'confirmed'
  );

export function BillsPlanning({
  data,
  search,
  onDates,
  onSavings,
  onCompare,
}: {
  data: BillsWorkspace;
  search: string;
  onDates: () => void;
  onSavings: () => void;
  onCompare: (bill: Bill) => void;
}) {
  const comparisons = active(data).filter((b) =>
    `${b.name} ${latestBillRevision(data, b.id)!.config.tags.join(' ')}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );
  return (
    <section className="panel">
      <h2>Plan your commitments</h2>
      <p className="hint">
        See the effect before changing a schedule or committing to a different
        plan.
      </p>
      <div className="bill-planning-grid">
        <StarBorder className="bill-planning-card">
          <h3>Move collection dates together</h3>
          <p>
            Preview several bills on the same day of the month, then record
            dates you arranged with providers.
          </p>
          <AnimatedButton onClick={onDates}>
            Plan collection dates
          </AnimatedButton>
        </StarBorder>
        <div className="bill-planning-card">
          <h3>What could I save?</h3>
          <p>
            Choose commitments, allow for notice periods and include known exit
            fees.
          </p>
          <AnimatedButton variant="outline" onClick={onSavings}>
            Preview cancellation savings
          </AnimatedButton>
        </div>
      </div>
      <h3>Monthly or annual?</h3>
      <p className="hint">
        Compare the upfront payment and how long you would need to keep the
        service.
      </p>
      <ul className="bills-list">
        {comparisons.map((bill) => (
          <li key={bill.id} className="bill-row">
            <strong>{bill.name}</strong>
            <AnimatedButton variant="outline" onClick={() => onCompare(bill)}>
              Compare plans
            </AnimatedButton>
          </li>
        ))}
      </ul>
      {!comparisons.length && (
        <p className="hint">
          {active(data).length
            ? 'No commitments match your search. Clear the search to see all comparisons.'
            : 'Add a commitment to compare plans and explore savings.'}
        </p>
      )}
    </section>
  );
}

export function BillCollectionDays({
  data,
  today,
  onClose,
  onSaved,
}: {
  data: BillsWorkspace;
  today: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const choices = active(data).filter(
    (b) => latestBillRevision(data, b.id)!.config.frequency === 'months'
  );
  const [selected, setSelected] = useState<string[]>([]),
    [search, setSearch] = useState(''),
    [day, setDay] = useState('1'),
    [effective, setEffective] = useState(
      addCalendarMonths(`${today.slice(0, 7)}-01`, 1)
    ),
    [arranged, setArranged] = useState(false);
  const earliest = selected.reduce(
    (date, id) => {
      const next = billChangeDate(data, id, today);
      const month = next.endsWith('-01')
        ? next
        : addCalendarMonths(`${next.slice(0, 7)}-01`, 1);
      return month > date ? month : date;
    },
    today.endsWith('-01')
      ? today
      : addCalendarMonths(`${today.slice(0, 7)}-01`, 1)
  );
  const start = effective >= earliest ? effective : earliest;
  const [payday, setPayday] = useState('');
  const cutoff = payday || addCalendarDays(start, 14);
  let before: ReturnType<typeof billOccurrences> = [],
    after: typeof before = [],
    issue = '';
  let yearlyBefore: typeof before = [],
    yearlyAfter: typeof before = [];
  try {
    billCollectionDayInputSchema.parse({
      items: selected.map((id) => ({
        id,
        version: data.bills.find((b) => b.id === id)!.version,
      })),
      day: Number(day),
      effectiveFrom: start,
      arranged: true,
    });
    const to = addCalendarDays(addCalendarMonths(start, 1), -1);
    const scoped = {
      ...data,
      bills: data.bills.filter((b) => selected.includes(b.id)),
    };
    before = billOccurrences(scoped, start, to, today);
    const changed = {
      ...scoped,
      revisions: [
        ...data.revisions,
        ...selected.map((id) => ({
          id: `preview:${id}`,
          userId: data.bills.find((b) => b.id === id)!.userId,
          billId: id,
          effectiveFrom: start,
          config: billCollectionDay(
            latestBillRevision(data, id)!.config,
            Number(day)
          ),
        })),
      ],
    };
    after = billOccurrences(changed, start, to, today);
    const yearEnd = addCalendarDays(addCalendarMonths(start, 12), -1);
    yearlyBefore = billOccurrences(scoped, start, yearEnd, today);
    yearlyAfter = billOccurrences(changed, start, yearEnd, today);
  } catch (e) {
    if (selected.length)
      issue = e instanceof Error ? e.message : 'Check the dates.';
  }
  const first = billSummary(before.filter((r) => r.dueOn <= cutoff)),
    second = billSummary(after.filter((r) => r.dueOn <= cutoff));
  const beforeTotal = billSummary(yearlyBefore),
    afterTotal = billSummary(yearlyAfter);
  return (
    <BillToolDialog
      title="Plan collection dates"
      description="Move the day within each scheduled month. Quarterly and annual-in-months cycles keep their original cadence."
      saveLabel="Save arranged dates"
      onClose={onClose}
      onSave={async () => {
        if (!arranged)
          throw Error('Confirm you arranged these dates with the providers.');
        const body = billCollectionDayInputSchema.parse({
          items: selected.map((id) => ({
            id,
            version: data.bills.find((b) => b.id === id)!.version,
          })),
          day: Number(day),
          effectiveFrom: start,
          arranged,
        });
        await billWrite('/collection-days', body);
        await onSaved();
      }}
    >
      <h3>Choose commitments</h3>
      <label>
        Find commitments
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name"
        />
      </label>
      {choices
        .filter(
          (b) =>
            selected.includes(b.id) ||
            b.name.toLowerCase().includes(search.toLowerCase())
        )
        .map((b) => (
          <label className="bills-check" key={b.id}>
            <input
              type="checkbox"
              checked={selected.includes(b.id)}
              onChange={(e) => {
                setSelected((v) =>
                  e.target.checked
                    ? [...v, b.id]
                    : v.filter((id) => id !== b.id)
                );
                setArranged(false);
              }}
            />
            {b.name}
          </label>
        ))}
      {!choices.length && (
        <p className="hint">Add a monthly commitment first.</p>
      )}
      <label>
        New collection day
        <input
          type="number"
          min="1"
          max="31"
          value={day}
          required
          onChange={(e) => {
            setDay(e.target.value);
            setArranged(false);
          }}
        />
      </label>
      <label>
        From this month
        <DateField
          value={start}
          min={earliest}
          onChange={(e) => {
            setEffective(e.target.value);
            setArranged(false);
          }}
        />
        <span className="hint">
          Choose the first day of a month. Shorter months use their final day.
          Existing receipts and future revisions are protected.
        </span>
      </label>
      <PayDisclosure label="Check timing around payday">
        <label>
          Compare collections through
          <DateField
            value={cutoff}
            min={start}
            onChange={(e) => setPayday(e.target.value)}
          />
        </label>
        <p>
          This month through {cutoff}:{' '}
          <MoneyTicker pence={first.expectedPence} /> now →{' '}
          <MoneyTicker pence={second.expectedPence} /> after
        </p>
        {(first.expectedUnknownCount > 0 ||
          second.expectedUnknownCount > 0) && (
          <p className="hint">Plus unknown invoice amounts.</p>
        )}
      </PayDisclosure>
      <div className="bill-qol-preview" role="status">
        <h3>Preview for {start.slice(0, 7)}</h3>
        {selected.map((id) => (
          <p key={id}>
            <strong>{data.bills.find((b) => b.id === id)!.name}</strong>:{' '}
            {before
              .filter((r) => r.billId === id)
              .map((r) => r.dueOn)
              .join(', ') || 'No collection'}{' '}
            →{' '}
            {after
              .filter((r) => r.billId === id)
              .map((r) => r.dueOn)
              .join(', ') || 'No collection'}
          </p>
        ))}
        {!selected.length && <p>Select commitments to preview their dates.</p>}
        {!!selected.length && !issue && (
          <>
            <p>
              Next 12 months: {yearlyBefore.length} collection(s),{' '}
              <MoneyTicker pence={beforeTotal.expectedPence} /> →{' '}
              {yearlyAfter.length} collection(s),{' '}
              <MoneyTicker pence={afterTotal.expectedPence} />
            </p>
            {(beforeTotal.expectedUnknownCount > 0 ||
              afterTotal.expectedUnknownCount > 0) && (
              <p className="hint">Plus unknown invoice amounts.</p>
            )}
            <p className="hint">
              Existing end dates and price stages still apply. Moving a date
              across either can change the final collection or price. Variable
              amounts remain estimates.
            </p>
          </>
        )}
        {issue && (
          <p className="error">
            Choose a valid collection day and the first day of a month.
          </p>
        )}
      </div>
      <label className="bills-check">
        <input
          type="checkbox"
          checked={arranged}
          onChange={(e) => setArranged(e.target.checked)}
        />
        I arranged these collection dates with the providers.
      </label>
    </BillToolDialog>
  );
}

export function BillSavings({
  data,
  today,
  onClose,
}: {
  data: BillsWorkspace;
  today: string;
  onClose: () => void;
}) {
  const choices = active(data),
    [search, setSearch] = useState(''),
    [selections, setSelections] = useState<
      { billId: string; stopOn: string; fee: string }[]
    >([]);
  let preview: ReturnType<typeof previewBillSavings> | null = null,
    error = '';
  try {
    preview = previewBillSavings(
      data,
      today,
      selections.map(({ fee, ...s }) => ({ ...s, exitFeePence: amount(fee) }))
    );
  } catch (e) {
    error = e instanceof Error ? e.message : 'Check the stop dates and fees.';
  }
  return (
    <Dialog
      open
      title="Preview cancellation savings"
      description="Explore the next 12 months before deciding what to cancel."
      onClose={onClose}
      className="bill-dialog"
    >
      <div className="bills-form">
        <label>
          Find commitments
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name"
          />
        </label>
        {choices
          .filter(
            (b) =>
              selections.some((s) => s.billId === b.id) ||
              b.name.toLowerCase().includes(search.toLowerCase())
          )
          .map((b) => {
            const config = latestBillRevision(data, b.id)!.config,
              s = selections.find((v) => v.billId === b.id),
              earliest = addCalendarDays(today, config.noticeDays);
            const change = (patch: Partial<NonNullable<typeof s>>) =>
              setSelections((v) =>
                v.map((i) => (i.billId === b.id ? { ...i, ...patch } : i))
              );
            return (
              <div className="bill-savings-choice" key={b.id}>
                <label className="bills-check">
                  <input
                    type="checkbox"
                    checked={!!s}
                    onChange={(e) =>
                      setSelections((v) =>
                        e.target.checked
                          ? [
                              ...v,
                              {
                                billId: b.id,
                                stopOn: earliest,
                                fee: pounds(config.care.exitFeePence),
                              },
                            ]
                          : v.filter((i) => i.billId !== b.id)
                      )
                    }
                  />
                  {b.name}
                </label>
                {s && (
                  <div className="bill-qol-fields">
                    <label>
                      Stop {b.name} from
                      <DateField
                        value={s.stopOn}
                        min={earliest}
                        onChange={(e) => change({ stopOn: e.target.value })}
                      />
                    </label>
                    <label>
                      Exit fee for {b.name}
                      <UnitField
                        unit="£"
                        value={s.fee}
                        onChange={(fee) => change({ fee })}
                        placeholder="Unknown"
                      />
                    </label>
                    <p className="hint">
                      {config.noticeDays} days' recorded notice · earliest{' '}
                      {earliest}. Enter 0 only if you know there is no exit fee.
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        <div className="bill-qol-preview" role="status">
          {!selections.length ? (
            <p>Choose commitments to see the potential saving.</p>
          ) : (
            preview && (
              <>
                <h3>
                  Next 12 months: {preview.from} to {preview.to}
                </h3>
                <p>
                  Scheduled collections avoided:{' '}
                  <strong>
                    <MoneyTicker pence={preview.avoidedPence} />
                  </strong>{' '}
                  · <MoneyTicker pence={preview.monthlyEquivalentPence} />
                  /month equivalent
                </p>
                <p>
                  Known exit fees:{' '}
                  <MoneyTicker pence={preview.knownFeesPence} />
                </p>
                {preview.unknownFees || preview.unknownCount ? (
                  <p>
                    Net saving is incomplete: {preview.unknownFees} unknown exit
                    fee(s), {preview.unknownCount} unknown invoice amount(s).
                  </p>
                ) : (
                  <p>
                    Potential net saving:{' '}
                    <strong>
                      <MoneyTicker pence={preview.knownNetPence} />
                    </strong>
                  </p>
                )}
                {preview.items.map((i) => (
                  <p key={i.billId}>
                    {i.name}: {formatPence(i.avoidedPence)} avoided
                    {!i.inWindow
                      ? ' · outside this preview period'
                      : i.netPence == null || i.unknownCount
                      ? ' · net unknown'
                      : ` · ${formatPence(i.netPence)} after exit fee`}
                    {i.variable ? ' (estimated)' : ''}
                  </p>
                ))}
              </>
            )
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </div>
        <p className="hint">
          Hypothetical collection amounts, including known price stages and
          remaining partial balances. Shared contributions and reimbursements
          are not included. Paid, skipped and waived collections are excluded.
          Check notice terms, fees and final invoices with providers; nothing is
          cancelled by this preview. Exit fees are assumed due on the stop date;
          dates beyond this preview year include neither savings nor fees.
        </p>
        <AnimatedButton onClick={onClose}>Done</AnimatedButton>
      </div>
    </Dialog>
  );
}
