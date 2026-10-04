import {
  formatPence,
  formatBps,
  parsePoundsToPence,
  parsePercentToBps,
  transferSchema,
  activityWarnings,
  isaTransferWarnings,
  contributionForTransfer,
  type ActivityResponse,
  type TransferInput,
  type BalanceSnapshot,
  type RateHistory,
} from '@finance/shared';
import { useRef, useState, type FormEvent } from 'react';
import { Dialog } from '../components/ui/dialog';
import { AnimatedButton } from '../components/animate-ui/button';
import { saveCheckpoint, saveRate, saveTransfer } from './api';

type Props = {
  data: ActivityResponse;
  accountId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
};
export function TransferForm({
  data,
  accountId,
  initial,
  onClose,
  onSaved,
}: Props & { initial: TransferInput | null }) {
  const id = useRef(initial?.id ?? crypto.randomUUID());
  const [from, setFrom] = useState(initial?.fromAccountId ?? accountId);
  const [to, setTo] = useState(initial?.toAccountId ?? '');
  const [amount, setAmount] = useState(initial ? formatPence(initial.amountPence) : '');
  const [sent, setSent] = useState(initial?.sentOn ?? data.asOf);
  const [received, setReceived] = useState(initial?.receivedOn ?? data.asOf);
  const [planned, setPlanned] = useState(initial?.isPlanned ?? false);
  const [isa, setIsa] = useState(initial?.isIsaTransfer ?? false);
  const [note, setNote] = useState(initial?.note ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const source = data.accounts.find((item) => item.id === from);
  const destination = data.accounts.find((item) => item.id === to);
  const formalEligible =
    source?.isIsa &&
    destination?.isIsa &&
    source.isaType !== 'lifetime' &&
    destination.isaType !== 'lifetime';
  const input = transferSchema.safeParse({
    id: id.current,
    fromAccountId: from,
    toAccountId: to,
    amountPence: parsePoundsToPence(amount),
    sentOn: sent,
    receivedOn: received,
    isPlanned: planned,
    isIsaTransfer: !!formalEligible && isa,
    note: note.trim() || null,
  });
  const transferWarnings = (includeAllowance: boolean) => input.success
    ? (
        [
          [source, false],
          [destination, true],
        ] as const
      ).flatMap(([account, incoming]) =>
        account
          ? activityWarnings(
              account,
              contributionForTransfer(
                input.data,
                account.id,
                incoming,
                incoming && account.isIsa && !input.data.isIsaTransfer,
                account
              ),
              data.asOf,
              includeAllowance ? { ...data, entries: [
                ...data.entries.filter((entry) => entry.transferId !== input.data.id),
                ...(incoming && source ? [{
                  ...contributionForTransfer(input.data, source.id, false, false, source),
                  id: 'preview:transfer-out', userId: source.userId, isPlanned: false,
                }] : []),
              ] } : undefined
            ).map((warning) => account.name + ': ' + warning)
          : []
      ).concat(isaTransferWarnings(input.data, data.accounts, data.dateOfBirth ?? null))
    : [];
  const dateWarnings = transferWarnings(true);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!input.success) {
      setError(input.error.issues[0]?.message ?? 'Check the transfer.');
      return;
    }
    const blockingWarnings = transferWarnings(false);
    if (blockingWarnings.length) {
      setError(blockingWarnings[0]!);
      return;
    }
    setPending(true);
    try {
      await saveTransfer(input.data, initial != null);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the transfer.');
    } finally {
      setPending(false);
    }
  }
  const options = data.accounts
    .filter((item) => !item.archivedAt)
    .map((item) => (
      <option key={item.id} value={item.id}>
        {data.providers.find((bank) => bank.id === item.providerId)?.name} · {item.name}
      </option>
    ));
  return (
    <Dialog
      open
      onClose={onClose}
      title={initial ? 'Edit transfer' : 'Move money between accounts'}
      description="Both sides are linked and saved together. Transfers do not count as new savings."
      drawer
      testId="transfer-form"
    >
      <form className="activity-form" onSubmit={submit}>
        {dateWarnings.map((warning) => (
          <p className="entry-warning" role="status" key={warning}>
            {warning}
          </p>
        ))}
        <label>
          From account
          <select value={from} onChange={(event) => setFrom(event.target.value)} required>
            <option value="">Choose an account</option>
            {options}
          </select>
        </label>
        <label>
          To account
          <select value={to} onChange={(event) => setTo(event.target.value)} required>
            <option value="">Choose an account</option>
            {options}
          </select>
        </label>
        <label>
          Transfer amount (£)
          <input
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            inputMode="decimal"
            required
          />
        </label>
        <div className="form-pair">
          <label>
            Sent date
            <input
              type="date"
              value={sent}
              onChange={(event) => {
                setSent(event.target.value);
                if (event.target.value > received) setReceived(event.target.value);
                if (event.target.value > data.asOf) setPlanned(true);
              }}
              required
            />
          </label>
          <label>
            Received date
            <input
              type="date"
              value={received}
              onChange={(event) => {
                setReceived(event.target.value);
                if (event.target.value > data.asOf) setPlanned(true);
              }}
              required
            />
          </label>
        </div>
        <p className="hint">
          Separate dates keep money in transit out of account balances until it arrives.
        </p>
        {formalEligible && (
          <label className="check">
            <input
              type="checkbox"
              checked={isa}
              onChange={(event) => setIsa(event.target.checked)}
            />
            Formal provider-to-provider ISA transfer
          </label>
        )}
        {destination?.isIsa && !(formalEligible && isa) && (
          <p className="entry-warning">
            The receiving payment is a new ISA subscription. A personal transfer is different from a
            formal ISA transfer.
          </p>
        )}
        {formalEligible && isa && (
          <p className="hint">
            This preserves overall recorded ISA allowance. Subscriptions remain attributed to the
            original account; review provider-confirmed flexible replacement rights after a
            transfer.
          </p>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={planned}
            onChange={(event) => setPlanned(event.target.checked)}
          />
          Planned transfer
        </label>
        <label>
          Transfer notes
          <textarea
            rows={3}
            maxLength={2000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <AnimatedButton type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save transfer'}
        </AnimatedButton>
      </form>
    </Dialog>
  );
}

export function CheckpointForm({
  data,
  accountId,
  initial,
  onClose,
  onSaved,
}: Props & { initial: BalanceSnapshot | null }) {
  const [account, setAccount] = useState(initial?.accountId ?? accountId);
  const [date, setDate] = useState(initial?.recordedOn ?? data.asOf);
  const [balance, setBalance] = useState(initial ? formatPence(initial.balancePence) : '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const existing = data.snapshots.find(
    (item) => item.accountId === account && item.recordedOn === date
  );
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const amount = parsePoundsToPence(balance);
    if (amount == null) {
      setError('Enter a balance such as 1,250.00.');
      return;
    }
    setPending(true);
    try {
      await saveCheckpoint({
        accountId: account,
        balancePence: amount,
        recordedOn: date,
        note: note.trim() || null,
      });
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the balance.');
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Statement balance"
      description="Record the closing balance shown by your bank, including all activity on that date."
      drawer
      testId="checkpoint-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <label>
          Account
          <select
            value={account}
            onChange={(event) => setAccount(event.target.value)}
            disabled={!!initial}
            required
          >
            <option value="">Choose an account</option>
            {data.accounts
              .filter((item) => !item.archivedAt)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Closing balance (£)
          <input
            inputMode="decimal"
            value={balance}
            onChange={(event) => setBalance(event.target.value)}
            required
          />
        </label>
        <label>
          Statement date
          <input
            type="date"
            value={date}
            disabled={!!initial}
            max={data.asOf}
            onChange={(event) => setDate(event.target.value)}
            required
          />
        </label>
        <p className="hint">
          To change a statement's date, remove the incorrect checkpoint and record it again on the
          correct day. An opening balance can be recorded on the day before the account opened.
        </p>
        {existing && (
          <p className="entry-warning">
            This replaces the existing {formatPence(existing.balancePence)} balance for {date}.
          </p>
        )}
        <label>
          Statement note
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            maxLength={2000}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <AnimatedButton type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save statement balance'}
        </AnimatedButton>
      </form>
    </Dialog>
  );
}

export function RateForm({
  data,
  accountId,
  initial,
  onClose,
  onSaved,
}: Props & { initial: RateHistory | null }) {
  const [account, setAccount] = useState(initial?.accountId ?? accountId);
  const [rate, setRate] = useState(initial ? formatBps(initial.aerBps).replace('%', '') : '');
  const [date, setDate] = useState(initial?.effectiveFrom ?? data.asOf);
  const [bonus, setBonus] = useState(initial?.isBonus ?? false);
  const [ends, setEnds] = useState(initial?.bonusEndsOn ?? '');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const aer = parsePercentToBps(rate);
    if (aer == null || (bonus && (!ends || ends < date))) {
      setError('Enter a valid AER and an end date on or after the start for a bonus rate.');
      return;
    }
    setPending(true);
    try {
      await saveRate(
        {
          accountId: account,
          aerBps: aer,
          effectiveFrom: date,
          isBonus: bonus,
          bonusEndsOn: bonus ? ends : null,
        },
        initial?.id
      );
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the rate.');
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={initial ? 'Edit interest rate' : 'Record an interest rate'}
      description="Keep the effective date and bonus terms, so rate history stays accurate."
      drawer
      testId="rate-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <label>
          Account
          <select value={account} onChange={(event) => setAccount(event.target.value)} required>
            <option value="">Choose an account</option>
            {data.accounts
              .filter((item) => !item.archivedAt)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          AER (%)
          <input
            inputMode="decimal"
            value={rate}
            onChange={(event) => setRate(event.target.value)}
            placeholder="5.25"
            required
          />
        </label>
        <label>
          Effective date
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            required
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={bonus}
            onChange={(event) => setBonus(event.target.checked)}
          />
          Bonus rate
        </label>
        {bonus && (
          <label>
            Bonus ends
            <input
              type="date"
              value={ends}
              min={date}
              onChange={(event) => setEnds(event.target.value)}
              required
            />
          </label>
        )}
        <p className="hint">
          AER supports estimates. Record interest actually paid as a payment to include it in
          realised interest totals.
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <AnimatedButton type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save interest rate'}
        </AnimatedButton>
      </form>
    </Dialog>
  );
}
