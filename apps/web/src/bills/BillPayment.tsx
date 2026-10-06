import { useState, type FormEvent } from 'react';
import {
  billMatches,
  formatPence,
  type Bill,
  type BillOccurrence,
  type BillsWorkspace,
} from '@finance/shared';
import { Dialog } from '../components/ui/dialog';
import { UnitField } from '../components/ui/UnitField';
import { DateField } from '../components/date-field/DateField';
import { AnimatedButton } from '../components/animate-ui/button';
import { amount, parseSource, pounds, sourceValue, type BillOptions } from './BillForm';
import { billWrite } from './api';
import { BillAmountTools } from './BillAmountTools';

export function BillPayment({
  row,
  bill,
  data,
  options,
  initialEvidenceId,
  onClose,
  onSaved,
}: {
  row: BillOccurrence;
  bill: Bill;
  data: BillsWorkspace;
  options: BillOptions;
  initialEvidenceId?: string | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const matches = billMatches(row, bill, data.evidence, data.allocations);
  const initial = data.evidence.find((e) => e.id === initialEvidenceId);
  const availablePence = initial
    ? Math.max(
        0,
        Math.abs(initial.amountPence) -
          data.allocations
            .filter((a) =>
              initial.kind === 'account'
                ? a.transactionId === initial.id
                : a.creditEntryId === initial.id,
            )
            .reduce((total, a) => total + a.amountPence, 0),
      )
    : row.remainingPence ?? row.amountPence;
  const [kind, setKind] = useState<'payment' | 'refund' | 'reimbursement'>('payment');
  const [value, setValue] = useState(pounds(availablePence)),
    [date, setDate] = useState(initial?.postedOn ?? row.dueOn);
  const [source, setSource] = useState(
      initial ? `${initial.kind}:${initial.sourceId}` : sourceValue(row.config.source),
    ),
    [evidence, setEvidence] = useState(initial?.id ?? '');
  const [full, setFull] = useState(true),
    [requestId] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const available = data.evidence.filter(
    (e) =>
      (kind === 'payment' ? e.eligible && e.amountPence > 0 : e.amountPence < 0) &&
      (!source || `${e.kind}:${e.sourceId}` === source),
  );
  function choose(id: string) {
    setEvidence(id);
    const e = data.evidence.find((r) => r.id === id);
    if (e) {
      setSource(`${e.kind}:${e.sourceId}`);
      setDate(e.postedOn);
      const used = data.allocations
        .filter((a) => (e.kind === 'account' ? a.transactionId === e.id : a.creditEntryId === e.id))
        .reduce((s, a) => s + a.amountPence, 0);
      setValue(pounds(Math.max(0, Math.abs(e.amountPence) - used)));
    } else setDate(kind === 'payment' ? row.dueOn : data.asOf);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const selected = parseSource(source);
      if (!selected) throw Error('Choose the account or card actually used.');
      const pence = amount(value);
      if (!pence) throw Error('Enter the actual positive amount.');
      await billWrite(`/occurrences/${encodeURIComponent(row.id)}/pay`, {
        requestId,
        kind,
        amountPence: pence,
        paidOn: date,
        source: selected,
        evidenceId: evidence || null,
        fullSettlement: kind === 'payment' && full,
      });
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record payment.');
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      title={`Record payment · ${bill.name}`}
      description={`Collection expected ${row.dueOn}. Confirm what actually happened.`}
      onClose={onClose}
      className="bill-dialog"
      testId="bill-payment"
    >
      <form className="income-form bills-form" onSubmit={(e) => void submit(e)}>
        <fieldset disabled={pending}>
          <label>
            Record
            <select
              aria-label="Record"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as typeof kind);
                setEvidence('');
                setDate(e.target.value === 'payment' ? row.dueOn : data.asOf);
              }}
            >
              <option value="payment">Bill payment</option>
              <option value="refund">Refund / credit received</option>
              <option value="reimbursement">Shared-cost reimbursement received</option>
            </select>
          </label>
          {!!matches.length && kind === 'payment' && (
            <div className="bill-preview">
              <strong>
                {matches.length === 1
                  ? 'Possible matching receipt'
                  : 'Several possible receipts — choose carefully'}
              </strong>
              {matches.map((m) => (
                <AnimatedButton
                  key={m.evidence.id}
                  variant="outline"
                  onClick={() => choose(m.evidence.id)}
                >
                  {m.evidence.postedOn} · {formatPence(m.availablePence)} ·{' '}
                  {m.exactAmount ? 'Same amount' : 'Variable amount'}
                </AnimatedButton>
              ))}
              <p className="hint">
                Merchant, source and date window match. This is a suggestion, not confirmation.
              </p>
            </div>
          )}
          <label>
            Actual account or card
            <select
              aria-label="Actual account or card"
              required
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setEvidence('');
                setDate(kind === 'payment' ? row.dueOn : data.asOf);
              }}
            >
              <option value="">Choose payment source</option>
              {options.sources
                .filter((s) => kind !== 'reimbursement' || s.value.startsWith('account:'))
                .map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Receipt
            <select aria-label="Receipt" value={evidence} onChange={(e) => choose(e.target.value)}>
              <option value="">Create a manual receipt</option>
              {available.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.postedOn} · {e.merchant} · {formatPence(Math.abs(e.amountPence))}
                </option>
              ))}
            </select>
          </label>
          <label>
            Amount allocated to this bill
            <UnitField unit="£" value={value} onChange={setValue} />
          </label>
          <label>
            Actually paid / received on
            <DateField
              required
              disabled={!!evidence}
              value={date}
              max={data.asOf}
              onChange={(e) => setDate(e.target.value)}
            />
            <span className="hint">
              {kind === 'payment'
                ? 'Defaults to the collection date.'
                : 'Defaults to today for this receipt.'}{' '}
              Change it if payment arrived on another day.
              {date > data.asOf &&
                ' This date is in the future: record a receipt only after payment actually happens.'}
            </span>
          </label>
          {kind === 'payment' && (
            <label className="bills-check">
              <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
              This fully settles this occurrence, even if the amount differs
            </label>
          )}
          <p className="hint">
            {evidence
              ? 'Links existing evidence. No second expense is created. You may allocate part of a receipt to this bill.'
              : source.startsWith('card:')
              ? 'Creates a posted card purchase or refund and updates tracked card debt. No bank payment is sent.'
              : 'Creates a Spending receipt only. Account balance statements are unchanged; reconcile balances through Activity if needed.'}
          </p>
          {kind !== 'payment' && (
            <p className="hint">
              Refunds and reimbursements are recorded separately. They do not automatically reopen a
              settled bill or reduce an expected future charge.
            </p>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="income-actions">
          <AnimatedButton type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Confirm receipt'}
          </AnimatedButton>
          <AnimatedButton variant="ghost" disabled={pending} onClick={onClose}>
            Cancel
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}

export function BillOccurrenceEditor({
  row,
  savedNote,
  onClose,
  onSaved,
}: {
  row: BillOccurrence;
  savedNote: string | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [date, setDate] = useState(row.dueOn),
    [price, setPrice] = useState(pounds(row.amountPence));
  const [state, setState] = useState<'normal' | 'skipped' | 'waived' | 'failed' | 'unpaid'>(
    ['skipped', 'waived', 'failed', 'unpaid'].includes(row.status)
      ? (row.status as 'skipped' | 'waived' | 'failed' | 'unpaid')
      : 'normal',
  );
  const [full, setFull] = useState(row.status === 'paid'),
    [note, setNote] = useState(savedNote ?? ''),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  return (
    <Dialog
      open
      title="Edit this occurrence"
      description={`Original scheduled date: ${row.originalOn}. Other months stay unchanged.`}
      onClose={onClose}
      className="bill-dialog"
    >
      <form
        className="income-form bills-form"
        onSubmit={(e) => {
          e.preventDefault();
          setPending(true);
          setError('');
          void (async () => {
            try {
              await billWrite(
                `/occurrences/${encodeURIComponent(row.id)}`,
                {
                  dueOn: date,
                  amountPence: amount(price),
                  disposition: state,
                  settled: full,
                  note: note || null,
                },
                'PUT',
              );
              await onSaved();
              onClose();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not save.');
            } finally {
              setPending(false);
            }
          })();
        }}
      >
        <fieldset disabled={pending}>
          <label>
            Expected date
            <DateField required value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            Final invoice / expected amount
            <UnitField unit="£" value={price} onChange={setPrice} />
          </label>
          <BillAmountTools
            values={() => [amount(price)]}
            onApply={(values) => setPrice(pounds(values[0]))}
          />
          <label>
            Collection state
            <select
              aria-label="Collection state"
              value={state}
              onChange={(e) => setState(e.target.value as typeof state)}
            >
              {['normal', 'skipped', 'waived', 'failed', 'unpaid'].map((s) => (
                <option key={s} value={s}>
                  {s === 'unpaid' ? 'Confirmed unpaid' : s}
                </option>
              ))}
            </select>
          </label>
          <label className="bills-check">
            <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
            Existing receipts fully settle this occurrence
          </label>
          <p className="hint">
            This cannot mark a bill paid without payment evidence. Clear it to reopen an amount
            difference after a correction.
          </p>
          <label>
            Note
            <textarea value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="income-actions">
          <AnimatedButton type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save occurrence'}
          </AnimatedButton>
          <AnimatedButton variant="ghost" onClick={onClose}>
            Cancel
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}
