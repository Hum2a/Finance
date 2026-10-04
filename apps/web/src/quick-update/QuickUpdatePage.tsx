import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  QUICK_UPDATE_DEFAULT_DAYS,
  formatPence,
  needsConfirmation,
  parsePoundsToPence,
  quickUpdateQueue,
  quickUpdateTotals,
  type AccountOverviewRow,
} from '@finance/shared';
import { AnimatePresence, motion, type PanInfo } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, CheckCircle2, Copy, SkipForward, Zap } from 'lucide-react';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';
import { BankLogo } from '../components/bank-logo';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { ApiError, loadOverview, saveBalances } from '../sheet/api';
import { useReducedMotion } from '../hooks/use-reduced-motion';

const DAYS_KEY = 'finance.quick-update.days';
const DRAFT_KEY = 'finance.quick-update.draft';
const SWIPE_PX = 90;

type Draft = { ids: string[]; index: number; updates: Record<string, number> };

/**
 * Step through accounts that need a balance. Edits are kept in session
 * storage and saved in one `POST /api/balances/bulk` call at the end, so the
 * session records a single audit event and either all balances save or none.
 */
export function QuickUpdatePage() {
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => loadOverview() });
  const [days, setDays] = useState(() => readNumber(DAYS_KEY) ?? QUICK_UPDATE_DEFAULT_DAYS);
  const [includeAll, setIncludeAll] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(() => readDraft());
  const [result, setResult] = useState<ReturnType<typeof quickUpdateTotals> | null>(null);
  const rows = overview.data?.accounts ?? [];
  const asOf = overview.data?.asOf;

  useEffect(() => {
    try {
      if (draft) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // The flow still works without storage.
    }
  }, [draft]);

  const queue = useMemo(
    () => (asOf ? quickUpdateQueue(rows, asOf, { olderThanDays: days, includeAll }) : []),
    [rows, asOf, days, includeAll],
  );

  function start() {
    try {
      localStorage.setItem(DAYS_KEY, String(days));
    } catch {
      // Optional.
    }
    setDraft({ ids: queue.map((row) => row.account.id), index: 0, updates: {} });
  }

  return (
    <motion.div className="sheet quick-update" data-testid="quick-update" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">A MINUTE, NOT AN HOUR</p>
          <h1>
            Quick update<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">One account at a time, just the ones that need it.</p>
        </div>
      </header>
      {overview.isPending ? <p className="sheet-status">Loading accounts…</p> : null}
      {overview.isError ? (
        <p role="alert" className="sheet-status">
          Could not load your accounts.
        </p>
      ) : null}
      {result ? <Summary result={result} /> : null}
      {overview.data && !draft && !result ? (
        <section className="panel quick-start" aria-labelledby="quick-start-heading">
          <h2 id="quick-start-heading">
            {queue.length === 0 ? 'Everything is up to date' : `${queue.length} account${queue.length === 1 ? '' : 's'} to update`}
          </h2>
          <div className="form-pair">
            <label>
              Include balances older than (days)
              <input
                type="number"
                min={1}
                max={365}
                inputMode="numeric"
                value={days}
                data-testid="quick-days"
                onChange={(event) => setDays(Math.max(1, Math.min(365, Number(event.target.value) || QUICK_UPDATE_DEFAULT_DAYS)))}
              />
            </label>
            <label className="check">
              <input type="checkbox" checked={includeAll} onChange={(event) => setIncludeAll(event.target.checked)} />
              Include every account
            </label>
          </div>
          <AnimatedButton disabled={queue.length === 0} onClick={start} data-testid="quick-start">
            <Zap size={16} /> Start
          </AnimatedButton>
          {queue.length === 0 ? (
            <Button variant="ghost" asChild>
              <Link to="/">Back to accounts</Link>
            </Button>
          ) : null}
        </section>
      ) : null}
      {overview.data && draft ? (
        <Session rows={rows} draft={draft} onDraft={setDraft} onFinished={setResult} asOf={asOf!} />
      ) : null}
    </motion.div>
  );
}

