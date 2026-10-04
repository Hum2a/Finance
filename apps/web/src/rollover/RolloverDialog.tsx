import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ACCOUNT_TYPES,
  defaultMovedOn,
  formatPence,
  parsePercentToBps,
  parsePoundsToPence,
  projectedMaturityBalance,
  type AccountOverviewRow,
  type AccountType,
  type RolloverRequest,
} from '@finance/shared';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { DateField } from '../components/date-field/DateField';
import { Dialog } from '../components/ui/dialog';
import { UnitField } from '../components/ui/UnitField';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';
import { ApiError, loadProviders, request } from '../sheet/api';
import { penceToPoundsInput, lockedIsaType } from '../sheet/account-form';
import { TYPE_LABELS } from '../sheet/model';
import { loadContributions, loadRates } from '../planning/api';

const NEW = '__new__';

export function RolloverDialog({
  row,
  rows,
  asOf,
  onClose,
  onDone,
}: {
  row: AccountOverviewRow;
  rows: readonly AccountOverviewRow[];
  asOf: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const rates = useQuery({ queryKey: ['rates'], queryFn: loadRates });
  const contributions = useQuery({ queryKey: ['contributions'], queryFn: loadContributions });
  const providers = useQuery({ queryKey: ['providers'], queryFn: loadProviders });
  const maturesOn = row.account.maturesOn ?? asOf;
  const projected = useMemo(
    () =>
      projectedMaturityBalance({
        type: row.account.type,
        maturesOn,
        latestBalancePence: row.latestBalancePence,
        latestRecordedOn: row.latestRecordedOn,
        rates: (rates.data ?? []).filter((rate) => rate.accountId === row.account.id),
        deposits: (contributions.data ?? [])
          .filter((entry) => entry.accountId === row.account.id && !entry.isPlanned && entry.amountPence > 0 && entry.kind !== 'interest')
          .map((entry) => ({ contributedOn: entry.contributedOn, amountPence: entry.amountPence })),
      }),
    [row, maturesOn, rates.data, contributions.data],
  );
  const destinations = rows.filter(
    (other) => other.account.id !== row.account.id && other.account.status === 'active',
  );
  const [final, setFinal] = useState('');
  const [edited, setEdited] = useState(false);
  const [movedOn, setMovedOn] = useState(defaultMovedOn(maturesOn, asOf));
  const [logInterest, setLogInterest] = useState(true);
  const [destination, setDestination] = useState(destinations[0]?.account.id ?? NEW);
  const [isaTransfer, setIsaTransfer] = useState(true);
  const [newName, setNewName] = useState('Easy Access Saver');
  const [newType, setNewType] = useState<AccountType>('easy_access');
  const [newProvider, setNewProvider] = useState(row.account.providerId);
  const [newAer, setNewAer] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!edited && projected != null) setFinal(penceToPoundsInput(projected));
  }, [projected, edited]);

  const target = destinations.find((other) => other.account.id === destination);
  const newIsa = lockedIsaType(newType);
  const bothIsa =
    row.account.isIsa && row.account.isaType !== 'lifetime' && (destination === NEW ? newIsa != null && newIsa !== 'lifetime' : target?.account.isIsa && target.account.isaType !== 'lifetime');

  const save = useMutation({
    mutationFn: (input: RolloverRequest) =>
      request(`/api/accounts/${encodeURIComponent(row.account.id)}/rollover`, { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['overview'] });
      await queryClient.invalidateQueries({ queryKey: ['contributions'] });
      await queryClient.invalidateQueries({ queryKey: ['rates'] });
      onDone(`${row.account.name} rolled over.`);
      onClose();
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : 'Could not complete the rollover.'),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const finalBalancePence = parsePoundsToPence(final);
    if (finalBalancePence == null || finalBalancePence < 0) return setError('Enter the final balance like 10,450.00');
    if (!movedOn || movedOn < maturesOn || movedOn > asOf) return setError(`Choose a date from ${maturesOn} to today.`);
    const aerBps = newAer.trim() ? parsePercentToBps(newAer) : null;
    if (destination === NEW) {
      if (!newName.trim()) return setError('Name the new account.');
      if (newAer.trim() && aerBps == null) return setError('Enter an AER like 4.50');
    }
    setError(null);
    save.mutate({
      finalBalancePence,
      movedOn,
      logInterest,
      isIsaTransfer: Boolean(bothIsa && isaTransfer),
      destinationAccountId: destination === NEW ? null : destination,
      newAccount:
        destination === NEW
          ? {
              providerId: newProvider,
              name: newName.trim(),
              type: newType,
              isIsa: newIsa != null,
              isaType: newIsa,
              isFlexibleIsa: false,
              maturesOn: null,
              aerBps,
            }
          : null,
    });
  }

  return (
    <Dialog
      open
      drawer
      onClose={onClose}
      title="Matured – what next?"
      description={`${row.provider.name} ${row.account.name} matured on ${maturesOn}. Record the final balance and where the money went.`}
      testId="rollover-dialog"
    >
      <form className="activity-form" onSubmit={submit} noValidate>
        <div className="form-pair">
          <label>
            Final balance with interest
            <UnitField
              unit="£"
              value={final}
              data-testid="rollover-final"
              placeholder="1,234.56"
              onChange={(value) => {
                setEdited(true);
                setFinal(value);
              }}
            />
            <span className="hint">
              {projected == null ? 'No projection without a balance.' : `Projected ${formatPence(projected)}. Use the figure from your statement.`}
            </span>
          </label>
          <label>
            Money moved on
            <DateField value={movedOn} min={maturesOn} max={asOf} data-testid="rollover-date" onChange={(event) => setMovedOn(event.target.value)} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={logInterest} data-testid="rollover-log-interest" onChange={(event) => setLogInterest(event.target.checked)} />
          Log the interest earned at maturity
        </label>
        <label>
          Move the money to
          <select value={destination} data-testid="rollover-destination" onChange={(event) => setDestination(event.target.value)}>
            {destinations.map((other) => (
              <option key={other.account.id} value={other.account.id}>
                {other.provider.name} {other.account.name}
              </option>
            ))}
            <option value={NEW}>Open a new account…</option>
          </select>
        </label>
        {destination === NEW ? (
          <fieldset className="goal-accounts" data-testid="rollover-new-account">
            <legend>New account</legend>
            <div className="form-pair">
              <label>
                Provider
                <select value={newProvider} onChange={(event) => setNewProvider(event.target.value)}>
                  {(providers.data ?? [])
                    .filter((provider) => provider.archivedAt == null)
                    .map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Type
                <select value={newType} onChange={(event) => setNewType(event.target.value as AccountType)}>
                  {ACCOUNT_TYPES.filter((type) => type !== 'regular_saver' && type !== 'fixed_term').map((type) => (
                    <option key={type} value={type}>
                      {TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="form-pair">
              <label>
                Account name
                <input value={newName} data-testid="rollover-new-name" onChange={(event) => setNewName(event.target.value)} />
              </label>
              <label>
                AER
                <UnitField
                  unit="%"
                  value={newAer}
                  placeholder="4.50"
                  data-testid="rollover-new-aer"
                  onChange={setNewAer}
                />
              </label>
            </div>
          </fieldset>
        ) : null}
        {bothIsa ? (
          <label className="check">
            <input type="checkbox" checked={isaTransfer} onChange={(event) => setIsaTransfer(event.target.checked)} />
            This is an ISA transfer (it does not use this year's allowance)
          </label>
        ) : null}
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        <div className="form-actions">
          <AnimatedButton type="submit" disabled={save.isPending} data-testid="rollover-confirm">
            {save.isPending ? 'Rolling over…' : 'Confirm rollover'}
          </AnimatedButton>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
