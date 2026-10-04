import { useRef, useState, type FormEvent } from 'react';
import {
  creditCardCreateSchema,
  creditEntryInputSchema,
  creditStatementInputSchema,
  creditTransferSchema,
  formatBps,
  formatPence,
  parsePercentToBps,
  parsePoundsToPence,
  suggestedDueDate,
  suggestedStatementDate,
  type CreditCard,
  type CreditCardInput,
  type CreditEntry,
  type CreditEntryInput,
  type CreditOverview,
  type CreditStatement,
  type CreditTransferInput,
} from '@finance/shared';
import { Dialog } from '../components/ui/dialog';
import { Button } from '../components/ui/button';
import { AnimatedButton } from '../components/animate-ui/button';
import { BankPicker, CUSTOM_PROVIDER } from '../providers/BankPicker';
import { providerOptionForKey, providerOptions } from '../providers/options';
import {
  editCreditEntry,
  saveCard,
  saveCreditEntries,
  saveCreditTransfer,
  saveStatement,
} from './api';
import { previewCreditImport } from './csv';
type Callbacks = { onClose: () => void; onSaved: () => Promise<void> };
const pounds = (value: number | null | undefined) => (value == null ? '' : formatPence(value));
const percent = (value: number | null | undefined) =>
  value == null ? '' : (value / 100).toFixed(2);
