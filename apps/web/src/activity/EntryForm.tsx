import {
  activityEntrySchema,
  activityWarnings,
  calendarDateSchema,
  formatPence,
  parsePoundsToPence,
  ukTaxYear,
  plannedLifetimeIsaBonus,
  lifetimeIsaEligibility,
  isaTaxYears,
  type ActivityKind,
  type ActivityResponse,
  type Contribution,
} from '@finance/shared';
import { useRef, useState, type FormEvent } from 'react';
import { DateField } from '../components/date-field/DateField';
import { Dialog } from '../components/ui/dialog';
import { UnitField } from '../components/ui/UnitField';
import { poundsField } from '../components/ui/unit-field';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';
import { editEntry, saveEntries } from './api';

export function EntryForm({
  data,
  accountId,
  entry,
  duplicate,
  draft,
  onClose,
  onSaved,
}: {
  data: ActivityResponse;
  accountId: string;
  entry: Contribution | null;
  duplicate?: boolean;
  draft?: { accountId: string; contributedOn: string; amountPence: number | null };
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const id = useRef(crypto.randomUUID());
  const bonusId = useRef(crypto.randomUUID());
  const [createBonus, setCreateBonus] = useState(false);
  const [bonusTaxYear, setBonusTaxYear] = useState(entry?.bonusForTaxYear ?? entry?.taxYear ?? ukTaxYear(data.asOf));
  const [account, setAccount] = useState(entry?.accountId ?? draft?.accountId ?? accountId);
  const [kind, setKind] = useState<ActivityKind>(entry?.kind ?? 'deposit');
  const [amount, setAmount] = useState(
    entry
      ? poundsField(entry.kind === 'adjustment' ? entry.amountPence : Math.abs(entry.amountPence))
      : draft?.amountPence != null
        ? poundsField(draft.amountPence)
        : ''
  );
  const [date, setDate] = useState(
    duplicate ? data.asOf : (entry?.contributedOn ?? draft?.contributedOn ?? data.asOf)
  );
  const [note, setNote] = useState(entry?.note ?? '');
  const chosen = data.accounts.find((item) => item.id === account);
  const initialTreatment = entry?.isaTreatment ?? (chosen?.isIsa ? 'subscription' : 'none');
  const [treatment, setTreatment] = useState(initialTreatment);
  const [apply, setApply] = useState(entry?.affectsBalance ?? true);
  const [planned, setPlanned] = useState(
    entry?.isPlanned ?? (draft != null && draft.contributedOn > data.asOf)
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const monthDeposits = data.entries
    .filter(
      (item) =>
        item.id !== entry?.id &&
        item.accountId === account &&
        !item.isPlanned &&
        (item.kind === 'deposit' || item.kind === 'transfer_in') &&
        item.contributedOn.slice(0, 7) === date.slice(0, 7)
    )
    .reduce((sum, item) => sum + Math.max(0, item.amountPence), 0);
  const pence = parsePoundsToPence(amount);
  const effectiveTreatment =
    !chosen?.isIsa || !['deposit', 'withdrawal'].includes(kind) ? 'none' : treatment;
  const candidate = activityEntrySchema.safeParse({
    accountId: account,
    kind,
    amountPence: pence == null ? null : ['withdrawal', 'fee'].includes(kind) ? -pence : pence,
    contributedOn: date,
    taxYear: calendarDateSchema.safeParse(date).success ? ukTaxYear(date) : '',
    isaTreatment: effectiveTreatment,
    isIsaSubscription: effectiveTreatment === 'subscription',
    affectsBalance: kind === 'government_bonus' ? true : apply,
    bonusForTaxYear: kind === 'government_bonus' ? bonusTaxYear : null,
    isPlanned: planned,
    transferId: null,
    note: note.trim() || null,
  });
  const warnings =
    chosen && candidate.success ? activityWarnings(chosen, candidate.data, data.asOf, {
      ...data, ...(!duplicate && entry ? { excludeId: entry.id } : {}),
    }) : [];
  const bonus = candidate.success && chosen && (!entry || duplicate) ? plannedLifetimeIsaBonus(data, {
    ...candidate.data, id: id.current, userId: chosen.userId,
  }) : null;
  const ageWarning = chosen?.isaType === 'lifetime' && kind === 'deposit' && effectiveTreatment === 'subscription' &&
    calendarDateSchema.safeParse(date).success && lifetimeIsaEligibility(data.dateOfBirth ?? null, date).canContribute === false;
  const existingDuplicate =
    !entry &&
    data.entries.some(
      (item) =>
        !item.isPlanned &&
        item.accountId === account &&
        item.contributedOn === date &&
        item.amountPence ===
          (pence == null ? null : ['withdrawal', 'fee'].includes(kind) ? -pence : pence) &&
        item.kind === kind
    );
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (pence == null || (kind !== 'adjustment' && pence <= 0)) {
      setError('Enter a positive amount, like 250.00. Adjustments may be negative.');
      return;
    }
    const parsed = candidate;
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the entry.');
      return;
    }
    if (!chosen) {
      setError('Choose an account.');
      return;
    }
    const warnings = activityWarnings(chosen, parsed.data, data.asOf);
    if (warnings.length) {
      setError(warnings[0]!);
      return;
    }
    setPending(true);
    try {
      if (entry && !duplicate) await editEntry(entry.id, parsed.data);
      else await saveEntries([{ id: id.current, entry: parsed.data }, ...(createBonus && bonus ? [{ id: bonusId.current, entry: bonus }] : [])]);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this payment.');
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={entry && !duplicate ? 'Edit payment' : 'Record a payment'}
      description="Give every movement its real date and a clear purpose."
      drawer
      testId="entry-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <label>
          Account
          <select
            aria-label="Account"
            value={account}
            onChange={(event) => {
              setAccount(event.target.value);
              const next = data.accounts.find((item) => item.id === event.target.value);
              if (kind === 'government_bonus' && next?.isaType !== 'lifetime') setKind('deposit');
              setTreatment(next?.isIsa && kind === 'deposit' ? 'subscription' : 'none');
            }}
            required
          >
            <option value="">Choose an account</option>
            {data.accounts
              .filter((item) => !item.archivedAt)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {data.providers.find((bank) => bank.id === item.providerId)?.name} · {item.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Payment type
          <select
            value={kind}
            onChange={(event) => {
              const next = event.target.value as ActivityKind;
              setKind(next);
              setTreatment(
                chosen?.isIsa && next === 'deposit'
                  ? 'subscription'
                  : chosen?.isFlexibleIsa && chosen.isaType !== 'lifetime' && next === 'withdrawal'
                    ? 'flexible_withdrawal'
                    : 'none'
              );
            }}
          >
            <option value="deposit">Deposit</option>
            <option value="withdrawal">Withdrawal</option>
            <option value="interest">Interest paid</option>
            {chosen?.isaType === 'lifetime' && <option value="government_bonus">Government bonus</option>}
            <option value="fee">Fee or charge</option>
            <option value="adjustment">Balance adjustment</option>
          </select>
        </label>
        <div className="form-pair">
          <label>
            Amount
            <UnitField
              unit="£"
              value={amount}
              onChange={setAmount}
              placeholder="250.00"
              required
              autoComplete="off"
            />
          </label>
          <label>
            Payment date
            <DateField
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                if (event.target.value > data.asOf) setPlanned(true);
              }}
              required
            />
          </label>
        </div>
        {kind === 'government_bonus' && <label>Bonus for contribution tax year
          <select value={bonusTaxYear} onChange={(event) => setBonusTaxYear(event.target.value)}>
            {isaTaxYears(data.accounts.map((a) => a.openedOn), data.asOf, data.entries.map((e) => e.contributedOn)).map((year) => <option key={year} value={year}>{year}</option>)}
          </select><span className="hint">Choose the year the contribution was made, even if the bonus arrives after 5 April. This bonus never uses ISA allowance.</span>
        </label>}
        {bonus && <div className="lisa-bonus-offer" data-testid="lisa-bonus-offer">
          <label className="check"><input type="checkbox" checked={createBonus} onChange={(event) => setCreateBonus(event.target.checked)} />Create planned government bonus</label>
          <p className="hint">{formatPence(bonus.amountPence)} expected around {bonus.contributedOn}, about four weeks later. The date is an estimate; edit it or mark it paid when your provider credits it.</p>
        </div>}
        {ageWarning && <p className="entry-warning">This payment is outside the eligible age range. New contributions stop on your 50th birthday and earn no bonus. You can still record actual history.</p>}
        <div className="entry-context">
          <span>UK tax year</span>
          <strong>{calendarDateSchema.safeParse(date).success ? ukTaxYear(date) : '—'}</strong>
        </div>
        {chosen?.isIsa && ['deposit', 'withdrawal'].includes(kind) && (
          <label>
            ISA treatment
            <select
              value={effectiveTreatment}
              onChange={(event) => setTreatment(event.target.value as typeof treatment)}
            >
              {kind === 'deposit' && <option value="subscription">New ISA subscription</option>}
              <option value="none">Does not use ISA allowance</option>
              {chosen.isFlexibleIsa && chosen.isaType !== 'lifetime' && (
                <option
                  value={kind === 'withdrawal' ? 'flexible_withdrawal' : 'flexible_replacement'}
                >
                  {kind === 'withdrawal'
                    ? 'Flexible ISA withdrawal'
                    : 'Replace a flexible ISA withdrawal'}
                </option>
              )}
            </select>
            <span className="hint">
              Formal ISA transfers use the transfer form. Flexible replacements must return to this
              account in the same tax year.
            </span>
          </label>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={planned}
            onChange={(event) => setPlanned(event.target.checked)}
          />
          Planned payment
        </label>
        <p className="hint">
          Plans stay out of balances, funding totals, and ISA allowance until you mark them
          received.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={kind === 'government_bonus' || apply}
            disabled={kind === 'government_bonus'}
            onChange={(event) => setApply(event.target.checked)}
          />
          Apply to calculated balance
        </label>
        <p className="hint">
          Statement balances are closing checkpoints. This changes calculated balances only after
          the most recent checkpoint; entries already covered by a statement are not counted twice.
        </p>
        {chosen?.type === 'regular_saver' &&
          chosen.monthlyLimitPence != null &&
          kind === 'deposit' && (
            <div
              className={`entry-context ${pence != null && monthDeposits + pence > chosen.monthlyLimitPence ? 'entry-warning' : ''}`}
            >
              <span>
                This month recorded {formatPence(monthDeposits)} · limit{' '}
                {formatPence(chosen.monthlyLimitPence)}
              </span>
              <strong>
                {formatPence(Math.max(0, chosen.monthlyLimitPence - monthDeposits))} left
              </strong>
            </div>
          )}
        {existingDuplicate && (
          <p className="entry-warning" role="status">
            A matching payment already exists. Check that this is a separate deposit before saving.
          </p>
        )}
        <label>
          Notes
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
            placeholder="Payday top-up, reference, or anything useful…"
            rows={3}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {warnings.map((warning) => (
          <p key={warning} className="entry-warning" role="status">
            {warning}
          </p>
        ))}
        <div className="form-actions">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <AnimatedButton type="submit" disabled={pending}>
            {pending ? 'Saving…' : entry && !duplicate ? 'Save payment' : 'Record payment'}
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}
