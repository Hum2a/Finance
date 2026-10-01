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
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { createAccount, createProvider, createRate } from './api';
import { TYPE_LABELS } from './model';
import { Dialog } from '../components/ui/dialog';
import { AnimatedButton } from '../components/animate-ui/button';
import { BankPicker, CUSTOM_PROVIDER } from '../providers/BankPicker';
import { existingProviderForName, normaliseProviderName, providerOptionForKey, providerOptions } from '../providers/options';
import { BankLogo } from '../components/bank-logo';
import { Button } from '../components/ui/button';

const COLOURS = [
  '#3b82f6',
  '#22c55e',
  '#eab308',
  '#f97316',
  '#ef4444',
  '#a855f7',
  '#14b8a6',
  '#64748b',
];

const ISA_LABELS: Record<IsaType, string> = {
  cash: 'Cash',
  stocks_shares: 'Stocks & shares',
  lifetime: 'Lifetime',
  innovative_finance: 'Innovative finance',
};

export function Drawer({
  providers,
  providersLoading,
  providersError,
  onRetryProviders,
  asOf,
  sortOrder,
  onClose,
  onCreated,
}: {
  providers: Provider[];
  providersLoading: boolean;
  providersError: boolean;
  onRetryProviders: () => void;
  asOf: string;
  sortOrder: number;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [providerKey, setProviderKey] = useState<string | null>(null);
  const options = useMemo(() => providerOptions(providers), [providers]);
  const selectedProvider = providerOptionForKey(options, providerKey);
  const createdProviders = useRef<Record<string, string>>({});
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
    if (providersLoading || providersError) {
      setError('Load your saved providers before adding an account.');
      return;
    }
    const chosenName = providerKey === CUSTOM_PROVIDER ? providerName.trim() : selectedProvider?.name ?? '';
    if (!chosenName) {
      setError('Choose a bank or enter a provider name.');
      return;
    }
    const savedProvider = selectedProvider?.providerId ?? existingProviderForName(providers, chosenName)?.id;
    const limit =
      type === 'regular_saver' && monthlyLimit.trim() !== ''
        ? parsePoundsToPence(monthlyLimit)
        : null;
    if (
      type === 'regular_saver' &&
      monthlyLimit.trim() !== '' &&
      limit == null
    ) {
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
      providerId: savedProvider ?? 'pending',
      name: name.trim(),
      type,
      isIsa: isa,
      isaType: isa ? lockedIsa ?? isaType : null,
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
      const providerNameKey = normaliseProviderName(chosenName);
      let resolvedProvider = savedProvider ?? createdProviders.current[providerNameKey];
      if (!resolvedProvider) {
        const created = await createProvider({
          name: chosenName,
          colour: selectedProvider?.colour ?? colour,
          notes: null,
        });
        resolvedProvider = created.id;
        createdProviders.current[providerNameKey] = created.id;
      }
      const account = await createAccount({
        ...parsed.data,
        providerId: resolvedProvider,
      });
      if (rate != null) {
        await createRate({
          accountId: account.id,
          aerBps: rate,
          effectiveFrom: asOf,
        });
      }
      await onCreated();
      onClose();
    } catch (cause: unknown) {
      setError(
        cause instanceof Error ? cause.message : 'Could not add the account'
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Add account"
      description="Give your savings a place in the bigger picture."
      drawer
      testId="account-drawer"
    >
      <form onSubmit={submit}>
        <BankPicker options={options} selectedKey={providerKey} onSelect={(key) => { setProviderKey(key); setError(null); }} disabled={pending || providersLoading || providersError} />
        {providersLoading && <p className="hint" role="status">Loading your saved providers…</p>}
        {providersError && <div className="provider-load-error" role="alert"><p>Could not load your saved providers.</p><Button type="button" variant="outline" onClick={onRetryProviders}>Try again</Button></div>}
        {selectedProvider && <motion.div className="selected-provider" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><BankLogo name={selectedProvider.name} size="large" /><div><strong>{selectedProvider.name}</strong><p className="hint">{selectedProvider.providerId || existingProviderForName(providers, selectedProvider.name) ? 'Using your saved provider' : 'Name and colour are ready to go'}</p></div></motion.div>}
        {providerKey === CUSTOM_PROVIDER ? (
          <>
            <label>
              Provider name
              <input
                value={providerName}
                onChange={(event) => setProviderName(event.target.value)}
                required
              />
            </label>
            <div className="swatches" role="group" aria-label="Provider colour">
              {COLOURS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  className={
                    swatch === colour
                      ? 'swatch-button selected'
                      : 'swatch-button'
                  }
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
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </label>
        <label>
          Type
          <select
            value={type}
            onChange={(event) => setType(event.target.value as AccountType)}
          >
            {ACCOUNT_TYPES.map((item) => (
              <option key={item} value={item}>
                {TYPE_LABELS[item]}
              </option>
            ))}
          </select>
        </label>
        <label>
          AER
          <input
            value={aer}
            onChange={(event) => setAer(event.target.value)}
            inputMode="decimal"
            placeholder="5.25"
          />
        </label>
        <label>
          Opened
          <input
            type="date"
            value={openedOn}
            onChange={(event) => setOpenedOn(event.target.value)}
            required
          />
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
            <input
              type="date"
              value={maturesOn}
              onChange={(event) => setMaturesOn(event.target.value)}
            />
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
            <input
              type="checkbox"
              checked={isIsa}
              onChange={(event) => setIsIsa(event.target.checked)}
            />
            ISA
          </label>
        ) : (
          <p className="hint">ISA type: {ISA_LABELS[lockedIsa]}</p>
        )}
        {showIsa && lockedIsa == null ? (
          <label>
            ISA type
            <select
              value={isaType}
              onChange={(event) => setIsaType(event.target.value as IsaType)}
            >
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
            <input
              type="checkbox"
              checked={flexible}
              onChange={(event) => setFlexible(event.target.checked)}
            />
            Flexible
          </label>
        ) : null}
        <label>
          Notes
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
        {error ? <p className="form-error">{error}</p> : null}
          <AnimatedButton type="submit" disabled={pending || providersLoading || providersError}>
          {pending ? 'Adding…' : 'Add account'}
        </AnimatedButton>
      </form>
    </Dialog>
  );
}

function lockedIsaType(type: AccountType): IsaType | null {
  if (type === 'cash_isa') return 'cash';
  if (type === 'stocks_shares_isa') return 'stocks_shares';
  if (type === 'lifetime_isa') return 'lifetime';
  return null;
}

function parseOptionalInt(
  raw: string,
  min: number,
  max: number
): number | null {
  if (raw.trim() === '') return null;
  if (!/^\d+$/.test(raw.trim())) return null;
  const value = Number(raw.trim());
  if (!Number.isInteger(value) || value < min || value > max) return null;
  return value;
}
