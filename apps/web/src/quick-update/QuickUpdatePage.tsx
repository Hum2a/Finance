import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  QUICK_UPDATE_DEFAULT_DAYS,
  calendarDaysBetween,
  creditCardFigures,
  formatPence,
  needsConfirmation,
  parsePoundsToPence,
  quickUpdateQueue,
  quickUpdateTotals,
  type AccountOverviewRow,
  type CreditCard,
  type CreditOverview,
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
import { loadCredit, saveCardBalances } from '../credit/api';
import { useReducedMotion } from '../hooks/use-reduced-motion';

const DAYS_KEY = 'finance.quick-update.days';
const DRAFT_KEY = 'finance.quick-update.draft';
const SWIPE_PX = 90;

type Step = { kind: 'account' | 'card'; id: string };
type Draft = {
  steps: Step[];
  index: number;
  updates: Record<string, number>;
  cardUpdates: Record<string, number>;
};
type CardItem = { card: CreditCard; checkpointOn: string; balancePence: number | null };
type SummaryResult = ReturnType<typeof quickUpdateTotals> & {
  cardUpdatedCount: number;
  cardDebtBeforePence: number;
  cardDebtAfterPence: number;
};

/**
 * Step through accounts and credit cards that need a balance. Edits are kept
 * in session storage and saved at the end (`POST /api/balances/bulk` for
 * accounts, `POST /api/credit/balances/bulk` for cards), so nothing is
 * recorded until the whole session is finished.
 */
export function QuickUpdatePage() {
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => loadOverview() });
  const credit = useQuery({ queryKey: ['credit'], queryFn: loadCredit });
  const [days, setDays] = useState(() => readNumber(DAYS_KEY) ?? QUICK_UPDATE_DEFAULT_DAYS);
  const [includeAll, setIncludeAll] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(() => readDraft());
  const [result, setResult] = useState<SummaryResult | null>(null);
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
  const cardQueue = useMemo(
    () => (credit.data ? quickUpdateCards(credit.data, days, includeAll) : []),
    [credit.data, days, includeAll],
  );
  const total = queue.length + cardQueue.length;

  function start() {
    try {
      localStorage.setItem(DAYS_KEY, String(days));
    } catch {
      // Optional.
    }
    setDraft({
      steps: [
        ...queue.map((row): Step => ({ kind: 'account', id: row.account.id })),
        ...cardQueue.map((item): Step => ({ kind: 'card', id: item.card.id })),
      ],
      index: 0,
      updates: {},
      cardUpdates: {},
    });
  }

  return (
    <motion.div className="sheet quick-update" data-testid="quick-update" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">A MINUTE, NOT AN HOUR</p>
          <h1>
            Quick update<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">One account or credit card at a time, just the ones that need it.</p>
        </div>
      </header>
      {overview.isPending || credit.isPending ? (
        <p className="sheet-status">Loading accounts and credit cards…</p>
      ) : null}
      {overview.isError ? (
        <p role="alert" className="sheet-status">
          Could not load your accounts.
        </p>
      ) : null}
      {credit.isError ? (
        <p role="alert" className="sheet-status">
          Could not load your credit cards, so they are left out of this update.
        </p>
      ) : null}
      {result ? <Summary result={result} /> : null}
      {overview.data && !credit.isPending && !draft && !result ? (
        <section className="panel quick-start" aria-labelledby="quick-start-heading">
          <h2 id="quick-start-heading">
            {total === 0
              ? 'Everything is up to date'
              : cardQueue.length === 0
                ? `${queue.length} account${queue.length === 1 ? '' : 's'} to update`
                : queue.length === 0
                  ? `${cardQueue.length} credit card${cardQueue.length === 1 ? '' : 's'} to update`
                  : `${total} balances to update`}
          </h2>
          {queue.length > 0 && cardQueue.length > 0 ? (
            <p className="hint">
              {queue.length} account{queue.length === 1 ? '' : 's'} · {cardQueue.length} credit
              card{cardQueue.length === 1 ? '' : 's'}
            </p>
          ) : null}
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
              Include every account and card
            </label>
          </div>
          <AnimatedButton disabled={total === 0} onClick={start} data-testid="quick-start">
            <Zap size={16} /> Start
          </AnimatedButton>
          {total === 0 ? (
            <Button variant="ghost" asChild>
              <Link to="/">Back to accounts</Link>
            </Button>
          ) : null}
        </section>
      ) : null}
      {overview.data && !credit.isPending && draft ? (
        <Session
          rows={rows}
          credit={credit.data}
          draft={draft}
          onDraft={setDraft}
          onFinished={setResult}
          asOf={asOf!}
        />
      ) : null}
    </motion.div>
  );
}

