import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BENCHMARK_KINDS,
  BENCHMARK_LABELS,
  checkedAgoLabel,
  cpiLabel,
  latestCpi,
  parseSignedPercent,
  formatBps,
  isBenchmarkStale,
  latestReferenceRate,
  londonDate,
  parsePercentToBps,
  type ReferenceRateKind,
} from '@finance/shared';
import { useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Landmark, RefreshCw, ThermometerSun, Trophy } from 'lucide-react';
import { DateField, MonthField } from '../components/date-field/DateField';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';
import { ApiError } from '../sheet/api';
import { REFERENCE_RATES_KEY, loadReferenceRates, refreshBaseRate, refreshCpi, saveReferenceRate } from '../rates/api';

const REFRESH_MESSAGES = {
  updated: 'Base rate updated from the Bank of England.',
  unchanged: 'The Bank of England rate has not changed.',
  failed: 'The Bank of England could not be reached. Your last value is kept; you can enter it below.',
} as const;

export function RateSettings() {
  const queryClient = useQueryClient();
  const today = londonDate();
  const rates = useQuery({ queryKey: REFERENCE_RATES_KEY, queryFn: loadReferenceRates });
  const [refreshStatus, setRefreshStatus] = useState<string | null>(null);
  const refresh = useMutation({
    mutationFn: refreshBaseRate,
    onSuccess: async (result) => {
      setRefreshStatus(REFRESH_MESSAGES[result.status]);
      await queryClient.invalidateQueries({ queryKey: REFERENCE_RATES_KEY });
    },
    onError: () => setRefreshStatus(REFRESH_MESSAGES.failed),
  });
  const base = rates.data ? latestReferenceRate(rates.data, 'boe_base', today) : null;

  return (
    <>
      <section className="panel rate-settings-panel" aria-labelledby="base-rate-heading" data-testid="base-rate-settings">
        <header className="panel-head">
          <h2 id="base-rate-heading">
            <Landmark size={16} aria-hidden="true" /> Bank of England base rate
          </h2>
          <AnimatedButton
            variant="outline"
            size="sm"
            data-testid="base-rate-refresh"
            disabled={refresh.isPending}
            onClick={() => {
              setRefreshStatus(null);
              refresh.mutate();
            }}
          >
            <RefreshCw size={14} className={refresh.isPending ? 'refreshing' : undefined} />
            {refresh.isPending ? 'Checking…' : 'Refresh'}
          </AnimatedButton>
        </header>
        <p className="hint">
          Fetched from the Bank of England database (series IUDBEDR) when you refresh. If that fails, enter the
          rate yourself.
        </p>
        {rates.isPending ? <p className="hint">Loading…</p> : null}
        {rates.isError ? (
          <p role="alert" className="form-error">
            Could not load your saved rates.
          </p>
        ) : null}
        {rates.data ? (
          <p className="settings-current" data-testid="base-rate-current">
            {base ? (
              <>
                <strong>{formatBps(base.rateBps)}</strong> since {base.effectiveFrom}
              </>
            ) : (
              'No base rate saved yet.'
            )}
          </p>
        ) : null}
        <AnimatePresence>
          {refreshStatus ? (
            <motion.p
              role="status"
              className="hint"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              {refreshStatus}
            </motion.p>
          ) : null}
        </AnimatePresence>
        <RateForm kind="boe_base" label="Base rate" dateLabel="Effective from" testId="base-rate" today={today} />
      </section>
      <CpiSettings />
      <section className="panel rate-settings-panel" aria-labelledby="benchmark-heading" data-testid="benchmark-settings">
        <header className="panel-head">
          <h2 id="benchmark-heading">
            <Trophy size={16} aria-hidden="true" /> Best available rates
          </h2>
        </header>
        <p className="hint">
          There is no free best-buy feed, so enter the top AER you can find for each kind of account and the day you
          checked. These drive the cost of idle cash on the dashboard.
        </p>
        <div className="benchmark-list">
          {BENCHMARK_KINDS.map((kind) => {
            const current = rates.data ? latestReferenceRate(rates.data, kind, today) : null;
            const stale = current ? isBenchmarkStale(current.effectiveFrom, today) : false;
            return (
              <div key={kind} className="benchmark-row" data-testid={`benchmark-${kind}`}>
                <div className="benchmark-current">
                  <strong>{BENCHMARK_LABELS[kind]}</strong>
                  <span data-testid={`benchmark-checked-${kind}`} className={stale ? 'warn' : 'hint'}>
                    {current
                      ? `${formatBps(current.rateBps)} · ${checkedAgoLabel(current.effectiveFrom, today)}${stale ? ' · worth rechecking' : ''}`
                      : 'Not set'}
                  </span>
                </div>
                <RateForm
                  kind={kind}
                  label={`${BENCHMARK_LABELS[kind]} best AER`}
                  dateLabel="Checked on"
                  testId={`benchmark-${kind}`}
                  today={today}
                  compact
                />
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

function RateForm({
  kind,
  label,
  dateLabel,
  testId,
  today,
  compact = false,
}: {
  kind: ReferenceRateKind;
  label: string;
  dateLabel: string;
  testId: string;
  today: string;
  compact?: boolean;
}) {
  const queryClient = useQueryClient();
  const [rate, setRate] = useState('');
  const [date, setDate] = useState(today);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const save = useMutation({
    mutationFn: saveReferenceRate,
    onSuccess: async (saved) => {
      setRate('');
      setMessage({ tone: 'ok', text: `Saved ${formatBps(saved.rateBps)}.` });
      await queryClient.invalidateQueries({ queryKey: REFERENCE_RATES_KEY });
    },
    onError: (error) =>
      setMessage({ tone: 'error', text: error instanceof ApiError ? error.message : 'Could not save the rate.' }),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const rateBps = parsePercentToBps(rate);
    if (rateBps == null) {
      setMessage({ tone: 'error', text: 'Enter a rate like 4.75' });
      return;
    }
    if (!date || date > today) {
      setMessage({ tone: 'error', text: 'Choose a date on or before today.' });
      return;
    }
    setMessage(null);
    save.mutate({ kind, rateBps, effectiveFrom: date });
  }

  return (
    <form className={compact ? 'rate-form compact' : 'rate-form'} onSubmit={submit} noValidate>
      <label>
        {label} (%)
        <input
          value={rate}
          inputMode="decimal"
          placeholder="4.75"
          data-testid={`${testId}-input`}
          onChange={(event) => setRate(event.target.value)}
        />
      </label>
      <label>
        {dateLabel}
        <DateField
          value={date}
          max={today}
          data-testid={`${testId}-date`}
          onChange={(event) => setDate(event.target.value)}
          required
        />
      </label>
      <Button type="submit" variant="outline" disabled={save.isPending} data-testid={`${testId}-save`}>
        {save.isPending ? 'Saving…' : 'Save'}
      </Button>
      {message ? (
        <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'form-error' : 'hint'}>
          {message.text}
        </p>
      ) : null}
    </form>
  );
}

const CPI_MESSAGES = {
  updated: 'CPI updated from the ONS.',
  unchanged: 'No new CPI figure from the ONS yet.',
  failed: 'The ONS could not be reached. Your last figure is kept; you can enter it below.',
} as const;

function CpiSettings() {
  const queryClient = useQueryClient();
  const today = londonDate();
  const rates = useQuery({ queryKey: REFERENCE_RATES_KEY, queryFn: loadReferenceRates });
  const cpi = rates.data ? latestCpi(rates.data, today) : null;
  const [status, setStatus] = useState<string | null>(null);
  const [rate, setRate] = useState('');
  const [month, setMonth] = useState(today.slice(0, 7));
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const refresh = useMutation({
    mutationFn: refreshCpi,
    onSuccess: async (result) => {
      setStatus(CPI_MESSAGES[result.status]);
      await queryClient.invalidateQueries({ queryKey: REFERENCE_RATES_KEY });
    },
    onError: () => setStatus(CPI_MESSAGES.failed),
  });
  const save = useMutation({
    mutationFn: saveReferenceRate,
    onSuccess: async () => {
      setRate('');
      setMessage({ tone: 'ok', text: 'CPI saved.' });
      await queryClient.invalidateQueries({ queryKey: REFERENCE_RATES_KEY });
    },
    onError: (error) =>
      setMessage({ tone: 'error', text: error instanceof ApiError ? error.message : 'Could not save CPI.' }),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const rateBps = parseSignedPercent(rate);
    if (rateBps == null) return setMessage({ tone: 'error', text: 'Enter CPI like 3.1 or -0.1' });
    if (!/^\d{4}-\d{2}$/.test(month) || month > today.slice(0, 7))
      return setMessage({ tone: 'error', text: 'Choose a month up to this one.' });
    setMessage(null);
    save.mutate({ kind: 'cpi_annual', rateBps, effectiveFrom: `${month}-01` });
  }
  return (
    <section className="panel rate-settings-panel" aria-labelledby="cpi-heading" data-testid="cpi-settings">
      <header className="panel-head">
        <h2 id="cpi-heading">
          <ThermometerSun size={16} aria-hidden="true" /> Inflation (CPI)
        </h2>
        <AnimatedButton
          variant="outline"
          size="sm"
          data-testid="cpi-refresh"
          disabled={refresh.isPending}
          onClick={() => {
            setStatus(null);
            refresh.mutate();
          }}
        >
          <RefreshCw size={14} className={refresh.isPending ? 'refreshing' : undefined} />
          {refresh.isPending ? 'Checking…' : 'Refresh'}
        </AnimatedButton>
      </header>
      <p className="hint">
        The ONS CPI annual rate (series D7G7) turns each AER into a real rate after inflation. Refresh pulls the last
        two years; enter a month yourself if the ONS is unavailable.
      </p>
      {rates.data ? (
        <p className="settings-current" data-testid="cpi-current">
          {cpi ? <strong>{cpiLabel(cpi)}</strong> : 'No CPI saved yet.'}
        </p>
      ) : null}
      {status ? (
        <p role="status" className="hint">
          {status}
        </p>
      ) : null}
      <form className="rate-form" onSubmit={submit} noValidate>
        <label>
          CPI annual rate (%)
          <input value={rate} inputMode="text" placeholder="3.1" data-testid="cpi-input" onChange={(event) => setRate(event.target.value)} />
        </label>
        <label>
          Month it covers
          <MonthField value={month} max={today.slice(0, 7)} data-testid="cpi-month" onChange={(event) => setMonth(event.target.value)} />
        </label>
        <Button type="submit" variant="outline" disabled={save.isPending} data-testid="cpi-save">
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
        {message ? (
          <p role={message.tone === 'error' ? 'alert' : 'status'} className={message.tone === 'error' ? 'form-error' : 'hint'}>
            {message.text}
          </p>
        ) : null}
      </form>
    </section>
  );
}
