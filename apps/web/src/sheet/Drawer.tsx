import {
  ACCOUNT_TYPES,
  ISA_TYPES,
  accountInterestPaymentDefault,
  isTaxableSavingsAccount,
  type InterestPayment,
  formatBps,
  formatSpreadBps,
  formatSignedRate,
  parsePercentToBps,
  realRateBps,
  spreadOverBaseBps,
  type AccountOverviewRow,
  type AccountType,
  type IsaType,
  type Provider,
} from '@finance/shared';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { accountCategory } from '@finance/shared';
import { createAccount, createProvider, createRate, deleteAccount, updateAccount } from './api';
import { accountEditPatch, lockedIsaType, parseAccountForm, penceToPoundsInput } from './account-form';
import { TYPE_LABELS } from './model';
import { DateField } from '../components/date-field/DateField';
import { Dialog } from '../components/ui/dialog';
import { UnitField } from '../components/ui/UnitField';
import { AnimatedButton } from '../components/animate-ui/button';
import { BankPicker, CUSTOM_PROVIDER } from '../providers/BankPicker';
import { existingProviderForName, normaliseProviderName, providerOptionForKey, providerOptions } from '../providers/options';
import { BankLogo } from '../components/bank-logo';
import { Button } from '../components/ui/button';
import { LifetimeIsaDetail } from './LifetimeIsaDetail';
import { PennyChallengePanel } from './PennyChallengePanel';
import { BillsSummary } from '../bills/BillsSummary';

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
  editing = null,
  providers,
  providersLoading,
  providersError,
  onRetryProviders,
  asOf,
  lineage = null,
  baseRateBps = null,
  cpiBps = null,
  sortOrder,
  onClose,
  onCreated,
  onDeleted,
}: {
  editing?: AccountOverviewRow | null;
  providers: Provider[];
  providersLoading: boolean;
  providersError: boolean;
  onRetryProviders: () => void;
  asOf: string;
  lineage?: {
    rolledInto: { id: string; name: string; on: string | null } | null;
    continuesFrom: { id: string; name: string; on: string | null } | null;
  } | null;
  baseRateBps?: number | null;
  cpiBps?: number | null;
  sortOrder: number;
  onClose: () => void;
  onCreated: () => Promise<void>;
  onDeleted?: (accountId: string) => Promise<void>;
}) {
  const [providerKey, setProviderKey] = useState<string | null>(
    editing ? `provider:${editing.account.providerId}` : null,
  );
  const options = useMemo(() => providerOptions(providers), [providers]);
  const selectedProvider = providerOptionForKey(options, providerKey);
  const currentProvider =
    editing && providerKey === `provider:${editing.account.providerId}`
      ? {
          name: editing.provider.name,
          colour: editing.provider.colour,
          providerId: editing.account.providerId,
        }
      : null;
  const shownProvider = selectedProvider ?? currentProvider;
  const createdProviders = useRef<Record<string, string>>({});
  const keepAccountRef = useRef<HTMLButtonElement>(null);
  const [providerName, setProviderName] = useState('');
  const [colour, setColour] = useState(COLOURS[0] ?? '#3b82f6');
  const [name, setName] = useState(editing?.account.name ?? '');
  const [type, setType] = useState<AccountType>(editing?.account.type ?? 'easy_access');
  const [aer, setAer] = useState(editing?.aerBps == null ? '' : (editing.aerBps / 100).toFixed(2));
  const [openedOn, setOpenedOn] = useState(editing?.account.openedOn ?? asOf);
  const [interestPayment, setInterestPayment] = useState<InterestPayment | null>(editing?.account.interestPayment ?? null);
  const [notes, setNotes] = useState(editing?.account.notes ?? '');
  const [monthlyLimit, setMonthlyLimit] = useState(penceToPoundsInput(editing?.account.monthlyLimitPence ?? null));
  const [depositDay, setDepositDay] = useState(
    editing?.account.depositDay == null ? '' : String(editing.account.depositDay),
  );
  const [maturesOn, setMaturesOn] = useState(editing?.account.maturesOn ?? '');
  const [noticeDays, setNoticeDays] = useState(
    editing?.account.noticeDays == null ? '' : String(editing.account.noticeDays),
  );
  const [apr, setApr] = useState(editing?.account.aprBps == null ? '' : (editing.account.aprBps / 100).toFixed(2));
  const [monthlyPayment, setMonthlyPayment] = useState(penceToPoundsInput(editing?.account.monthlyPaymentPence ?? null));
  const [endsOn, setEndsOn] = useState(editing?.account.endsOn ?? '');
  const [staleAfterDays, setStaleAfterDays] = useState(
    editing && editing.account.staleAfterDays !== 30 ? String(editing.account.staleAfterDays) : '',
  );
  const [isIsa, setIsIsa] = useState(editing?.account.isIsa ?? false);
  const [isaType, setIsaType] = useState<IsaType>(editing?.account.isaType ?? 'cash');
  const [flexible, setFlexible] = useState(editing?.account.isFlexibleIsa ?? false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const lockedIsa = lockedIsaType(type);
  const showIsa = lockedIsa != null || isIsa;
  const showMaturity = type === 'regular_saver' || type === 'fixed_term';
  const category = accountCategory(type);

  useEffect(() => {
    if (confirmDelete) keepAccountRef.current?.focus();
  }, [confirmDelete]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (confirmDelete) return;
    setError(null);
    if (providersLoading || providersError) {
      setError(
        editing
          ? 'Load your saved providers before saving this account.'
          : 'Load your saved providers before adding an account.',
      );
      return;
    }
    const chosenName = providerKey === CUSTOM_PROVIDER ? providerName.trim() : (shownProvider?.name ?? '');
    if (!chosenName) {
      setError('Choose a bank or enter a provider name.');
      return;
    }
    const savedProvider =
      selectedProvider?.providerId ?? existingProviderForName(providers, chosenName)?.id ?? shownProvider?.providerId;
    const parsed = parseAccountForm(
      {
        name,
        type,
        aer,
        openedOn,
        interestPayment: interestPayment ?? accountInterestPaymentDefault(type),
        notes,
        monthlyLimit,
        depositDay,
        maturesOn,
        noticeDays,
        isIsa,
        isaType,
        flexible,
        apr,
        monthlyPayment,
        endsOn,
        staleAfterDays,
      },
      { providerId: savedProvider ?? 'pending', sortOrder: editing?.account.sortOrder ?? sortOrder },
    );
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setPending(true);
    try {
      const providerNameKey = normaliseProviderName(chosenName);
      let resolvedProvider = savedProvider ?? createdProviders.current[providerNameKey];
      if (!resolvedProvider) {
        const created = await createProvider({
          name: chosenName,
          colour: selectedProvider?.colour ?? currentProvider?.colour ?? colour,
          notes: null,
        });
        resolvedProvider = created.id;
        createdProviders.current[providerNameKey] = created.id;
      }
      if (editing) {
        await updateAccount(editing.account.id, accountEditPatch({ ...parsed.account, providerId: resolvedProvider }));
        if (parsed.aerBps != null && parsed.aerBps !== editing.aerBps) {
          await createRate({
            accountId: editing.account.id,
            aerBps: parsed.aerBps,
            effectiveFrom: asOf,
          });
        }
      } else {
        const account = await createAccount({
          ...parsed.account,
          providerId: resolvedProvider,
        });
        if (parsed.aerBps != null) {
          await createRate({
            accountId: account.id,
            aerBps: parsed.aerBps,
            effectiveFrom: asOf,
          });
        }
      }
      await onCreated();
      onClose();
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : editing ? 'Could not save the account' : 'Could not add the account');
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!editing || !onDeleted) return;
    setError(null);
    setPending(true);
    try {
      await deleteAccount(editing.account.id);
      await onDeleted(editing.account.id);
      onClose();
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not delete the account');
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={editing ? 'Edit account' : 'Add account'}
      description={
        editing
          ? 'Update the details that define this account.'
          : 'Give your savings a place in the bigger picture.'
      }
      drawer
      testId="account-drawer"
    >
      {editing && !editing.account.isIsa && <BillsSummary accountId={editing.account.id} />}
      <form onSubmit={submit}>
        {lineage?.rolledInto || lineage?.continuesFrom ? (
          <div className="entry-context" data-testid="account-lineage">
            {lineage.rolledInto ? (
              <span>
                Rolled into{' '}
                <Link to={`/activity?account=${encodeURIComponent(lineage.rolledInto.id)}`}>{lineage.rolledInto.name}</Link>
                {lineage.rolledInto.on ? ` on ${lineage.rolledInto.on}` : ''}
              </span>
            ) : null}
            {lineage.continuesFrom ? (
              <span>
                Continues from{' '}
                <Link to={`/activity?account=${encodeURIComponent(lineage.continuesFrom.id)}`}>{lineage.continuesFrom.name}</Link>
                {lineage.continuesFrom.on ? `, which matured on ${lineage.continuesFrom.on}` : ''}
              </span>
            ) : null}
          </div>
        ) : null}
        <div className="drawer-fields">
        {editing && <PennyChallengePanel account={editing.account} asOf={asOf} onSaved={onCreated} />}
        {editing?.account.isIsa && editing.account.isaType === 'lifetime' && <LifetimeIsaDetail accountId={editing.account.id} />}
        <BankPicker options={options} selectedKey={providerKey} onSelect={(key) => { setProviderKey(key); setError(null); }} disabled={pending || providersLoading || providersError} />
        {providersLoading && <p className="hint" role="status">Loading your saved providers…</p>}
        {providersError && <div className="provider-load-error" role="alert"><p>Could not load your saved providers.</p><Button type="button" variant="outline" onClick={onRetryProviders}>Try again</Button></div>}
        {shownProvider && <motion.div className="selected-provider" initial={{ opacity: 0 }} animate={{ opacity: 1 }}><BankLogo name={shownProvider.name} size="large" /><div><strong>{shownProvider.name}</strong><p className="hint">{shownProvider.providerId || existingProviderForName(providers, shownProvider.name) ? 'Using your saved provider' : 'Name and colour are ready to go'}</p></div></motion.div>}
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
        {category === 'liability' ? (
          <p className="hint" data-testid="liability-hint">
            Record the amount you owe as a positive balance. It is subtracted in net worth and never counted as savings.
          </p>
        ) : category === 'pension' ? (
          <p className="hint">Pensions count towards net worth only, not net savings, ISAs or FSCS.</p>
        ) : null}
        {category === 'liability' ? (
          <>
            <label>
              APR
              <UnitField unit="%" value={apr} onChange={setApr} placeholder="6.9" />
            </label>
            <label>
              Monthly payment
              <UnitField unit="£" value={monthlyPayment} onChange={setMonthlyPayment} placeholder="450" />
            </label>
            <label>
              Ends
              <DateField value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
            </label>
          </>
        ) : null}
        {category !== 'liability' && category !== 'pension' ? (
        <label>
          AER
          <UnitField unit="%" value={aer} onChange={setAer} placeholder="5.25" />
          <DrawerSpread aer={aer} baseRateBps={baseRateBps} />
          <DrawerReal aer={aer} cpiBps={cpiBps} />
        </label>
        ) : null}
        <label>
          Stale after (days)
          <input
            value={staleAfterDays}
            onChange={(event) => setStaleAfterDays(event.target.value)}
            inputMode="numeric"
            placeholder={category === 'pension' ? '90' : '30'}
            data-testid="stale-after-days"
          />
          <span className="hint">Pensions often update quarterly; try 90.</span>
        </label>
        <label>
          Opened
          <DateField
            value={openedOn}
            onChange={(event) => setOpenedOn(event.target.value)}
            required
          />
        </label>
        <label>
          Interest payment
          <select aria-label="Interest payment" value={interestPayment ?? accountInterestPaymentDefault(type)}
            onChange={(event) => setInterestPayment(event.target.value as InterestPayment)}>
            <option value="monthly">Monthly</option>
            <option value="annually">Annually, on the opening anniversary</option>
            <option value="at_maturity">At maturity</option>
          </select>
          <span className="hint">Choose when interest is paid or becomes available. Log the actual payment date in Activity.</span>
        </label>
        {isTaxableSavingsAccount({ isIsa: !!showIsa, type }) && <p className="hint" data-testid="taxable-interest-note">Taxable interest: counts toward PSA.</p>}
        {type === 'regular_saver' ? (
          <>
            <label>
              Monthly limit
              <UnitField unit="£" value={monthlyLimit} onChange={setMonthlyLimit} placeholder="250" />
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
            <DateField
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
        {lockedIsa == null && (category === 'cash' || category === 'investment') ? (
          <label className="check">
            <input
              type="checkbox"
              checked={isIsa}
              onChange={(event) => setIsIsa(event.target.checked)}
            />
            ISA
          </label>
        ) : lockedIsa != null ? (
          <p className="hint">ISA type: {ISA_LABELS[lockedIsa]}</p>
        ) : null}
        {showIsa && lockedIsa == null && (category === 'cash' || category === 'investment') ? (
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
        </div>
        <div className="drawer-footer">
        {error ? <p className="form-error">{error}</p> : null}
        {confirmDelete && editing ? (
          <div className="delete-confirm">
            <p>
              Delete {name.trim() || editing.account.name}? It leaves your sheet. The record stays archived with its
              balances.
            </p>
            <div className="form-actions split">
              <Button
                ref={keepAccountRef}
                type="button"
                variant="outline"
                onClick={() => setConfirmDelete(false)}
                disabled={pending}
              >
                Keep account
              </Button>
              <Button
                type="button"
                variant="destructive"
                data-testid="confirm-delete-account"
                disabled={pending}
                onClick={() => void remove()}
              >
                {pending ? 'Deleting…' : 'Delete account'}
              </Button>
            </div>
          </div>
        ) : (
          <div className={editing ? 'form-actions split' : 'form-actions'}>
            {editing ? (
              <Button
                type="button"
                variant="outline"
                data-testid="delete-account"
                onClick={() => setConfirmDelete(true)}
                disabled={pending}
              >
                Delete account
              </Button>
            ) : null}
            <AnimatedButton type="submit" disabled={pending || providersLoading || providersError}>
              {pending ? (editing ? 'Saving…' : 'Adding…') : editing ? 'Save changes' : 'Add account'}
            </AnimatedButton>
          </div>
        )}
        </div>
      </form>
    </Dialog>
  );
}

function DrawerSpread({ aer, baseRateBps }: { aer: string; baseRateBps: number | null }) {
  if (baseRateBps == null) return null;
  const spread = spreadOverBaseBps(parsePercentToBps(aer), baseRateBps);
  if (spread == null) return null;
  return (
    <span className="hint" data-testid="drawer-spread">
      <span className={spread < 0 ? 'spread-down' : 'spread-up'}>{formatSpreadBps(spread)}</span> over the{' '}
      {formatBps(baseRateBps)} base rate
    </span>
  );
}

function DrawerReal({ aer, cpiBps }: { aer: string; cpiBps: number | null }) {
  const real = realRateBps(parsePercentToBps(aer), cpiBps);
  if (real == null || cpiBps == null) return null;
  return (
    <span className="hint" data-testid="drawer-real">
      Real rate after inflation{' '}
      <span className={real < 0 ? 'spread-down' : 'spread-up'}>{formatSignedRate(real)}</span> (CPI{' '}
      {formatBps(cpiBps)})
    </span>
  );
}
