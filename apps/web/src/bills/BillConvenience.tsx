import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  addCalendarDays,
  billMatches,
  billReserve,
  calendarDaysBetween,
  formatPence,
  londonDate,
  type Bill,
  type BillOccurrence,
  type BillsWorkspace,
} from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { Dialog } from '../components/ui/dialog';
import { DateField } from '../components/date-field/DateField';
import { parseSource, type BillOptions } from './BillForm';
import { billWrite } from './api';

type Actions = { data: BillsWorkspace; onSaved: () => Promise<void> };
export function ReceiptBatch({ data, rows, onSaved }: Actions & { rows: BillOccurrence[] }) {
  const [selected, setSelected] = useState<string[]>([]),
    [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const candidates = rows
    .filter(
      (r) =>
        r.dueOn <= data.asOf &&
        !r.config.variable &&
        !r.paidPence &&
        !['paid', 'waived', 'skipped'].includes(r.status),
    )
    .flatMap((row) => {
      const matches = billMatches(
        row,
        data.bills.find((b) => b.id === row.billId)!,
        data.evidence,
        data.allocations,
      );
      return matches.length === 1 &&
        matches[0]!.exactAmount &&
        matches[0]!.availablePence === matches[0]!.evidence.amountPence
        ? [{ row, receipt: matches[0]!.evidence }]
        : [];
    })
    .filter(
      (c, _, all) =>
        all.filter(
          (other) => other.receipt.id === c.receipt.id && other.receipt.kind === c.receipt.kind,
        ).length === 1,
    )
    .slice(0, 100);
  const chosen = candidates.filter((c) => selected.includes(c.row.id));
  return (
    <section className="panel">
      <h2>Confirm clear matches together</h2>
      <p className="hint">
        One receipt, one occurrence, exact amount. Confirm the dates and sources below; variable,
        split and ambiguous payments stay in individual review.
      </p>
      <ul className="bills-list">
        {candidates.map((c) => (
          <li key={c.row.id} className="bill-row">
            <label className="bills-check">
              <input
                type="checkbox"
                checked={selected.includes(c.row.id)}
                onChange={(e) =>
                  setSelected((ids) =>
                    e.target.checked ? [...ids, c.row.id] : ids.filter((id) => id !== c.row.id),
                  )
                }
              />
              {data.bills.find((b) => b.id === c.row.billId)!.name} · due {c.row.dueOn} · received{' '}
              {c.receipt.postedOn} · {formatPence(c.receipt.amountPence)}
            </label>
          </li>
        ))}
      </ul>
      {!candidates.length && <p className="hint">No unambiguous exact matches to confirm.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="income-actions">
        <AnimatedButton
          variant="outline"
          disabled={pending || !candidates.length}
          onClick={() => setSelected(candidates.map((c) => c.row.id))}
        >
          Select clear matches
        </AnimatedButton>
        <AnimatedButton
          disabled={pending || !chosen.length}
          onClick={() => {
            setPending(true);
            setError('');
            void billWrite('/matches', {
              selections: chosen.map((c) => ({
                occurrenceId: c.row.id,
                evidenceId: c.receipt.id,
                kind: c.receipt.kind,
              })),
            })
              .then(onSaved)
              .then(() => setSelected([]))
              .catch((e: unknown) =>
                setError(e instanceof Error ? e.message : 'Could not confirm.'),
              )
              .finally(() => setPending(false));
          }}
        >
          Confirm {chosen.length} selected receipt(s)
        </AnimatedButton>
      </div>
    </section>
  );
}

export function ReceiptMerges({ data, onSaved }: Actions) {
  const [pair, setPair] = useState<{ manualId: string; importedId: string } | null>(null),
    [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const pairs = data.evidence
    .filter(
      (e) => e.provenance === 'manual' && data.allocations.some((a) => a.transactionId === e.id),
    )
    .flatMap((manual) =>
      data.evidence
        .filter(
          (e) =>
            e.provenance === 'imported' &&
            e.kind === 'account' &&
            e.sourceId === manual.sourceId &&
            e.amountPence === manual.amountPence &&
            Math.abs(calendarDaysBetween(e.postedOn, manual.postedOn)) <= 3,
        )
        .map((imported) => ({ manual, imported })),
    )
    .slice(0, 100);
  return (
    <section className="panel">
      <h2>Manual receipts also found in imports</h2>
      <p className="hint">
        Matching account and amount are suggestions. Confirm both records describe the same payment.
      </p>
      <ul className="bills-list">
        {pairs.map(({ manual, imported }) => (
          <li key={`${manual.id}:${imported.id}`} className="bill-row">
            <div>
              <strong>
                {manual.merchant} · {formatPence(Math.abs(manual.amountPence))}
              </strong>
              <p>
                Manual {manual.postedOn} · imported {imported.postedOn} · {imported.merchant}
              </p>
            </div>
            <AnimatedButton
              variant="outline"
              onClick={() => {
                setError('');
                setPair({ manualId: manual.id, importedId: imported.id });
              }}
            >
              This is the same payment
            </AnimatedButton>
          </li>
        ))}
      </ul>
      {!pairs.length && <p className="hint">No possible manual/import duplicates.</p>}
      {pair && (
        <Dialog
          open
          title="Merge the same payment"
          description="The imported record becomes the only Spending receipt. Its bank date and details are retained, and bill allocations move to it. The manual duplicate is removed."
          onClose={() => {
            if (!pending) setPair(null);
          }}
          className="bill-dialog"
        >
          <p>
            {data.evidence.find((e) => e.id === pair.manualId)?.merchant} · manual{' '}
            {data.evidence.find((e) => e.id === pair.manualId)?.postedOn} → imported{' '}
            {data.evidence.find((e) => e.id === pair.importedId)?.postedOn}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="income-actions">
            <AnimatedButton
              disabled={pending}
              onClick={() => {
                setPending(true);
                void billWrite('/merge-evidence', pair)
                  .then(onSaved)
                  .then(() => setPair(null))
                  .catch((e: unknown) =>
                    setError(e instanceof Error ? e.message : 'Could not merge.'),
                  )
                  .finally(() => setPending(false));
              }}
            >
              Confirm same payment
            </AnimatedButton>
            <AnimatedButton variant="ghost" disabled={pending} onClick={() => setPair(null)}>
              Keep separate
            </AnimatedButton>
          </div>
        </Dialog>
      )}
    </section>
  );
}

export function BillBulk({
  data,
  selected,
  options,
  onClose,
  onSaved,
}: Actions & { selected: Bill[]; options: BillOptions; onClose: () => void }) {
  const earliest = selected.reduce(
    (latest, b) =>
      [
        ...data.revisions.filter((r) => r.billId === b.id).map((r) => r.effectiveFrom),
        ...data.overrides.filter((o) => o.billId === b.id).map((o) => o.originalOn),
      ].reduce((day, d) => (d >= day ? addCalendarDays(d, 1) : day), latest),
    data.asOf,
  );
  const [date, setDate] = useState(earliest),
    [category, setCategory] = useState('keep'),
    [source, setSource] = useState('keep'),
    [essential, setEssential] = useState('keep');
  const [operation, setOperation] = useState('terms'),
    [pauseFrom, setPauseFrom] = useState(''),
    [pauseUntil, setPauseUntil] = useState(''),
    [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const patch = {
    ...(category !== 'keep' ? { categoryId: category || null } : {}),
    ...(source !== 'keep' ? { source: parseSource(source) } : {}),
    ...(essential !== 'keep' ? { essential: essential === 'yes' } : {}),
    ...(pauseFrom ? { pauseFrom, pauseUntil: pauseUntil || null } : {}),
  };
  return (
    <Dialog
      open
      title={`Change ${selected.length} selected bills`}
      description="Review the selected bills. The batch saves together; older payment history stays intact."
      onClose={onClose}
      className="bill-dialog"
    >
      <form
        className="income-form bills-form"
        onSubmit={(e) => {
          e.preventDefault();
          setPending(true);
          setError('');
          void billWrite('/bulk', {
            items: selected.map((b) => ({ id: b.id, version: b.version })),
            effectiveFrom: date,
            patch,
            ...(operation !== 'terms' ? { archived: operation === 'archive' } : {}),
          })
            .then(onSaved)
            .then(onClose)
            .catch((err: unknown) =>
              setError(err instanceof Error ? err.message : 'Could not save.'),
            )
            .finally(() => setPending(false));
        }}
      >
        <p>{selected.map((b) => b.name).join(', ')}</p>
        <fieldset disabled={pending}>
          <label>
            Action
            <select
              aria-label="Action"
              value={operation}
              onChange={(e) => setOperation(e.target.value)}
            >
              <option value="terms">Update future terms</option>
              <option value="archive">Archive selected</option>
              <option value="restore">Restore selected</option>
            </select>
          </label>
          {operation === 'terms' && (
            <>
              <label>
                Effective from
                <DateField
                  required
                  min={earliest}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label>
                Category
                <select
                  aria-label="Category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  <option value="keep">Keep each category</option>
                  <option value="">Uncategorised</option>
                  {options.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Payment source
                <select
                  aria-label="Payment source"
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                >
                  <option value="keep">Keep each source</option>
                  <option value="">Assign later</option>
                  {options.sources.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Priority
                <select
                  aria-label="Priority"
                  value={essential}
                  onChange={(e) => setEssential(e.target.value)}
                >
                  <option value="keep">Keep each priority</option>
                  <option value="yes">Essential</option>
                  <option value="no">Optional</option>
                </select>
              </label>
              <label>
                Pause from (optional)
                <DateField value={pauseFrom} onChange={(e) => setPauseFrom(e.target.value)} />
              </label>
              <label>
                Paused through
                <DateField value={pauseUntil} onChange={(e) => setPauseUntil(e.target.value)} />
              </label>
            </>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="income-actions">
          <AnimatedButton
            type="submit"
            disabled={pending || (operation === 'terms' && !Object.keys(patch).length)}
          >
            Apply reviewed changes
          </AnimatedButton>
          <AnimatedButton variant="ghost" disabled={pending} onClick={onClose}>
            Cancel
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}

export function ReserveContext({ row, options }: { row: BillOccurrence; options: BillOptions }) {
  if (row.config.frequency !== 'years') return null;
  const { monthlyPence: monthly, months } = billReserve(row, londonDate());
  return (
    <p className="hint">
      Annual reserve:{' '}
      {monthly == null
        ? 'amount unknown'
        : `${formatPence(monthly)}/month suggested over ${months} saving period(s)`}{' '}
      · {formatPence(row.config.reservePence)} explicitly earmarked.
      {row.config.reserveAccountId &&
        ` Context account: ${
          options.sources.find((s) => s.value === `account:${row.config.reserveAccountId}`)?.name ??
          'previous account'
        }.`}
      {row.config.goalId && (
        <>
          {' '}
          <Link to="/goals">Linked goal</Link>.
        </>
      )}{' '}
      This is a reserve estimate; account balance is not assumed to be earmarked and no transfer is
      made.
    </p>
  );
}