function Session({
  rows,
  credit,
  draft,
  onDraft,
  onFinished,
  asOf,
}: {
  rows: readonly AccountOverviewRow[];
  credit: CreditOverview | undefined;
  draft: Draft;
  onDraft: (draft: Draft | null) => void;
  onFinished: (result: SummaryResult) => void;
  asOf: string;
}) {
  const byId = new Map(rows.map((row) => [row.account.id, row]));
  const cardById = new Map(
    (credit?.cards ?? []).map((card) => [card.id, cardItem(card, credit!)]),
  );
  type Resolved =
    | { kind: 'account'; row: AccountOverviewRow }
    | { kind: 'card'; item: CardItem };
  const queue = draft.steps.flatMap((step): Resolved[] => {
    if (step.kind === 'account') {
      const row = byId.get(step.id);
      return row ? [{ kind: 'account', row }] : [];
    }
    const item = cardById.get(step.id);
    return item ? [{ kind: 'card', item }] : [];
  });
  const current = queue[draft.index];
  const changed =
    Object.keys(draft.updates).length + Object.keys(draft.cardUpdates).length;
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: async () => {
      // Sequential, and each bulk call replaces a same-day balance, so
      // retrying after a failure cannot double-record either side.
      const accounts = Object.entries(draft.updates).map(([id, pence]) => ({
        account_id: id,
        balance_pence: pence,
        recorded_on: asOf,
      }));
      if (accounts.length) await saveBalances(accounts);
      const cards = Object.entries(draft.cardUpdates).map(([id, pence]) => ({
        card_id: id,
        recorded_on: credit?.asOf ?? asOf,
        balance_pence: pence,
        source: 'manual' as const,
      }));
      if (cards.length) await saveCardBalances(cards);
    },
    onSuccess: async () => {
      onFinished(summarise(rows, credit, draft));
      onDraft(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
        queryClient.invalidateQueries({ queryKey: ['credit'] }),
      ]);
    },
  });

  if (!current)
    return (
      <section className="panel quick-finish" aria-labelledby="quick-finish-heading">
        <h2 id="quick-finish-heading">
          {changed === 0 ? 'Nothing changed' : `Save ${changed} balance${changed === 1 ? '' : 's'}`}
        </h2>
        <p className="hint">
          {Object.keys(draft.updates).length} account
          {Object.keys(draft.updates).length === 1 ? '' : 's'} ·{' '}
          {Object.keys(draft.cardUpdates).length} credit card
          {Object.keys(draft.cardUpdates).length === 1 ? '' : 's'}. Balances are recorded for
          today ({asOf}). A balance already recorded today is replaced.
        </p>
        {save.isError ? (
          <p role="alert" className="form-error">
            {save.error instanceof ApiError ? save.error.message : 'Could not save. Your entries are kept; try again.'}
          </p>
        ) : null}
        <div className="form-actions">
          <AnimatedButton
            data-testid="quick-save-all"
            disabled={save.isPending || changed === 0}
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
      <div className="quick-progress" aria-label={`Step ${draft.index + 1} of ${queue.length}`}>
        <span className="hint">
          {draft.index + 1} of {queue.length}
          {current.kind === 'card' ? ' · credit card' : ''}
        </span>
        <div className="bar">
          <motion.span animate={{ width: `${(draft.index / queue.length) * 100}%` }} />
        </div>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {current.kind === 'account' ? (
          <AccountCard
            key={`account-${current.row.account.id}`}
            row={current.row}
            asOf={asOf}
            saved={draft.updates[current.row.account.id]}
            onSave={(pence) =>
              onDraft({
                ...draft,
                index: draft.index + 1,
                updates: { ...draft.updates, [current.row.account.id]: pence },
              })
            }
            onSkip={() => onDraft({ ...draft, index: draft.index + 1 })}
          />
        ) : (
          <CreditCardStep
            key={`card-${current.item.card.id}`}
            item={current.item}
            asOf={credit?.asOf ?? asOf}
            saved={draft.cardUpdates[current.item.card.id]}
            onSave={(pence) =>
              onDraft({
                ...draft,
                index: draft.index + 1,
                cardUpdates: { ...draft.cardUpdates, [current.item.card.id]: pence },
              })
            }
            onSkip={() => onDraft({ ...draft, index: draft.index + 1 })}
          />
        )}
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
  const previous = row.latestBalancePence;
  return (
    <BalanceStep
      id={row.account.id}
      title={row.account.name}
      subtitle={row.provider.name}
      logoName={row.provider.name}
      lastLabel={`Last balance ${
        previous == null ? 'not recorded yet' : `${formatPence(previous)} on ${row.latestRecordedOn}`
      }`}
      previous={previous}
      inputLabel={`Balance today (${asOf})`}
      saved={saved}
      onSave={onSave}
      onSkip={onSkip}
      needsCheck={(parsed) => needsConfirmation(previous, parsed, row.account.type)}
      checkReason={(change) =>
        row.account.type === 'regular_saver' && change != null && change < 0
          ? 'fall in a regular saver'
          : 'change of more than 20%'
      }
      changeIsBad={(change) => change < 0}
      errorLabel="Enter the balance like 1,250.50"
    />
  );
}

