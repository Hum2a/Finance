import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatPence, parsePoundsToPence, type ForecastSettings as Settings } from '@finance/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { LineChart } from 'lucide-react';
import { Button } from '../components/ui/button';
import { UnitField } from '../components/ui/UnitField';
import { ApiError, loadOverview } from '../sheet/api';
import { FORECAST_SETTINGS_KEY, loadForecastSettings, saveForecastSettings } from '../planning/api';

const BEST = '';

export function ForecastSettings() {
  const queryClient = useQueryClient();
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => loadOverview() });
  const settings = useQuery({ queryKey: FORECAST_SETTINGS_KEY, queryFn: loadForecastSettings });
  const [monthly, setMonthly] = useState('');
  const [monthlyAccount, setMonthlyAccount] = useState('');
  const [destinations, setDestinations] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  useEffect(() => {
    if (!settings.data) return;
    setMonthly(settings.data.monthlyPence ? (settings.data.monthlyPence / 100).toFixed(2) : '');
    setMonthlyAccount(settings.data.monthlyAccountId ?? '');
    setDestinations(settings.data.destinations);
  }, [settings.data]);
  const save = useMutation({
    mutationFn: saveForecastSettings,
    onSuccess: (data) => {
      queryClient.setQueryData(FORECAST_SETTINGS_KEY, data);
      setMessage({ tone: 'ok', text: 'Forecast settings saved.' });
    },
    onError: (error) =>
      setMessage({ tone: 'error', text: error instanceof ApiError ? error.message : 'Could not save forecast settings.' }),
  });
  const rows = overview.data?.accounts ?? [];
  const maturing = rows.filter((row) => row.account.type === 'fixed_term' || row.account.type === 'regular_saver');

  function submit(event: FormEvent) {
    event.preventDefault();
    const monthlyPence = monthly.trim() ? parsePoundsToPence(monthly) : 0;
    if (monthlyPence == null || monthlyPence < 0) return setMessage({ tone: 'error', text: 'Enter a monthly amount like 250' });
    if (monthlyPence > 0 && !monthlyAccount)
      return setMessage({ tone: 'error', text: 'Choose the account the monthly saving goes into.' });
    const next: Settings = {
      monthlyPence,
      monthlyAccountId: monthlyPence > 0 ? monthlyAccount : null,
      destinations: Object.fromEntries(Object.entries(destinations).filter(([, to]) => to !== BEST)),
    };
    setMessage(null);
    save.mutate(next);
  }

  return (
    <section className="panel rate-settings-panel" aria-labelledby="forecast-settings-heading" data-testid="forecast-settings">
      <header className="panel-head">
        <h2 id="forecast-settings-heading">
          <LineChart size={16} aria-hidden="true" /> Forecast
        </h2>
      </header>
      <p className="hint">
        Add a regular monthly saving to the forecast and choose where maturing accounts roll to. Without a choice,
        money moves to your best-paying easy-access account.
      </p>
      {settings.isError ? (
        <p role="alert" className="form-error">
          Could not load forecast settings.
        </p>
      ) : null}
      <form className="activity-form" onSubmit={submit} noValidate>
        <div className="form-pair">
          <label>
            Monthly saving
            <UnitField
              unit="£"
              value={monthly}
              onChange={setMonthly}
              placeholder="250.00"
              data-testid="forecast-monthly"
            />
          </label>
          <label>
            Paid into
            <select value={monthlyAccount} onChange={(event) => setMonthlyAccount(event.target.value)} data-testid="forecast-monthly-account">
              <option value="">Choose an account</option>
              {rows.map((row) => (
                <option key={row.account.id} value={row.account.id}>
                  {row.provider.name} {row.account.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {maturing.length > 0 ? (
          <fieldset className="goal-accounts">
            <legend>When these mature, move the money to</legend>
            {maturing.map((row) => (
              <label key={row.account.id}>
                {row.provider.name} {row.account.name}
                {row.account.maturesOn ? <span className="hint">Matures {row.account.maturesOn}</span> : null}
                <select
                  value={destinations[row.account.id] ?? BEST}
                  onChange={(event) => setDestinations((current) => ({ ...current, [row.account.id]: event.target.value }))}
                >
                  <option value={BEST}>Best easy-access account</option>
                  {rows
                    .filter((other) => other.account.id !== row.account.id)
                    .map((other) => (
                      <option key={other.account.id} value={other.account.id}>
                        {other.provider.name} {other.account.name}
                        {other.latestBalancePence != null ? ` (${formatPence(other.latestBalancePence)})` : ''}
                      </option>
                    ))}
                </select>
              </label>
            ))}
          </fieldset>
        ) : null}
        <div className="form-actions">
          <Button type="submit" variant="outline" disabled={save.isPending || settings.isPending} data-testid="forecast-settings-save">
            {save.isPending ? 'Saving…' : 'Save forecast settings'}
          </Button>
          {message ? (
            <span role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'form-error' : 'hint'}>
              {message.text}
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}