function failure(cause: unknown) {
  return cause instanceof Error ? cause.message : 'Could not save. Please try again.';
}
function FormActions({
  pending,
  label,
  onClose,
}: {
  pending: boolean;
  label: string;
  onClose: () => void;
}) {
  return (
    <div className="dialog-actions">
      <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
        Cancel
      </Button>
      <AnimatedButton type="submit" disabled={pending}>
        {pending ? 'Saving…' : label}
      </AnimatedButton>
    </div>
  );
}
export function CardForm({
  data,
  initial,
  onClose,
  onSaved,
}: Callbacks & { data: CreditOverview; initial: CreditCard | null }) {
  const id = useRef(initial?.id ?? crypto.randomUUID());
  const [draft, setDraft] = useState<CreditCardInput>(
    initial ?? {
      name: '',
      issuer: '',
      colour: '#386b52',
      network: 'visa',
      lastFour: null,
      creditLimitPence: 0,
      openedOn: data.asOf,
      openingRecordedOn: data.asOf,
      openingBalancePence: 0,
      openingBalanceTiming: 'start_of_day',
      purchaseAprBps: 0,
      balanceTransferAprBps: null,
      purchasePromoAprBps: null,
      purchasePromoEndsOn: null,
      transferPromoAprBps: null,
      transferPromoEndsOn: null,
      statementDay: null,
      paymentDueDays: 25,
      directDebit: 'none',
      directDebitAmountPence: null,
      status: 'active',
      notes: null,
      archivedAt: null,
    }
  );
  const options = providerOptions(data.providers);
  const [issuerKey, setIssuerKey] = useState<string | null>(
    initial
      ? (options.find((option) => option.name === initial.issuer)?.key ?? CUSTOM_PROVIDER)
      : null
  );
  const [money, setMoney] = useState({
    limit: pounds(initial?.creditLimitPence),
    opening: pounds(initial?.openingBalancePence ?? 0),
    debit: pounds(initial?.directDebitAmountPence),
  });
  const [rates, setRates] = useState({
    purchase: percent(initial?.purchaseAprBps),
    transfer: percent(initial?.balanceTransferAprBps),
    purchasePromo: percent(initial?.purchasePromoAprBps),
    transferPromo: percent(initial?.transferPromoAprBps),
  });
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const change = <K extends keyof CreditCardInput>(key: K, value: CreditCardInput[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!issuerKey) {
      setError('Choose a card issuer.');
      return;
    }
    const parsed = creditCardCreateSchema.safeParse({
      ...draft,
      creditLimitPence: parsePoundsToPence(money.limit),
      openingBalancePence: parsePoundsToPence(money.opening),
      directDebitAmountPence:
        draft.directDebit === 'fixed' ? parsePoundsToPence(money.debit) : null,
      purchaseAprBps: parsePercentToBps(rates.purchase),
      balanceTransferAprBps: rates.transfer ? parsePercentToBps(rates.transfer) : null,
      purchasePromoAprBps: rates.purchasePromo ? parsePercentToBps(rates.purchasePromo) : null,
      transferPromoAprBps: rates.transferPromo ? parsePercentToBps(rates.transferPromo) : null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the card details.');
      return;
    }
    setPending(true);
    try {
      await saveCard(id.current, parsed.data, !!initial);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={initial ? 'Edit credit card' : 'Add a credit card'}
      description="Keep its debt, credit limit and payment cycle in one place."
      drawer
      testId="credit-card-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <BankPicker
          options={options}
          selectedKey={issuerKey}
          disabled={pending}
          onSelect={(key) => {
            setIssuerKey(key);
            const issuer = providerOptionForKey(options, key);
            if (issuer)
              setDraft((row) => ({
                ...row,
                issuer: issuer.name,
                colour: issuer.colour,
                network: issuer.name === 'American Express' ? 'amex' : row.network,
                name: row.name || `${issuer.name} credit card`,
              }));
          }}
        />
        {issuerKey === CUSTOM_PROVIDER && (
          <label>
            Card issuer
            <input
              value={draft.issuer}
              maxLength={120}
              onChange={(event) => change('issuer', event.target.value)}
              required
            />
          </label>
        )}
        <label>
          Card name
          <input
            value={draft.name}
            maxLength={120}
            onChange={(event) => change('name', event.target.value)}
            placeholder="Everyday spending"
            required
          />
        </label>
        <div className="form-pair">
          <label>
            Card network
            <select
              value={draft.network}
              onChange={(event) =>
                change('network', event.target.value as CreditCardInput['network'])
              }
            >
              <option value="visa">Visa</option>
              <option value="mastercard">Mastercard</option>
              <option value="amex">American Express</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            Last four digits (optional)
            <input
              value={draft.lastFour ?? ''}
              inputMode="numeric"
              maxLength={4}
              pattern="[0-9]{4}"
              onChange={(event) => change('lastFour', event.target.value || null)}
            />
          </label>
        </div>
        <label>
          Credit limit (£)
          <input
            value={money.limit}
            inputMode="decimal"
            onChange={(event) => setMoney((row) => ({ ...row, limit: event.target.value }))}
            required
          />
        </label>
        <div className="form-pair">
          <label>
            Card opened
            <input
              type="date"
              value={draft.openedOn}
              max={data.asOf}
              onChange={(event) => {
                change('openedOn', event.target.value);
                if (event.target.value > draft.openingRecordedOn)
                  change('openingRecordedOn', event.target.value);
              }}
              required
            />
          </label>
          <label>
            Opening balance date
            <input
              type="date"
              value={draft.openingRecordedOn}
              min={draft.openedOn}
              max={data.asOf}
              onChange={(event) => change('openingRecordedOn', event.target.value)}
              required
            />
          </label>
        </div>
        <label>
          Opening amount owed (£)
          <input
            value={money.opening}
            inputMode="decimal"
            onChange={(event) => setMoney((row) => ({ ...row, opening: event.target.value }))}
            required
          />
          <span className="hint">Enter a negative amount for a credit balance.</span>
        </label>
        <label>
          Opening balance covers
          <select
            value={draft.openingBalanceTiming}
            onChange={(event) =>
              change(
                'openingBalanceTiming',
                event.target.value as CreditCardInput['openingBalanceTiming']
              )
            }
          >
            <option value="start_of_day">Start of day — add movements on this date</option>
            <option value="closing">Closing balance — includes movements on this date</option>
          </select>
          <span className="hint">
            Choose start of day for a fresh card. Choose closing for a bank-confirmed end-of-day
            balance.
          </span>
        </label>
        <div className="form-pair">
          <label>
            Purchase APR (%)
            <input
              value={rates.purchase}
              inputMode="decimal"
              onChange={(event) => setRates((row) => ({ ...row, purchase: event.target.value }))}
              required
            />
          </label>
          <label>
            Balance transfer APR (%)
            <input
              value={rates.transfer}
              inputMode="decimal"
              onChange={(event) => setRates((row) => ({ ...row, transfer: event.target.value }))}
              placeholder="Optional"
            />
          </label>
        </div>
        <details className="credit-details">
          <summary>Promotional rates & payment schedule</summary>
          <div className="activity-form">
            <div className="form-pair">
              <label>
                Purchase promo APR (%)
                <input
                  value={rates.purchasePromo}
                  inputMode="decimal"
                  onChange={(event) =>
                    setRates((row) => ({ ...row, purchasePromo: event.target.value }))
                  }
                />
              </label>
              <label>
                Purchase promo ends
                <input
                  type="date"
                  value={draft.purchasePromoEndsOn ?? ''}
                  onChange={(event) => change('purchasePromoEndsOn', event.target.value || null)}
                />
              </label>
            </div>
            <div className="form-pair">
              <label>
                Transfer promo APR (%)
                <input
                  value={rates.transferPromo}
                  inputMode="decimal"
                  onChange={(event) =>
                    setRates((row) => ({ ...row, transferPromo: event.target.value }))
                  }
                />
              </label>
              <label>
                Transfer promo ends
                <input
                  type="date"
                  value={draft.transferPromoEndsOn ?? ''}
                  onChange={(event) => change('transferPromoEndsOn', event.target.value || null)}
                />
              </label>
            </div>
            <div className="form-pair">
              <label>
                Statement day (optional)
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={draft.statementDay ?? ''}
                  onChange={(event) =>
                    change('statementDay', event.target.value ? Number(event.target.value) : null)
                  }
                />
              </label>
              <label>
                Usual days until payment due
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={draft.paymentDueDays}
                  onChange={(event) => change('paymentDueDays', Number(event.target.value))}
                  required
                />
              </label>
            </div>
            <label>
              Direct Debit arrangement
              <select
                value={draft.directDebit}
                onChange={(event) =>
                  change('directDebit', event.target.value as CreditCardInput['directDebit'])
                }
              >
                <option value="none">Not set up</option>
                <option value="full">Full statement balance</option>
                <option value="minimum">Minimum payment</option>
                <option value="fixed">Fixed amount</option>
              </select>
            </label>
            {draft.directDebit === 'fixed' && (
              <label>
                Fixed Direct Debit (£)
                <input
                  value={money.debit}
                  inputMode="decimal"
                  onChange={(event) => setMoney((row) => ({ ...row, debit: event.target.value }))}
                  required
                />
              </label>
            )}
            <p className="hint">
              This records your arrangement. Payments still need confirmation; no money is moved
              automatically.
            </p>
          </div>
        </details>
        <div className="form-pair">
          <label>
            Card status
            <select
              value={draft.status}
              onChange={(event) =>
                change('status', event.target.value as CreditCardInput['status'])
              }
            >
              <option value="active">Active</option>
              <option value="frozen">Frozen</option>
              <option value="closed">Closed</option>
            </select>
          </label>
          <label>
            Card colour
            <input
              type="color"
              value={draft.colour}
              onChange={(event) => change('colour', event.target.value)}
            />
          </label>
        </div>
        <label>
          Card notes
          <textarea
            value={draft.notes ?? ''}
            maxLength={2000}
            onChange={(event) => change('notes', event.target.value || null)}
            rows={3}
          />
        </label>
        <p className="hint">
          Only the last four digits are stored. Keep full card numbers and security details out of
          notes.
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <FormActions
          pending={pending}
          label={initial ? 'Save card' : 'Add card'}
          onClose={onClose}
        />
      </form>
    </Dialog>
  );
}

export type EntryDraft = {
  cardId: string;
  kind?: CreditEntryInput['kind'];
  amountPence?: number;
  statementId?: string;
  postedOn?: string;
  status?: CreditEntryInput['status'];
};
export function CreditEntryForm({
  data,
  initial,
  draft,
  onClose,
  onSaved,
}: Callbacks & { data: CreditOverview; initial: CreditEntry | null; draft: EntryDraft }) {
  const id = useRef(initial?.id ?? crypto.randomUUID());
  const [cardId, setCard] = useState(initial?.cardId ?? draft.cardId);
  const [kind, setKind] = useState<CreditEntryInput['kind']>(
    initial?.kind ?? draft.kind ?? 'purchase'
  );
  const [amount, setAmount] = useState(
    initial
      ? pounds(initial.kind === 'adjustment' ? initial.amountPence : Math.abs(initial.amountPence))
      : pounds(draft.amountPence)
  );
  const [date, setDate] = useState(initial?.postedOn ?? draft.postedOn ?? data.asOf);
  const [status, setStatus] = useState(initial?.status ?? draft.status ?? 'posted');
  const [merchant, setMerchant] = useState(initial?.merchant ?? '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [statement, setStatement] = useState(initial?.statementId ?? draft.statementId ?? '');
  const [funding, setFunding] = useState(initial?.fundingAccountId ?? '');
  const [debited, setDebited] = useState(initial?.debitedOn ?? date);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const cash = data.accounts.filter(
    (account) => !account.archivedAt && !account.isIsa && account.status === 'active'
  );
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    const value = parsePoundsToPence(amount);
    if (value == null || (kind !== 'adjustment' && value <= 0)) {
      setError('Enter a positive amount; adjustments may be negative.');
      return;
    }
    const linked = kind === 'payment' && status === 'posted' && !!funding;
    const parsed = creditEntryInputSchema.safeParse({
      cardId,
      kind,
      amountPence: ['payment', 'refund'].includes(kind) ? -value : value,
      postedOn: date,
      status,
      merchant: merchant.trim() || null,
      category: category.trim() || null,
      note: note.trim() || null,
      statementId: kind === 'payment' ? statement || null : null,
      fundingAccountId: linked ? funding : null,
      debitedOn: linked ? debited : null,
      transferId: null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the movement.');
      return;
    }
    const card = data.cards.find((row) => row.id === cardId);
    if (!card || date < card.openedOn || (status !== 'planned' && date > data.asOf)) {
      setError('Choose a valid card and date. Future movements must be planned.');
      return;
    }
    setPending(true);
    try {
      if (initial) await editCreditEntry(initial.id, parsed.data);
      else await saveCreditEntries([{ id: id.current, entry: parsed.data }]);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={
        initial
          ? 'Edit card movement'
          : kind === 'payment'
            ? 'Record a repayment'
            : 'Record card activity'
      }
      description="Use the date it posted to your card for accurate debt and statement tracking."
      drawer
      testId="credit-entry-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <label>
          Credit card
          <select
            aria-label="Credit card"
            value={cardId}
            onChange={(event) => {
              setCard(event.target.value);
              setStatement('');
            }}
            required
          >
            <option value="">Choose a card</option>
            {data.cards
              .filter((card) => !card.archivedAt)
              .map((card) => (
                <option key={card.id} value={card.id}>
                  {card.issuer} · {card.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Movement type
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value as CreditEntryInput['kind'])}
          >
            <option value="purchase">Purchase</option>
            <option value="payment">Repayment</option>
            <option value="refund">Refund</option>
            <option value="interest">Interest charged</option>
            <option value="fee">Fee</option>
            <option value="cash_advance">Cash advance</option>
            <option value="adjustment">Signed adjustment</option>
          </select>
        </label>
        <label>
          Amount (£)
          <input
            value={amount}
            inputMode="decimal"
            onChange={(event) => setAmount(event.target.value)}
            required
          />
        </label>
        <div className="form-pair">
          <label>
            Posted date
            <input
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                if (event.target.value > data.asOf) setStatus('planned');
              }}
              required
            />
          </label>
          <label>
            Movement status
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value as CreditEntryInput['status'])}
            >
              <option value="posted">Posted / received</option>
              <option value="pending">Pending authorisation</option>
              <option value="planned">Planned</option>
            </select>
          </label>
        </div>
        <p className="hint">
          Pending charges reserve credit only. Pending refunds and repayments do not clear debt
          until they post.
        </p>
        {kind === 'payment' ? (
          <>
            <label>
              Apply repayment to statement
              <select value={statement} onChange={(event) => setStatement(event.target.value)}>
                <option value="">Auto-match by receipt date</option>
                {data.statements
                  .filter((row) => row.cardId === cardId)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.statementOn} · due {row.dueOn} · {formatPence(row.balancePence)}
                    </option>
                  ))}
              </select>
            </label>
            {status === 'posted' && (
              <>
                <label>
                  Paid from cash account
                  <select value={funding} onChange={(event) => setFunding(event.target.value)}>
                    <option value="">Unlinked — cash debit already recorded elsewhere</option>
                    {cash.map((row) => (
                      <option key={row.id} value={row.id}>
                        {data.providers.find((bank) => bank.id === row.providerId)?.name} ·{' '}
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                {funding && (
                  <label>
                    Cash debit date
                    <input
                      type="date"
                      value={debited}
                      max={date}
                      onChange={(event) => setDebited(event.target.value)}
                      required
                    />
                    <span className="hint">
                      Both sides save together. Do not also add a separate withdrawal.
                    </span>
                  </label>
                )}
              </>
            )}
            {status !== 'posted' && (
              <p className="hint">Confirm the repayment first, then link its actual cash debit.</p>
            )}
          </>
        ) : (
          <>
            <label>
              Merchant (optional)
              <input
                value={merchant}
                maxLength={160}
                onChange={(event) => setMerchant(event.target.value)}
              />
            </label>
            <label>
              Category (optional)
              <input
                value={category}
                maxLength={80}
                list="credit-categories"
                onChange={(event) => setCategory(event.target.value)}
              />
              <datalist id="credit-categories">
                {[
                  'Groceries',
                  'Travel',
                  'Dining',
                  'Shopping',
                  'Subscriptions',
                  'Bills',
                  'Other',
                ].map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
            </label>
          </>
        )}
        <label>
          Movement notes
          <textarea
            value={note}
            maxLength={2000}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <FormActions
          pending={pending}
          label={
            initial ? 'Save movement' : kind === 'payment' ? 'Save repayment' : 'Save movement'
          }
          onClose={onClose}
        />
      </form>
    </Dialog>
  );
}

export function StatementForm({
  data,
  cardId,
  initial,
  onClose,
  onSaved,
}: Callbacks & { data: CreditOverview; cardId: string; initial: CreditStatement | null }) {
  const id = useRef(initial?.id ?? crypto.randomUUID());
  const [card, setCard] = useState(initial?.cardId ?? cardId);
  const selected = data.cards.find((row) => row.id === card);
  const [date, setDate] = useState(
    initial?.statementOn ?? (selected ? suggestedStatementDate(selected, data.asOf) : data.asOf)
  );
  const [due, setDue] = useState(
    initial?.dueOn ?? (selected ? suggestedDueDate(date, selected) : data.asOf)
  );
  const [balance, setBalance] = useState(pounds(initial?.balancePence));
  const [minimum, setMinimum] = useState(pounds(initial?.minimumPence));
  const [note, setNote] = useState(initial?.note ?? '');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = creditStatementInputSchema.safeParse({
      cardId: card,
      statementOn: date,
      dueOn: due,
      balancePence: parsePoundsToPence(balance),
      minimumPence: parsePoundsToPence(minimum),
      note: note.trim() || null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the statement.');
      return;
    }
    setPending(true);
    setError('');
    try {
      await saveStatement(id.current, parsed.data, !!initial);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={initial ? 'Edit card statement' : 'Add a card statement'}
      description="Copy the closing balance, minimum payment and due date from the issuer."
      drawer
      testId="credit-statement-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <label>
          Statement card
          <select
            value={card}
            disabled={!!initial}
            required
            onChange={(event) => {
              setCard(event.target.value);
              const next = data.cards.find((row) => row.id === event.target.value);
              if (next) {
                const closing = suggestedStatementDate(next, data.asOf);
                setDate(closing);
                setDue(suggestedDueDate(closing, next));
              }
            }}
          >
            <option value="">Choose a card</option>
            {data.cards
              .filter((row) => !row.archivedAt)
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
          </select>
        </label>
        <div className="form-pair">
          <label>
            Statement closing date
            <input
              type="date"
              value={date}
              max={data.asOf}
              onChange={(event) => {
                setDate(event.target.value);
                if (selected && !initial) setDue(suggestedDueDate(event.target.value, selected));
              }}
              required
            />
          </label>
          <label>
            Payment due date
            <input
              type="date"
              value={due}
              min={date}
              onChange={(event) => setDue(event.target.value)}
              required
            />
          </label>
        </div>
        <p className="hint">
          The suggested date is only a convenience. Use the actual date printed on your statement.
        </p>
        <label>
          Statement amount owed (£)
          <input
            value={balance}
            inputMode="decimal"
            onChange={(event) => setBalance(event.target.value)}
            required
          />
        </label>
        <label>
          Issuer minimum payment (£)
          <input
            value={minimum}
            inputMode="decimal"
            onChange={(event) => setMinimum(event.target.value)}
            required
          />
          <span className="hint">
            Enter the issuer’s figure, including any arrears. Refunds do not automatically satisfy
            the minimum.
          </span>
        </label>
        <label>
          Statement notes
          <textarea
            value={note}
            maxLength={2000}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
          />
        </label>
        {data.statements.some(
          (row) => row.id !== initial?.id && row.cardId === card && row.statementOn === date
        ) && (
          <p className="entry-warning">
            A statement on this date already exists. Saving replaces its figures.
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <FormActions pending={pending} label="Save statement" onClose={onClose} />
      </form>
    </Dialog>
  );
}

export function CreditTransferForm({
  data,
  cardId,
  initial,
  onClose,
  onSaved,
}: Callbacks & { data: CreditOverview; cardId: string; initial: CreditTransferInput | null }) {
  const id = useRef(initial?.id ?? crypto.randomUUID());
  const [from, setFrom] = useState(initial?.fromCardId ?? cardId);
  const [to, setTo] = useState(initial?.toCardId ?? '');
  const [amount, setAmount] = useState(pounds(initial?.amountPence));
  const [fee, setFee] = useState(pounds(initial?.feePence ?? 0));
  const [sent, setSent] = useState(initial?.sentOn ?? data.asOf);
  const [received, setReceived] = useState(initial?.receivedOn ?? data.asOf);
  const [planned, setPlanned] = useState(initial?.isPlanned ?? false);
  const [note, setNote] = useState(initial?.note ?? '');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = creditTransferSchema.safeParse({
      id: id.current,
      fromCardId: from,
      toCardId: to,
      amountPence: parsePoundsToPence(amount),
      feePence: parsePoundsToPence(fee),
      sentOn: sent,
      receivedOn: received,
      isPlanned: planned,
      note: note.trim() || null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the transfer.');
      return;
    }
    setPending(true);
    setError('');
    try {
      await saveCreditTransfer(parsed.data, !!initial);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending(false);
    }
  }
  const options = data.cards
    .filter((row) => !row.archivedAt)
    .map((row) => (
      <option key={row.id} value={row.id}>
        {row.issuer} · {row.name}
      </option>
    ));
  return (
    <Dialog
      open
      onClose={onClose}
      title={initial ? 'Edit balance transfer' : 'Transfer a card balance'}
      description="Move debt between cards, keeping both sides and the transfer fee together."
      drawer
      testId="credit-transfer-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <label>
          From card (debt reduced)
          <select value={from} onChange={(event) => setFrom(event.target.value)} required>
            <option value="">Choose a card</option>
            {options}
          </select>
        </label>
        <label>
          To card (debt received)
          <select value={to} onChange={(event) => setTo(event.target.value)} required>
            <option value="">Choose a card</option>
            {options}
          </select>
        </label>
        <div className="form-pair">
          <label>
            Balance transferred (£)
            <input
              value={amount}
              inputMode="decimal"
              onChange={(event) => setAmount(event.target.value)}
              required
            />
          </label>
          <label>
            Transfer fee (£)
            <input
              value={fee}
              inputMode="decimal"
              onChange={(event) => setFee(event.target.value)}
              required
            />
          </label>
        </div>
        <div className="form-pair">
          <label>
            Cleared from old card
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
            Posted to new card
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
          Set any promotional transfer APR and end date in the receiving card’s details. Transfers
          are excluded from purchase and repayment analytics.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={planned}
            onChange={(event) => setPlanned(event.target.checked)}
          />
          Planned balance transfer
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
        <FormActions pending={pending} label="Save balance transfer" onClose={onClose} />
      </form>
    </Dialog>
  );
}

export function CreditImportForm({
  data,
  cardId,
  onClose,
  onSaved,
}: Callbacks & { data: CreditOverview; cardId: string }) {
  const [card, setCard] = useState(cardId);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof previewCreditImport> | null>(null);
  const ids = useRef<string[]>([]);
  const [include, setInclude] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  function review() {
    setPreview(null);
    try {
      setPreview(previewCreditImport(text, card, data));
      ids.current = Array.from({ length: 200 }, () => crypto.randomUUID());
      setError('');
    } catch (cause) {
      setError(failure(cause));
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!preview || preview.some((row) => row.error)) return;
    const entries = preview.flatMap((row, index) =>
      row.entry && (include || !row.duplicate)
        ? [{ id: ids.current[index]!, entry: row.entry }]
        : []
    );
    if (!entries.length) {
      setError('There are no new movements to import.');
      return;
    }
    setPending(true);
    try {
      await saveCreditEntries(entries);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(failure(cause));
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Import card activity"
      description="Check errors and possible duplicates before anything is saved."
      drawer
      testId="credit-import-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <label>
          Import into card
          <select
            value={card}
            onChange={(event) => {
              setCard(event.target.value);
              setPreview(null);
            }}
            required
          >
            <option value="">Choose a card</option>
            {data.cards
              .filter((row) => !row.archivedAt)
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Card CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              if (file.size > 1_000_000) {
                setError('Choose a CSV smaller than 1 MB.');
                return;
              }
              setText(await file.text());
              setPreview(null);
            }}
          />
        </label>
        <label>
          Or paste card CSV
          <textarea
            rows={6}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setPreview(null);
            }}
            placeholder={
              'date,amount,type,merchant,category\n2026-09-30,24.50,purchase,Supermarket,Groceries'
            }
          />
        </label>
        <p className="hint">
          Dates: YYYY-MM-DD. Amounts: pounds. Optional: type, status, merchant, category, note.
          Repayments and refunds accept positive amounts and become debt reductions. Link cash
          repayments and balance transfers using their forms.
        </p>
        <Button type="button" variant="outline" onClick={review} disabled={pending}>
          Preview card import
        </Button>
        {preview && (
          <>
            <div className="import-preview">
              <p>
                {preview.length} rows · {preview.filter((row) => row.error).length} errors ·{' '}
                {preview.filter((row) => row.duplicate).length} possible duplicates
              </p>
              {preview.map((row) => (
                <p className={row.error ? 'form-error' : 'hint'} key={row.row}>
                  Row {row.row}:{' '}
                  {row.error ||
                    `${row.entry?.postedOn} · ${formatPence(row.entry?.amountPence ?? 0)}${row.duplicate ? ' · duplicate' : ''}`}
                </p>
              ))}
            </div>
            {preview.some((row) => row.duplicate) && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={include}
                  onChange={(event) => setInclude(event.target.checked)}
                />
                Include matching card movements as separate entries
              </label>
            )}
            <AnimatedButton type="submit" disabled={pending || preview.some((row) => !!row.error)}>
              {pending
                ? 'Importing…'
                : `Import ${preview.filter((row) => include || !row.duplicate).length} movements`}
            </AnimatedButton>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