function CreditCardStep({
  item,
  asOf,
  saved,
  onSave,
  onSkip,
}: {
  item: CardItem;
  asOf: string;
  saved: number | undefined;
  onSave: (pence: number) => void;
  onSkip: () => void;
}) {
  const { card, checkpointOn, balancePence: previous } = item;
  const last =
    previous == null
      ? 'not recorded yet'
      : previous < 0
        ? `${formatPence(-previous)} in credit`
        : `${formatPence(previous)} owed`;
  return (
    <BalanceStep
      id={card.id}
      title={card.name}
      subtitle={`${card.issuer} · credit card · limit ${formatPence(card.creditLimitPence)}`}
      logoName={card.issuer}
      lastLabel={`Last balance ${last} · checked ${checkpointOn}`}
      previous={previous}
      inputLabel={`Balance owed today (${asOf})`}
      note="Use a negative amount, like -25.00, if the card is in credit."
      saved={saved}
      onSave={onSave}
      onSkip={onSkip}
      // A card moving off £0 is ordinary spending, not a likely typo.
      needsCheck={(parsed) =>
        needsConfirmation(previous === 0 ? null : previous, parsed, 'credit_card')
      }
      checkReason={() => 'change of more than 20%'}
      changeIsBad={(change) => change > 0}
      errorLabel="Enter the balance owed like 1,250.50, or -25.00 if the card is in credit"
    />
  );
}

