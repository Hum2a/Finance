import {
  ACCOUNT_TYPES,
  ISA_TYPES,
  accountCreateSchema,
  parsePercentToBps,
  parsePoundsToPence,
  type AccountType,
  type IsaType,
  type Provider,
} from '@finance/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { createAccount, createProvider, createRate } from './api';
import { TYPE_LABELS } from './model';

const COLOURS = ['#3b82f6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7', '#14b8a6', '#64748b'];

const ISA_LABELS: Record<IsaType, string> = {
  cash: 'Cash',
  stocks_shares: 'Stocks & shares',
  lifetime: 'Lifetime',
  innovative_finance: 'Innovative finance',
};

export function Drawer({
  providers,
  asOf,
  sortOrder,
  onClose,
  onCreated,
}: {
  providers: Provider[];
  asOf: string;
  sortOrder: number;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [providerId, setProviderId] = useState(providers[0]?.id ?? '__new__');
  const [providerTouched, setProviderTouched] = useState(false);
  useEffect(() => {
    const first = providers[0];
    if (!providerTouched && first) setProviderId(first.id);
  }, [providers, providerTouched]);
  const [providerName, setProviderName] = useState('');
  const [colour, setColour] = useState(COLOURS[0] ?? '#3b82f6');
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('easy_access');
  const [aer, setAer] = useState('');
  const [openedOn, setOpenedOn] = useState(asOf);
  const [notes, setNotes] = useState('');
  const [monthlyLimit, setMonthlyLimit] = useState('');
  const [depositDay, setDepositDay] = useState('');
  const [maturesOn, setMaturesOn] = useState('');
  const [noticeDays, setNoticeDays] = useState('');
  const [isIsa, setIsIsa] = useState(false);
  const [isaType, setIsaType] = useState<IsaType>('cash');
  const [flexible, setFlexible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const lockedIsa = lockedIsaType(type);
  const showIsa = lockedIsa != null || isIsa;
  const showMaturity = type === 'regular_saver' || type === 'fixed_term';

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const limit =
      type === 'regular_saver' && monthlyLimit.trim() !== '' ? parsePoundsToPence(monthlyLimit) : null;
    if (type === 'regular_saver' && monthlyLimit.trim() !== '' && limit == null) {
      setError('Enter a monthly limit like 250 or £250');
      return;
    }
    const rate = aer.trim() === '' ? null : parsePercentToBps(aer);
    if (aer.trim() !== '' && rate == null) {
      setError('Enter an AER like 5.25');
      return;
    }
    const day = parseOptionalInt(depositDay, 1, 31);
    if (type === 'regular_saver' && depositDay.trim() !== '' && day == null) {
      setError('Deposit day must be from 1 to 31');
      return;
    }
    const notice = parseOptionalInt(noticeDays, 1, 3650);
    if (type === 'notice' && noticeDays.trim() !== '' && notice == null) {
      setError('Notice must be a number of days');
      return;
    }
    const isa = lockedIsa != null || isIsa;
    const parsed = accountCreateSchema.safeParse({
      providerId: providerId === '__new__' ? 'pending' : providerId,
      name: name.trim(),
      type,
      isIsa: isa,
      isaType: isa ? (lockedIsa ?? isaType) : null,
      isFlexibleIsa: isa ? flexible : false,
      openedOn,
      maturesOn: showMaturity && maturesOn !== '' ? maturesOn : null,
      noticeDays: type === 'notice' ? notice : null,
      monthlyLimitPence: type === 'regular_saver' ? limit : null,
      depositDay: type === 'regular_saver' ? day : null,
      notes: notes.trim() === '' ? null : notes.trim(),
      sortOrder,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the account details');
      return;
    }
    setPending(true);
    try {
      let resolvedProvider = providerId;
      if (providerId === '__new__') {
        const created = await createProvider({
          name: providerName.trim(),
          colour,
          notes: null,
        });
        resolvedProvider = created.id;
      }
      const account = await createAccount({ ...parsed.data, providerId: resolvedProvider });
      if (rate != null) {
        await createRate({ accountId: account.id, aerBps: rate, effectiveFrom: asOf });
      }
      await onCreated();
      onClose();
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not add the account');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="drawer-backdrop" onMouseDown={onClose}>
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-account-title"
        data-testid="account-drawer"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <h2 id="add-account-title">Add account</h2>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </header>
        <form onSubmit={submit}>
          <label>
            Provider
            <select
              value={providerId}
              onChange={(event) => {
                setProviderTouched(true);
                setProviderId(event.target.value);
              }}
            >
              {providers.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name}
                </option>
              ))}
              <option value="__new__">+ New provider</option>
            </select>
          </label>
          {providerId === '__new__' ? (
            <>
              <label>
                Provider name
                <input
                  value={providerName}
                  onChange={(event) => {
                    setProviderTouched(true);
                    setProviderName(event.target.value);
                  }}
                  required
                />
              </label>
              <div className="swatches" role="group" aria-label="Provider colour">
                {COLOURS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    className={swatch === colour ? 'swatch-button selected' : 'swatch-button'}
                    style={{ background: swatch }}
                    aria-label={swatch}
                    aria-pressed={swatch === colour}
                    onClick={() => setColour(swatch)}
                  />
                ))}
              </div>
            </>
          ) : null}
          <label>
            Account
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label>
            Type
            <select value={type} onChange={(event) => setType(event.target.value as AccountType)}>
              {ACCOUNT_TYPES.map((item) => (
                <option key={item} value={item}>
                  {TYPE_LABELS[item]}
                </option>
              ))}
            </select>
          </label>
          <label>
            AER
            <input value={aer} onChange={(event) => setAer(event.target.value)} inputMode="decimal" placeholder="5.25" />
          </label>
          <label>
            Opened
            <input type="date" value={openedOn} onChange={(event) => setOpenedOn(event.target.value)} required />
          </label>
          {type === 'regular_saver' ? (
            <>
              <label>
                Monthly limit
                <input
                  value={monthlyLimit}
                  onChange={(event) => setMonthlyLimit(event.target.value)}
                  inputMode="decimal"
                  placeholder="250"
                />
              </label>
              <label>
                Deposit day
                <input
                  value={depositDay}
                  onChange={(event) => setDepositDay(event.target.value)}
                  inputMode="numeric"
                  placeholder="1"
                />
              </label>
            </>
          ) : null}
          {showMaturity ? (
            <label>
              Matures
              <input type="date" value={maturesOn} onChange={(event) => setMaturesOn(event.target.value)} />
            </label>
          ) : null}
          {type === 'notice' ? (
            <label>
              Notice days
              <input
                value={noticeDays}
                onChange={(event) => setNoticeDays(event.target.value)}
                inputMode="numeric"
                placeholder="120"
              />
            </label>
          ) : null}
          {lockedIsa == null ? (
            <label className="check">
              <input type="checkbox" checked={isIsa} onChange={(event) => setIsIsa(event.target.checked)} />
              ISA
            </label>
          ) : (
            <p className="hint">ISA type: {ISA_LABELS[lockedIsa]}</p>
          )}
          {showIsa && lockedIsa == null ? (
            <label>
              ISA type
              <select value={isaType} onChange={(event) => setIsaType(event.target.value as IsaType)}>
                {ISA_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {ISA_LABELS[item]}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {showIsa ? (
            <label className="check">
              <input type="checkbox" checked={flexible} onChange={(event) => setFlexible(event.target.checked)} />
              Flexible
            </label>
          ) : null}
          <label>
            Notes
            <input value={notes} onChange={(event) => setNotes(event.target.value)} />
          </label>
          {error ? <p className="form-error">{error}</p> : null}
          <button type="submit" disabled={pending}>
            {pending ? 'Adding…' : 'Add account'}
          </button>
        </form>
      </aside>
    </div>
  );
}

function lockedIsaType(type: AccountType): IsaType | null {
  if (type === 'cash_isa') return 'cash';
  if (type === 'stocks_shares_isa') return 'stocks_shares';
  if (type === 'lifetime_isa') return 'lifetime';
  return null;
}

function parseOptionalInt(raw: string, min: number, max: number): number | null {
  if (raw.trim() === '') return null;
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  if (!Number.isInteger(value) || value < min || value > max) return null;
  return value;
}