function Session({
  rows,
  draft,
  onDraft,
  onFinished,
  asOf,
}: {
  rows: readonly AccountOverviewRow[];
  draft: Draft;
  onDraft: (draft: Draft | null) => void;
  onFinished: (result: ReturnType<typeof quickUpdateTotals>) => void;
  asOf: string;
}) {
  const byId = new Map(rows.map((row) => [row.account.id, row]));
  const queue = draft.ids.flatMap((id) => byId.get(id) ?? []);
  const current = queue[draft.index];
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      saveBalances(
        Object.entries(draft.updates).map(([id, pence]) => ({ account_id: id, balance_pence: pence, recorded_on: asOf })),
      ),
    onSuccess: async () => {
      onFinished(quickUpdateTotals(rows, draft.updates));
      onDraft(null);
      await queryClient.invalidateQueries({ queryKey: ['overview'] });
    },
  });

  if (!current)
    return (
      <section className="panel quick-finish" aria-labelledby="quick-finish-heading">
        <h2 id="quick-finish-heading">
          {Object.keys(draft.updates).length === 0 ? 'Nothing changed' : `Save ${Object.keys(draft.updates).length} balances`}
        </h2>
        <p className="hint">Balances are recorded for today ({asOf}). A balance already recorded today is replaced.</p>
        {save.isError ? (
          <p role="alert" className="form-error">
            {save.error instanceof ApiError ? save.error.message : 'Could not save. Your entries are kept; try again.'}
          </p>
        ) : null}
        <div className="form-actions">
          <AnimatedButton
            data-testid="quick-save-all"
            disabled={save.isPending || Object.keys(draft.updates).length === 0}
            onClick={() => save.mutate()}
          >
            <Check size={16} /> {save.isPending ? 'Saving…' : 'Save and finish'}
          </AnimatedButton>
          <Button variant="ghost" onClick={() => onDraft({ ...draft, index: Math.max(0, queue.length - 1) })}>
            Back
          </Button>
          <Button variant="ghost" onClick={() => onDraft(null)}>
            Discard
          </Button>
        </div>
      </section>
    );

  return (
    <>
      <div className="quick-progress" aria-label={`Account ${draft.index + 1} of ${queue.length}`}>
        <span className="hint">
          {draft.index + 1} of {queue.length}
        </span>
        <div className="bar">
          <motion.span animate={{ width: `${(draft.index / queue.length) * 100}%` }} />
        </div>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <AccountCard
          key={current.account.id}
          row={current}
          asOf={asOf}
          saved={draft.updates[current.account.id]}
          onSave={(pence) => onDraft({ ...draft, index: draft.index + 1, updates: { ...draft.updates, [current.account.id]: pence } })}
          onSkip={() => onDraft({ ...draft, index: draft.index + 1 })}
        />
      </AnimatePresence>
    </>
  );
}