function BalanceStep({
  id,
  title,
  subtitle,
  logoName,
  lastLabel,
  previous,
  inputLabel,
  note,
  saved,
  onSave,
  onSkip,
  needsCheck,
  checkReason,
  changeIsBad,
  errorLabel,
}: {
  id: string;
  title: string;
  subtitle: string;
  logoName: string;
  lastLabel: string;
  previous: number | null;
  inputLabel: string;
  note?: string;
  saved: number | undefined;
  onSave: (pence: number) => void;
  onSkip: () => void;
  needsCheck: (parsed: number) => boolean;
  checkReason: (change: number | null) => string;
  changeIsBad: (change: number) => boolean;
  errorLabel: string;
}) {
  const reduced = useReducedMotion();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(saved == null ? '' : (saved / 100).toFixed(2));
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const parsed = value.trim() ? parsePoundsToPence(value) : null;
  const change = parsed != null && previous != null ? parsed - previous : null;
  useEffect(() => input.current?.focus(), []);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (parsed == null) {
      setError(errorLabel);
      return;
    }
    if (!confirming && needsCheck(parsed)) {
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
      data-testid={`quick-card-${id}`}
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
        <BankLogo name={logoName} />
        <div>
          <h2>{title}</h2>
          <span className="hint">{subtitle}</span>
        </div>
      </header>
      <p className="hint" data-testid="quick-last">
        {lastLabel}
      </p>
      <label className="quick-input">
        <span>{inputLabel}</span>
        <input
          ref={input}
          value={value}
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          placeholder={previous == null ? '£0.00' : formatPence(previous)}
          aria-describedby={`quick-change-${id}`}
          data-testid="quick-input"
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => {
            setValue(event.target.value);
            setError(null);
            setConfirming(false);
          }}
        />
      </label>
      <p id={`quick-change-${id}`} className={`quick-change${change != null && changeIsBad(change) ? ' down' : ''}`} data-testid="quick-change">
        {change == null ? ' ' : `${change > 0 ? '+' : ''}${formatPence(change)} since last time`}
      </p>
      {note ? <p className="hint">{note}</p> : null}
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      {confirming ? (
        <p role="alert" className="quick-confirm" data-testid="quick-confirm">
          Is this right? That is a {checkReason(change)}. Press Save again to keep it.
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

function Summary({ result }: { result: SummaryResult }) {
  const parts = [
    result.updatedCount
      ? `${result.updatedCount} account${result.updatedCount === 1 ? '' : 's'}`
      : null,
    result.cardUpdatedCount
      ? `${result.cardUpdatedCount} credit card${result.cardUpdatedCount === 1 ? '' : 's'}`
      : null,
  ].filter(Boolean);
  const cardChange = result.cardDebtAfterPence - result.cardDebtBeforePence;
  return (
    <section className="panel quick-finish" aria-labelledby="quick-done-heading" data-testid="quick-summary">
      <h2 id="quick-done-heading">
        <CheckCircle2 size={18} aria-hidden="true" /> {parts.join(' and ')} updated
      </h2>
      {result.updatedCount > 0 ? (
        <dl className="goal-figures">
          <div>
            <dt>Savings before</dt>
            <dd data-testid="quick-before">{formatPence(result.beforePence)}</dd>
          </div>
          <div>
            <dt>Savings after</dt>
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
      ) : null}
      {result.cardUpdatedCount > 0 ? (
        <dl className="goal-figures">
          <div>
            <dt>Card debt before</dt>
            <dd data-testid="quick-card-before">{formatPence(result.cardDebtBeforePence)}</dd>
          </div>
          <div>
            <dt>Card debt after</dt>
            <dd data-testid="quick-card-after">
              <MoneyTicker pence={result.cardDebtAfterPence} />
            </dd>
          </div>
          <div>
            <dt>Change</dt>
            <dd data-testid="quick-card-change" className={cardChange > 0 ? 'down' : undefined}>
              {cardChange > 0 ? '+' : ''}
              {formatPence(cardChange)}
            </dd>
          </div>
        </dl>
      ) : null}
      <div className="form-actions">
        <Button asChild>
          <Link to="/" data-testid="quick-back">
            Back to accounts
          </Link>
        </Button>
        {result.cardUpdatedCount > 0 ? (
          <Button variant="ghost" asChild>
            <Link to="/cards">Credit cards</Link>
          </Button>
        ) : null}
        <Button variant="ghost" asChild>
          <Link to="/dashboard">Dashboard</Link>
        </Button>
      </div>
    </section>
  );
}

/** Latest day the card balance was confirmed: opening, a statement, or a manual checkpoint. */
function cardItem(card: CreditCard, credit: CreditOverview): CardItem {
  const snapshots = credit.balanceSnapshots ?? [];
  const checkpointOn = [
    card.openingRecordedOn,
    ...credit.statements.filter((row) => row.cardId === card.id).map((row) => row.statementOn),
    ...snapshots.filter((row) => row.cardId === card.id).map((row) => row.recordedOn),
  ]
    .filter((date) => date <= credit.asOf)
    .sort()
    .at(-1) ?? card.openingRecordedOn;
  return {
    card,
    checkpointOn,
    balancePence: creditCardFigures(
      card,
      credit.entries,
      credit.statements,
      credit.asOf,
      snapshots,
    ).balancePence,
  };
}

/**
 * Active, non-archived cards whose last confirmed balance is at least
 * `olderThanDays` old (or every such card with `includeAll`), oldest first.
 */
function quickUpdateCards(
  credit: CreditOverview,
  olderThanDays: number,
  includeAll: boolean,
): CardItem[] {
  return credit.cards
    .filter((card) => card.status === 'active' && !card.archivedAt)
    .map((card) => cardItem(card, credit))
    .filter(
      (item) =>
        includeAll || calendarDaysBetween(item.checkpointOn, credit.asOf) >= olderThanDays,
    )
    .sort(
      (left, right) =>
        left.checkpointOn.localeCompare(right.checkpointOn) ||
        left.card.name.localeCompare(right.card.name),
    );
}

function summarise(
  rows: readonly AccountOverviewRow[],
  credit: CreditOverview | undefined,
  draft: Draft,
): SummaryResult {
  const snapshots = credit?.balanceSnapshots ?? [];
  let cardDebtBeforePence = 0;
  let cardDebtAfterPence = 0;
  for (const card of credit?.cards ?? []) {
    const debt = creditCardFigures(
      card,
      credit!.entries,
      credit!.statements,
      credit!.asOf,
      snapshots,
    ).debtPence;
    cardDebtBeforePence += debt;
    const updated = draft.cardUpdates[card.id];
    cardDebtAfterPence += updated == null ? debt : Math.max(0, updated);
  }
  return {
    ...quickUpdateTotals(rows, draft.updates),
    cardUpdatedCount: Object.keys(draft.cardUpdates).length,
    cardDebtBeforePence,
    cardDebtAfterPence,
  };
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
    const value = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null') as
      | (Partial<Draft> & { ids?: unknown })
      | null;
    if (!value || typeof value.index !== 'number' || !value.updates) return null;
    // Drafts saved before credit cards joined the flow hold account ids only.
    const steps = Array.isArray(value.steps)
      ? value.steps.filter(
          (step): step is Step =>
            !!step &&
            (step.kind === 'account' || step.kind === 'card') &&
            typeof step.id === 'string',
        )
      : Array.isArray(value.ids)
        ? value.ids
            .filter((id): id is string => typeof id === 'string')
            .map((id): Step => ({ kind: 'account', id }))
        : null;
    if (!steps) return null;
    return {
      steps,
      index: value.index,
      updates: value.updates,
      cardUpdates: value.cardUpdates ?? {},
    };
  } catch {
    return null;
  }
}