function AccountCard({
  row,
  asOf,
  saved,
  onSave,
  onSkip,
}: {
  row: AccountOverviewRow;
  asOf: string;
  saved: number | undefined;
  onSave: (pence: number) => void;
  onSkip: () => void;
}) {
  const reduced = useReducedMotion();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(saved == null ? '' : (saved / 100).toFixed(2));
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const previous = row.latestBalancePence;
  const parsed = value.trim() ? parsePoundsToPence(value) : null;
  const change = parsed != null && previous != null ? parsed - previous : null;
  useEffect(() => input.current?.focus(), []);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (parsed == null) {
      setError('Enter the balance like 1,250.50');
      return;
    }
    if (!confirming && needsConfirmation(previous, parsed, row.account.type)) {
      setConfirming(true);
      return;
    }
    onSave(parsed);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onSkip();
    }
  }

  function onDragEnd(_event: unknown, info: PanInfo) {
    if (info.offset.x > SWIPE_PX) submit();
    else if (info.offset.x < -SWIPE_PX) onSkip();
  }

  return (
    <motion.form
      className="panel quick-card"
      data-testid={`quick-card-${row.account.id}`}
      onSubmit={submit}
      onKeyDown={onKeyDown}
      drag={reduced ? false : 'x'}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.6}
      onDragEnd={onDragEnd}
      initial={reduced ? false : { opacity: 0, x: 40 }}
      animate={{ opacity: 1, x: 0 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, x: -40 }}
      noValidate
    >
      <header className="quick-card-head">
        <BankLogo name={row.provider.name} />
        <div>
          <h2>{row.account.name}</h2>
          <span className="hint">{row.provider.name}</span>
        </div>
      </header>
      <p className="hint" data-testid="quick-last">
        Last balance {previous == null ? 'not recorded yet' : `${formatPence(previous)} on ${row.latestRecordedOn}`}
      </p>
      <label className="quick-input">
        <span>Balance today ({asOf})</span>
        <input
          ref={input}
          value={value}
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          placeholder={previous == null ? '£0.00' : formatPence(previous)}
          aria-describedby={`quick-change-${row.account.id}`}
          data-testid="quick-input"
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => {
            setValue(event.target.value);
            setError(null);
            setConfirming(false);
          }}
        />
      </label>
      <p id={`quick-change-${row.account.id}`} className={`quick-change${change != null && change < 0 ? ' down' : ''}`} data-testid="quick-change">
        {change == null ? ' ' : `${change > 0 ? '+' : ''}${formatPence(change)} since last time`}
      </p>
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      {confirming ? (
        <p role="alert" className="quick-confirm" data-testid="quick-confirm">
          Is this right? That is a {row.account.type === 'regular_saver' && change != null && change < 0 ? 'fall in a regular saver' : 'change of more than 20%'}. Press Save again to keep it.
        </p>
      ) : null}
      <div className="quick-actions">
        <AnimatedButton type="submit" data-testid="quick-save">
          {confirming ? 'Yes, save' : 'Save & next'} <ArrowRight size={16} />
        </AnimatedButton>
        <Button type="button" variant="outline" disabled={previous == null} onClick={() => previous != null && onSave(previous)} data-testid="quick-same">
          <Copy size={14} /> Same as before
        </Button>
        <Button type="button" variant="ghost" onClick={onSkip} data-testid="quick-skip">
          <SkipForward size={14} /> Skip
        </Button>
      </div>
      <p className="hint quick-hint">Enter saves, Escape skips. On a phone, swipe right to save or left to skip.</p>
    </motion.form>
  );
}

function Summary({ result }: { result: ReturnType<typeof quickUpdateTotals> }) {
  return (
    <section className="panel quick-finish" aria-labelledby="quick-done-heading" data-testid="quick-summary">
      <h2 id="quick-done-heading">
        <CheckCircle2 size={18} aria-hidden="true" /> {result.updatedCount} account{result.updatedCount === 1 ? '' : 's'} updated
      </h2>
      <dl className="goal-figures">
        <div>
          <dt>Before</dt>
          <dd data-testid="quick-before">{formatPence(result.beforePence)}</dd>
        </div>
        <div>
          <dt>After</dt>
          <dd data-testid="quick-after">
            <MoneyTicker pence={result.afterPence} />
          </dd>
        </div>
        <div>
          <dt>Change</dt>
          <dd data-testid="quick-total-change" className={result.changePence < 0 ? 'down' : undefined}>
            {result.changePence > 0 ? '+' : ''}
            {formatPence(result.changePence)}
          </dd>
        </div>
      </dl>
      <div className="form-actions">
        <Button asChild>
          <Link to="/" data-testid="quick-back">
            Back to accounts
          </Link>
        </Button>
        <Button variant="ghost" asChild>
          <Link to="/dashboard">Dashboard</Link>
        </Button>
      </div>
    </section>
  );
}

function readNumber(key: string): number | null {
  try {
    const value = Number(localStorage.getItem(key));
    return Number.isInteger(value) && value >= 1 && value <= 365 ? value : null;
  } catch {
    return null;
  }
}

function readDraft(): Draft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as Draft | null;
    return value && Array.isArray(value.ids) && typeof value.index === 'number' && value.updates ? value : null;
  } catch {
    return null;
  }
}
