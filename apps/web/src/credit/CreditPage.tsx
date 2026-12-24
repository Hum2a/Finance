import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  CreditCard as CardIcon,
  Download,
  FileUp,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  CREDIT_ENTRY_LABELS,
  balanceHistoryQuerySchema,
  calendarDaysBetween,
  creditBalance,
  creditCardFigures,
  creditInTransit,
  creditPayoff,
  creditReconciliation,
  creditSpending,
  creditStatementProgress,
  creditTotals,
  eachCalendarDate,
  formatBps,
  formatPence,
  parsePercentToBps,
  parsePoundsToPence,
  type CreditCard,
  type CreditEntry,
  type CreditOverview,
  type CreditStatement,
  type CreditTransferInput,
  type CreditInstallmentPlan,
} from '@finance/shared';
import { Button } from '../components/ui/button';
import { DateField } from '../components/date-field/DateField';
import { Dialog } from '../components/ui/dialog';
import { BankLogo } from '../components/bank-logo';
import { AnimatedButton } from '../components/animate-ui/button';
import { AnimatedTabs, TabPanel } from '../components/animate-ui/tabs';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { SavingsChart } from '../dashboard/Chart';
import { csvCell } from '../activity/csv';
import {
  archiveCard,
  loadCredit,
  refreshCredit,
  removeCreditEntry,
  removeCreditTransfer,
  removeStatement,
  restoreCard,
} from './api';
import {
  CardForm,
  CreditEntryForm,
  CreditImportForm,
  CreditTransferForm,
  StatementForm,
  type EntryDraft,
} from './Forms';
import { UnitField } from '../components/ui/UnitField';
import { poundsField } from '../components/ui/unit-field';
import { CreditMonthlyView, CreditPlanningForm, CreditInstallmentForm } from './MonthlyPlanning';

type Editor =
  | { type: 'card'; initial: CreditCard | null }
  | { type: 'entry'; initial: CreditEntry | null; draft: EntryDraft }
  | { type: 'statement'; initial: CreditStatement | null }
  | { type: 'transfer'; initial: CreditTransferInput | null }
  | { type: 'import' };
type PlanningEditor =
  | { type: 'planning'; card: CreditCard; month: string }
  | {
      type: 'installments';
      card: CreditCard;
      plan: CreditInstallmentPlan | null;
      purchase?: CreditEntry | undefined;
    };
const VIEWS = [
  { value: 'monthly', label: 'Monthly totals & plans' },
  { value: 'activity', label: 'Card activity' },
  { value: 'statements', label: 'Statements & payments' },
  { value: 'insights', label: 'Spending & payoff' },
];
const PAYMENT_LABELS: Record<string, string> = {
  paid: 'Statement repaid',
  minimum_met: 'Minimum met',
  overdue: 'Minimum overdue',
  due_today: 'Due today',
  due_soon: 'Due soon',
  upcoming: 'Upcoming',
  superseded: 'Carried into later statement',
};

export function CreditPage() {
  const query = useQuery({ queryKey: ['credit'], queryFn: loadCredit });
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('card') ?? '';
  const [editor, setEditor] = useState<Editor | null>(null);
  const [planningEditor, setPlanningEditor] = useState<PlanningEditor | null>(null);
  const [tab, setTab] = useState('activity');
  const [showArchived, setArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [status, setStatus] = useState('all');
  const [fromInput, setFrom] = useState<string | null>(null);
  const [toInput, setTo] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const [remove, setRemove] = useState<{
    title: string;
    description: string;
    action: () => Promise<unknown>;
  } | null>(null);
  const data = query.data;
  const selected = data?.cards.find((card) => card.id === selectedId);
  const asOf = data?.asOf ?? '';
  const scope = selected ? [selected] : data?.cards ?? [];
  const ids = scope.map((card) => card.id);
  const from = fromInput ?? `${asOf.slice(0, 7)}-01`;
  const to = toInput ?? asOf;
  const totals = creditTotals(
    scope,
    data?.entries ?? [],
    data?.statements ?? [],
    asOf,
    data?.balanceSnapshots ?? []
  );
  const entries = (data?.entries ?? []).filter((entry) => ids.includes(entry.cardId));
  const filtered = entries
    .filter(
      (entry) =>
        entry.postedOn >= from &&
        entry.postedOn <= to &&
        (kind === 'all' ||
          (kind === 'transfers' ? !!entry.transferId : entry.kind === kind && !entry.transferId)) &&
        (status === 'all' || entry.status === status) &&
        `${entry.merchant ?? ''} ${entry.category ?? ''} ${entry.note ?? ''} ${
          CREDIT_ENTRY_LABELS[entry.kind]
        } ${data?.cards.find((card) => card.id === entry.cardId)?.name ?? ''}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())
    )
    .sort((a, b) => b.postedOn.localeCompare(a.postedOn) || a.id.localeCompare(b.id));
  const statements = (data?.statements ?? [])
    .filter((row) => ids.includes(row.cardId))
    .sort((a, b) => b.statementOn.localeCompare(a.statementOn));
  const spending = creditSpending(entries, from, to);
  const period = balanceHistoryQuerySchema.safeParse({ from, to });
  const history = period.success
    ? eachCalendarDate(from, to).map((date) => {
        const balances = scope
          .map((card) =>
            creditBalance(card, entries, statements, date, data?.balanceSnapshots ?? [])
          )
          .filter((value): value is number => value !== null);
        return {
          date,
          balancePence: balances.length
            ? balances.reduce((sum, value) => sum + Math.max(0, value), 0) +
              creditInTransit(scope, data?.entries ?? [], date)
            : null,
        };
      })
    : [];
  const visibleCards = selected
    ? [selected]
    : (data?.cards ?? []).filter(
        (card) =>
          showArchived ||
          !card.archivedAt ||
          (creditBalance(card, entries, statements, asOf, data?.balanceSnapshots ?? []) ?? 0) !== 0
      );
  const onSaved = async () => {
    await refreshCredit(client);
    setNotice('Saved. Card debt, statement payments and linked cash balances are up to date.');
    setError('');
  };
  const newEntry = (draft: EntryDraft = { cardId: selectedId }) =>
    setEditor({ type: 'entry', initial: null, draft });
  function transferFor(entry: CreditEntry): CreditTransferInput | null {
    const pair = data?.entries.filter((row) => row.transferId === entry.transferId) ?? [];
    const sent = pair.find((row) => row.kind === 'transfer_out');
    const received = pair.find((row) => row.kind === 'transfer_in');
    if (!sent || !received || !entry.transferId) {
      setError('This balance transfer is missing a linked side.');
      return null;
    }
    return {
      id: entry.transferId,
      fromCardId: sent.cardId,
      toCardId: received.cardId,
      amountPence: received.amountPence,
      feePence: pair.find((row) => row.kind === 'fee')?.amountPence ?? 0,
      sentOn: sent.postedOn,
      receivedOn: received.postedOn,
      isPlanned: sent.status === 'planned',
      note: sent.note,
    };
  }
  function edit(entry: CreditEntry, post = false) {
    if (entry.transferId) {
      const initial = transferFor(entry);
      if (initial)
        setEditor({
          type: 'transfer',
          initial: post
            ? {
                ...initial,
                isPlanned: false,
                sentOn: initial.sentOn > asOf ? asOf : initial.sentOn,
                receivedOn: asOf,
              }
            : initial,
        });
    } else
      setEditor({
        type: 'entry',
        initial: post ? { ...entry, status: 'posted', postedOn: asOf } : entry,
        draft: { cardId: entry.cardId },
      });
  }
  function exportCsv() {
    const amount = (pence: number) =>
      `${pence < 0 ? '-' : ''}${Math.floor(Math.abs(pence) / 100)}.${String(
        Math.abs(pence) % 100
      ).padStart(2, '0')}`;
    const rows = [
      'date,amount,amount_pence,type,status,merchant,category,note,card_id,statement_id,funding_account_id,transfer_id',
      ...filtered.map((entry) =>
        [
          csvCell(entry.postedOn),
          amount(entry.amountPence),
          entry.amountPence,
          csvCell(entry.kind),
          csvCell(entry.status),
          csvCell(entry.merchant ?? ''),
          csvCell(entry.category ?? ''),
          csvCell(entry.note ?? ''),
          csvCell(entry.cardId),
          csvCell(entry.statementId ?? ''),
          csvCell(entry.fundingAccountId ?? ''),
          csvCell(entry.transferId ?? ''),
        ].join(',')
      ),
    ];
    const url = URL.createObjectURL(
      new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `finance-credit-cards-${from}-${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  if (query.isPending)
    return (
      <p className="sheet-status" role="status">
        Loading credit cards…
      </p>
    );
  if (!data || query.isError)
    return (
      <section className="panel">
        <h1>Credit cards</h1>
        <p role="alert">Could not load your cards.</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </section>
    );
  if (selectedId && !selected)
    return (
      <section className="panel">
        <h1>Card unavailable</h1>
        <Button onClick={() => setParams({})}>View all credit cards</Button>
      </section>
    );
  return (
    <motion.div
      className="sheet credit-page"
      data-testid="credit-page"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">BORROWING, WITH A CLEARER PICTURE</p>
          <h1>
            {selected?.name ?? 'Your credit cards'}
            <span className="heading-dot">.</span>
          </h1>
          <p className="page-description">
            Know what you owe, what’s due, and where your spending goes.
          </p>
        </div>
        <div className="activity-actions">
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh credit cards"
            onClick={() => void refreshCredit(client)}
            disabled={query.isFetching}
          >
            <RefreshCw size={16} />
          </Button>
          <AnimatedButton onClick={() => setEditor({ type: 'card', initial: null })}>
            <Plus size={16} />
            Add credit card
          </AnimatedButton>
        </div>
      </header>
      {notice && (
        <p className="success-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="activity-summary">
        <StarBorder className="summary-primary">
          <Metric
            label="Card debt"
            pence={totals.debtPence}
            caption="Posted balances, including closed cards"
          />
        </StarBorder>
        <Metric
          label="Credit utilisation"
          text={
            totals.utilisationBps == null ? '—' : `${(totals.utilisationBps / 100).toFixed(1)}%`
          }
          caption={`Across ${formatPence(totals.limitPence)} of active limits`}
        />
        <Metric
          label="Minimum still to pay"
          pence={totals.minimumDuePence}
          caption="From your latest issuer statements"
        />
        <Metric
          label="Pending charges"
          pence={totals.rows.reduce((sum, row) => sum + row.pendingPence, 0)}
          caption="Reserved credit, excluded from posted debt"
        />
      </div>
      {!data.cards.length ? (
        <section className="panel credit-empty">
          <CardIcon size={42} />
          <h2>A home for every credit card</h2>
          <p>Add your card’s limit and current balance, then record its spending and statements.</p>
          <AnimatedButton onClick={() => setEditor({ type: 'card', initial: null })}>
            <Plus size={16} />
            Add your first card
          </AnimatedButton>
        </section>
      ) : (
        <>
          <div className="credit-scope">
            <label>
              View card
              <select
                aria-label="View card"
                value={selectedId}
                onChange={(event) =>
                  setParams(event.target.value ? { card: event.target.value } : {})
                }
              >
                <option value="">All credit cards</option>
                {data.cards.map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.issuer} · {card.name}
                    {card.archivedAt ? ' (archived)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {!selected && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(event) => setArchived(event.target.checked)}
                />
                Show archived cards
              </label>
            )}
          </div>
          <div className="credit-card-grid">
            {visibleCards.map((card) => {
              const figures = creditCardFigures(
                card,
                data.entries,
                data.statements,
                asOf,
                data.balanceSnapshots ?? []
              );
              const balanceUpdatedOn = (data.balanceSnapshots ?? [])
                .filter((row) => row.cardId === card.id && row.recordedOn <= asOf)
                .map((row) => row.recordedOn)
                .sort()
                .at(-1);
              const due = figures.latestStatement;
              const payment = figures.payment;
              return (
                <article
                  className="credit-tile panel"
                  key={card.id}
                  data-testid={`credit-card-${card.id}`}
                >
                  <div
                    className="credit-card-art"
                    style={{ '--card-brand': card.colour } as CSSProperties}
                  >
                    <div className="credit-art-top">
                      <BankLogo name={card.issuer} />
                      <span>{card.issuer}</span>
                      <span className="credit-network">
                        {card.network === 'amex' ? 'AMEX' : card.network.toUpperCase()}
                      </span>
                    </div>
                    <span className="credit-chip" aria-hidden="true" />
                    <div>
                      <h2>{card.name}</h2>
                      <span className="credit-digits">
                        {card.lastFour ? `•••• ${card.lastFour}` : 'Credit account'}
                      </span>
                    </div>
                    <div className="credit-art-bottom">
                      <span>{card.archivedAt ? 'Archived' : card.status}</span>
                      <span>{formatBps(card.purchaseAprBps)} purchase APR</span>
                    </div>
                  </div>
                  <div className="credit-tile-values">
                    <div>
                      <span>{figures.creditPence > 0 ? 'In credit' : 'Amount owed'}</span>
                      <strong data-testid={`credit-debt-${card.id}`}>
                        <MoneyTicker
                          pence={figures.creditPence > 0 ? figures.creditPence : figures.debtPence}
                        />
                      </strong>
                    </div>
                    <div>
                      <span>Available credit</span>
                      <strong>
                        {card.status === 'closed' || card.archivedAt
                          ? '—'
                          : formatPence(figures.availablePence)}
                      </strong>
                    </div>
                  </div>
                  <div className="credit-limit">
                    <span>Limit {formatPence(card.creditLimitPence)}</span>
                    <span>{(figures.utilisationBps / 100).toFixed(1)}% used</span>
                    <div
                      className="credit-utilisation"
                      role="meter"
                      aria-label={`${card.name} credit utilisation`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, figures.utilisationBps / 100)}
                      aria-valuetext={`${(figures.utilisationBps / 100).toFixed(1)}% of limit`}
                    >
                      <span style={{ width: `${Math.min(100, figures.utilisationBps / 100)}%` }} />
                    </div>
                  </div>
                  {balanceUpdatedOn && (
                    <p className="hint" data-testid={`credit-balance-updated-${card.id}`}>
                      Balance updated {displayDate(balanceUpdatedOn)}
                    </p>
                  )}
                  {figures.overLimitPence > 0 && (
                    <p className="entry-warning">
                      {formatPence(figures.overLimitPence)} above the limit, including pending
                      charges.
                    </p>
                  )}
                  {due && payment ? (
                    <div
                      className={`credit-due ${
                        payment.status === 'overdue' || payment.status === 'due_today'
                          ? 'attention'
                          : ''
                      }`}
                    >
                      <div>
                        <span>{PAYMENT_LABELS[payment.status]}</span>
                        <strong>
                          {formatPence(payment.minimumRemainingPence)} minimum remaining
                        </strong>
                        <span>
                          Due {displayDate(due.dueOn)} · {formatPence(payment.remainingPence)}{' '}
                          statement repayments left
                        </span>
                      </div>
                      <Button
                        variant="outline"
                        disabled={!!card.archivedAt}
                        onClick={() =>
                          newEntry({
                            cardId: card.id,
                            kind: 'payment',
                            amountPence:
                              payment.minimumRemainingPence ||
                              payment.remainingPence ||
                              figures.debtPence,
                            statementId: due.id,
                          })
                        }
                      >
                        Repay
                      </Button>
                    </div>
                  ) : (
                    <div className="credit-due">
                      <p className="hint">
                        Add a statement to track the actual minimum and due date.
                      </p>
                      <Button
                        variant="outline"
                        disabled={!!card.archivedAt}
                        onClick={() => {
                          setParams({ card: card.id });
                          setEditor({ type: 'statement', initial: null });
                        }}
                      >
                        Add statement
                      </Button>
                    </div>
                  )}
                  <Promo card={card} asOf={asOf} />
                  <div className="credit-tile-actions">
                    <Button
                      variant="outline"
                      onClick={() => {
                        setParams({ card: card.id });
                        setTab('monthly');
                      }}
                    >
                      Monthly totals & plans
                    </Button>
                    <Button variant="ghost" onClick={() => setParams({ card: card.id })}>
                      View history <ArrowUpRight size={14} />
                    </Button>
                    {card.archivedAt ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          void restoreCard(card.id)
                            .then(onSaved)
                            .catch((cause: unknown) =>
                              setError(
                                cause instanceof Error ? cause.message : 'Could not restore card.'
                              )
                            );
                        }}
                      >
                        Restore
                      </Button>
                    ) : (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit card ${card.name}`}
                          onClick={() => setEditor({ type: 'card', initial: card })}
                        >
                          <Pencil size={15} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Archive card ${card.name}`}
                          onClick={() =>
                            setRemove({
                              title: 'Archive this credit card?',
                              description:
                                'History and outstanding debt are kept. Restore the card to change its activity. Closing a card in its details also keeps its debt visible.',
                              action: () => archiveCard(card.id),
                            })
                          }
                        >
                          <Trash2 size={15} />
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          {totals.creditPence > 0 && (
            <p className="hint">
              Your cards also hold {formatPence(totals.creditPence)} in credit, shown separately
              from debt.
            </p>
          )}
          <section className="panel activity-workspace">
            <div className="credit-workspace-head">
              <div>
                <h2>{selected ? 'This card, in detail' : 'Every card movement'}</h2>
                <p className="hint">
                  Posted spending, statement payments and plans, with a clear trail.
                </p>
              </div>
              <div className="activity-actions">
                <Button
                  variant="outline"
                  onClick={() => newEntry({ cardId: selectedId, kind: 'payment' })}
                  disabled={!!selected?.archivedAt}
                >
                  <Wallet size={16} />
                  Record repayment
                </Button>
                <AnimatedButton onClick={() => newEntry()} disabled={!!selected?.archivedAt}>
                  <Plus size={16} />
                  Record activity
                </AnimatedButton>
              </div>
            </div>
            <AnimatedTabs value={tab} onChange={setTab} items={VIEWS}>
              <TabPanel value="monthly">
                <CreditMonthlyView
                  data={{ ...data, cards: scope }}
                  onSaved={onSaved}
                  onSettings={(card, month) => setPlanningEditor({ type: 'planning', card, month })}
                  onInstallments={(card, plan) =>
                    setPlanningEditor({ type: 'installments', card, plan })
                  }
                  onRepay={(cardId, amountPence) =>
                    newEntry({ cardId, kind: 'payment', amountPence })
                  }
                />
              </TabPanel>
              <TabPanel value="activity">
                <div className="activity-filterbar credit-date-filters">
                  <label>
                    From
                    <DateField value={from} onChange={(event) => setFrom(event.target.value)} />
                  </label>
                  <label>
                    To
                    <DateField
                      value={to}
                      min={from}
                      onChange={(event) => setTo(event.target.value)}
                    />
                  </label>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setFrom(`${asOf.slice(0, 7)}-01`);
                      setTo(asOf);
                    }}
                  >
                    This month
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setFrom([...scope.map((card) => card.openedOn), asOf].sort()[0] ?? asOf);
                      setTo([...entries.map((row) => row.postedOn), asOf].sort().at(-1) ?? asOf);
                    }}
                  >
                    All history
                  </Button>
                </div>
                <div className="payment-tools">
                  <label className="search-field">
                    <Search size={16} />
                    <input
                      aria-label="Search card activity"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Merchant, category or notes…"
                    />
                  </label>
                  <select
                    aria-label="Filter card movement type"
                    value={kind}
                    onChange={(event) => setKind(event.target.value)}
                  >
                    <option value="all">All types</option>
                    {[
                      'purchase',
                      'payment',
                      'refund',
                      'interest',
                      'fee',
                      'cash_advance',
                      'adjustment',
                    ].map((key) => (
                      <option key={key} value={key}>
                        {CREDIT_ENTRY_LABELS[key as keyof typeof CREDIT_ENTRY_LABELS]}
                      </option>
                    ))}
                    <option value="transfers">Balance transfers</option>
                  </select>
                  <select
                    aria-label="Filter card status"
                    value={status}
                    onChange={(event) => setStatus(event.target.value)}
                  >
                    <option value="all">Every status</option>
                    <option value="posted">Posted</option>
                    <option value="pending">Pending</option>
                    <option value="planned">Planned</option>
                  </select>
                </div>
                <div className="payment-secondary-actions">
                  <Button
                    variant="outline"
                    disabled={
                      !!selected?.archivedAt ||
                      data.cards.filter((card) => !card.archivedAt).length < 2
                    }
                    onClick={() => setEditor({ type: 'transfer', initial: null })}
                  >
                    <ArrowLeftRight size={15} />
                    Balance transfer
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!!selected?.archivedAt}
                    onClick={() => setEditor({ type: 'import' })}
                  >
                    <FileUp size={15} />
                    Import card CSV
                  </Button>
                  <Button variant="ghost" onClick={exportCsv} disabled={!filtered.length}>
                    <Download size={15} />
                    Export card history
                  </Button>
                  <span className="hint">{filtered.length} matching movements</span>
                </div>
                {!period.success && (
                  <p role="alert" className="form-error">
                    Choose valid dates in order, no more than 10 years apart.
                  </p>
                )}
                {!filtered.length ? (
                  <div className="activity-empty">
                    <CardIcon size={30} />
                    <h3>No card movements in this view</h3>
                    <p>Add a purchase, repayment or refund, or widen the date range.</p>
                  </div>
                ) : (
                  <div className="payment-list">
                    {filtered.slice(0, 300).map((entry) => {
                      const card = data.cards.find((row) => row.id === entry.cardId)!;
                      return (
                        <article
                          className={`payment-row ${
                            entry.status !== 'posted' ? 'payment-planned' : ''
                          }`}
                          key={entry.id}
                          data-testid={`credit-movement-${entry.id}`}
                        >
                          <span
                            className={`payment-icon ${entry.amountPence > 0 ? 'outgoing' : ''}`}
                          >
                            {entry.transferId ? (
                              <ArrowLeftRight size={17} />
                            ) : entry.amountPence > 0 ? (
                              <ArrowUpRight size={17} />
                            ) : (
                              <ArrowDownLeft size={17} />
                            )}
                          </span>
                          <div className="payment-main">
                            <strong>
                              {entry.merchant || CREDIT_ENTRY_LABELS[entry.kind]}{' '}
                              <span className="payment-account">· {card.name}</span>
                            </strong>
                            <div className="payment-meta">
                              <time dateTime={entry.postedOn}>{displayDate(entry.postedOn)}</time>
                              <span>{CREDIT_ENTRY_LABELS[entry.kind]}</span>
                              {entry.category && <span>{entry.category}</span>}
                              {entry.status !== 'posted' && (
                                <span className="status">{entry.status}</span>
                              )}
                              {entry.contributionId && <span>Linked cash debit</span>}
                              {entry.transferId && <span>Paired transfer</span>}
                            </div>
                            {entry.note && <p>{entry.note}</p>}
                          </div>
                          <strong
                            className={`payment-amount ${entry.amountPence > 0 ? 'down' : 'up'}`}
                          >
                            {entry.amountPence > 0 ? '+' : ''}
                            {formatPence(entry.amountPence)}
                          </strong>
                          <div className="payment-row-actions">
                            {entry.kind === 'purchase' && entry.status === 'posted' && (
                              <Button
                                variant="outline"
                                disabled={!!card.archivedAt}
                                onClick={() =>
                                  setPlanningEditor({
                                    type: 'installments',
                                    card,
                                    plan: null,
                                    purchase: entry,
                                  })
                                }
                              >
                                Split purchase
                              </Button>
                            )}
                            {entry.status !== 'posted' && (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`Confirm card movement ${entry.id}`}
                                disabled={!!card.archivedAt}
                                onClick={() => edit(entry, true)}
                              >
                                <Check size={15} />
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Edit card movement ${entry.id}`}
                              disabled={!!card.archivedAt}
                              onClick={() => edit(entry)}
                            >
                              <Pencil size={15} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove card movement ${entry.id}`}
                              disabled={!!card.archivedAt}
                              onClick={() =>
                                setRemove({
                                  title: entry.transferId
                                    ? 'Remove paired balance transfer?'
                                    : 'Remove card movement?',
                                  description: `${
                                    entry.transferId
                                      ? 'Both card movements and any transfer fee are removed together.'
                                      : entry.contributionId
                                      ? 'The card repayment and its linked cash debit are removed together.'
                                      : 'This movement is removed from card balances and analytics.'
                                  } Closing statements stay authoritative.`,
                                  action: () =>
                                    entry.transferId
                                      ? removeCreditTransfer(entry.transferId)
                                      : removeCreditEntry(entry.id),
                                })
                              }
                            >
                              <Trash2 size={15} />
                            </Button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
                {filtered.length > 300 && (
                  <p className="hint">
                    Showing 300 movements. Narrow the filters or export all {filtered.length}{' '}
                    matches.
                  </p>
                )}
              </TabPanel>
              <TabPanel value="statements">
                <div className="panel-head">
                  <div>
                    <h2>Statements & payment dates</h2>
                    <p className="hint">
                      Actual issuer figures. Closing statements anchor the debt balance.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    disabled={!!selected?.archivedAt}
                    onClick={() => setEditor({ type: 'statement', initial: null })}
                  >
                    <Plus size={15} />
                    Add card statement
                  </Button>
                </div>
                {statements.length ? (
                  <div className="credit-statements">
                    {statements.map((statement) => {
                      const card = data.cards.find((row) => row.id === statement.cardId)!;
                      const progress = creditStatementProgress(
                        statement,
                        data.entries,
                        data.statements,
                        asOf
                      );
                      const difference = creditReconciliation(card, data.statements, data.entries)[
                        statement.id
                      ];
                      return (
                        <article
                          className="credit-statement"
                          key={statement.id}
                          data-testid={`credit-statement-${statement.id}`}
                        >
                          <header>
                            <div>
                              <p className="eyebrow">
                                {card.name} · {displayDate(statement.statementOn)}
                              </p>
                              <strong>
                                {formatPence(statement.balancePence)} statement balance
                              </strong>
                            </div>
                            <span
                              className={`status ${progress.status === 'overdue' ? 'warn' : ''}`}
                            >
                              {PAYMENT_LABELS[progress.status]}
                            </span>
                          </header>
                          <div className="credit-statement-figures">
                            <div>
                              <span>Payment due</span>
                              <strong>{displayDate(statement.dueOn)}</strong>
                            </div>
                            <div>
                              <span>Issuer minimum</span>
                              <strong>{formatPence(statement.minimumPence)}</strong>
                            </div>
                            <div>
                              <span>Repayments logged</span>
                              <strong>{formatPence(progress.paidPence)}</strong>
                            </div>
                            <div>
                              <span>Minimum remaining</span>
                              <strong>{formatPence(progress.minimumRemainingPence)}</strong>
                            </div>
                          </div>
                          <p className="hint">
                            {difference == null
                              ? 'Statement establishes a closing balance.'
                              : difference === 0
                              ? 'Reconciled: recorded movements match this closing balance.'
                              : `${formatPence(
                                  difference
                                )} unexplained difference from the previous closing balance and posted movements.`}
                          </p>
                          {progress.late && (
                            <p className="entry-warning">
                              Recorded repayments by the due date were below this statement’s
                              minimum.
                            </p>
                          )}
                          {statement.note && <p className="hint">{statement.note}</p>}
                          <div className="credit-statement-actions">
                            <Button
                              variant="outline"
                              disabled={!!card.archivedAt}
                              onClick={() =>
                                newEntry({
                                  cardId: card.id,
                                  kind: 'payment',
                                  amountPence:
                                    progress.minimumRemainingPence || progress.remainingPence,
                                  statementId: statement.id,
                                })
                              }
                            >
                              Record statement repayment
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={!!card.archivedAt}
                              aria-label={`Edit statement ${statement.id}`}
                              onClick={() => setEditor({ type: 'statement', initial: statement })}
                            >
                              <Pencil size={15} />
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              disabled={!!card.archivedAt}
                              aria-label={`Remove statement ${statement.id}`}
                              onClick={() =>
                                setRemove({
                                  title: 'Remove card statement?',
                                  description:
                                    'Payments are kept and become unassigned. Debt recalculates from the remaining closing balances and posted movements.',
                                  action: () => removeStatement(statement.id),
                                })
                              }
                            >
                              <Trash2 size={15} />
                              Remove
                            </Button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="activity-empty">
                    <CalendarDays size={30} />
                    <h3>No statements yet</h3>
                    <p>Add your latest statement to see the exact minimum and due date.</p>
                  </div>
                )}
              </TabPanel>
              <TabPanel value="insights">
                <div className="panel-head">
                  <div>
                    <h2>Spending, costs & repayments</h2>
                    <p className="hint">
                      {from} to {to} · posted movements only; balance transfers are excluded from
                      spending.
                    </p>
                  </div>
                </div>
                <div className="funding-analytics-values">
                  <div>
                    <span>Spending less refunds</span>
                    <strong>{formatPence(spending.spendingPence)}</strong>
                  </div>
                  <div>
                    <span>Repayments received</span>
                    <strong>{formatPence(spending.paymentsPence)}</strong>
                  </div>
                  <div>
                    <span>Interest charged</span>
                    <strong>{formatPence(spending.interestPence)}</strong>
                  </div>
                  <div>
                    <span>Fees</span>
                    <strong>{formatPence(spending.feesPence)}</strong>
                  </div>
                </div>
                <div className="credit-category-list">
                  {Object.entries(spending.categories)
                    .sort((a, b) => b[1] - a[1])
                    .map(([category, amount]) => (
                      <div key={category}>
                        <span>{category}</span>
                        <strong>{formatPence(amount)}</strong>
                      </div>
                    ))}
                  {!Object.keys(spending.categories).length && (
                    <p className="hint">
                      Categorise purchases and refunds to see where spending goes.
                    </p>
                  )}
                </div>
                {selected ? (
                  <PayoffPlanner
                    key={selected.id}
                    card={selected}
                    debtPence={totals.debtPence}
                    asOf={asOf}
                  />
                ) : (
                  <p className="hint">Select a card above to explore a repayment plan.</p>
                )}
              </TabPanel>
            </AnimatedTabs>
          </section>
          <section className="panel">
            <header className="panel-head">
              <div>
                <h2>Card debt over time</h2>
                <p className="hint">
                  Posted debt anchored by closing balances. Pending charges and plans are excluded.
                </p>
              </div>
            </header>
            <SavingsChart
              series={[
                {
                  id: 'card-debt',
                  label: selected?.name ?? 'Total card debt',
                  colour: 'var(--primary)',
                  points: history,
                },
              ]}
            />
          </section>
        </>
      )}
      {editor?.type === 'card' && (
        <CardForm
          data={data}
          initial={editor.initial}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {planningEditor?.type === 'planning' && (
        <CreditPlanningForm
          card={planningEditor.card}
          month={planningEditor.month}
          data={data}
          onClose={() => setPlanningEditor(null)}
          onSaved={onSaved}
        />
      )}
      {planningEditor?.type === 'installments' && (
        <CreditInstallmentForm
          card={planningEditor.card}
          initial={planningEditor.plan}
          purchase={planningEditor.purchase}
          data={data}
          onClose={() => setPlanningEditor(null)}
          onSaved={onSaved}
        />
      )}
      {editor?.type === 'entry' && (
        <CreditEntryForm
          data={data}
          initial={editor.initial}
          draft={editor.draft}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {editor?.type === 'statement' && (
        <StatementForm
          data={data}
          cardId={selectedId}
          initial={editor.initial}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {editor?.type === 'transfer' && (
        <CreditTransferForm
          data={data}
          cardId={selectedId}
          initial={editor.initial}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {editor?.type === 'import' && (
        <CreditImportForm
          data={data}
          cardId={selectedId}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {remove && (
        <Dialog
          open
          onClose={() => {
            if (!removing) setRemove(null);
          }}
          title={remove.title}
          description={remove.description}
          testId="credit-remove-dialog"
        >
          <div className="dialog-actions">
            <Button variant="ghost" disabled={removing} onClick={() => setRemove(null)}>
              Keep it
            </Button>
            <Button
              variant="destructive"
              disabled={removing}
              onClick={() => {
                setRemoving(true);
                setError('');
                void remove
                  .action()
                  .then(async () => {
                    await onSaved();
                    setRemove(null);
                  })
                  .catch((cause: unknown) =>
                    setError(cause instanceof Error ? cause.message : 'Could not remove record.')
                  )
                  .finally(() => setRemoving(false));
              }}
            >
              {removing ? 'Removing…' : 'Confirm removal'}
            </Button>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </Dialog>
      )}
      <p className="hint">
        This is a manual tracker. Statement minimums and interest are recorded from your issuer;
        payments and Direct Debits require confirmation.
      </p>
    </motion.div>
  );
}
function Metric({
  label,
  pence,
  text,
  caption,
}: {
  label: string;
  pence?: number;
  text?: string;
  caption: string;
}) {
  return (
    <div className="summary-card">
      <span className="summary-label">{label}</span>
      <strong>{text ?? <MoneyTicker pence={pence ?? 0} />}</strong>
      <span>{caption}</span>
    </div>
  );
}
function Promo({ card, asOf }: { card: CreditCard; asOf: string }) {
  return (
    <>
      {[
        { label: 'Purchases', rate: card.purchasePromoAprBps, end: card.purchasePromoEndsOn },
        {
          label: 'Balance transfers',
          rate: card.transferPromoAprBps,
          end: card.transferPromoEndsOn,
        },
      ].flatMap((promo) =>
        promo.rate == null || !promo.end
          ? []
          : [
              <p
                key={promo.label}
                className={`credit-promo ${
                  calendarDaysBetween(asOf, promo.end) <= 30 ? 'ending' : ''
                }`}
              >
                {promo.label}: {formatBps(promo.rate)} promo APR ·{' '}
                {promo.end < asOf ? 'ended' : 'ends'} {displayDate(promo.end)}
              </p>,
            ]
      )}
    </>
  );
}
function PayoffPlanner({
  card,
  debtPence,
  asOf,
}: {
  card: CreditCard;
  debtPence: number;
  asOf: string;
}) {
  const [amount, setAmount] = useState(
    card.directDebitAmountPence ? poundsField(card.directDebitAmountPence) : ''
  );
  const [rate, setRate] = useState((card.purchaseAprBps / 100).toFixed(2));
  const pence = parsePoundsToPence(amount);
  const bps = parsePercentToBps(rate);
  const plan = pence != null && bps != null ? creditPayoff(debtPence, bps, pence, asOf) : null;
  return (
    <section className="credit-payoff">
      <p className="eyebrow">PLAN YOUR NEXT STEP</p>
      <h3>Explore a fixed repayment</h3>
      <div className="form-pair">
        <label>
          Monthly repayment
          <UnitField unit="£" value={amount} onChange={setAmount} placeholder="25.00" />
        </label>
        <label>
          APR for this estimate
          <UnitField unit="%" value={rate} onChange={setRate} placeholder="24.90" />
        </label>
      </div>
      {plan &&
        (plan.months == null ? (
          <p className="entry-warning">
            This payment does not clear the balance within the model. Try a larger payment.
          </p>
        ) : (
          <div className="credit-plan-result">
            <div>
              <span>Approximate debt-free date</span>
              <strong>{plan.debtFreeOn && displayDate(plan.debtFreeOn)}</strong>
            </div>
            <div>
              <span>Monthly payments</span>
              <strong>{plan.months}</strong>
            </div>
            <div>
              <span>Estimated interest</span>
              <strong>{formatPence(plan.interestPence ?? 0)}</strong>
            </div>
          </div>
        ))}
      <p className="hint">
        Illustration only: constant APR, monthly interest rounded to pence, fixed payments, no new
        spending or fees. Promotional expiry, cash-advance rates and the issuer’s allocation rules
        are not modelled. Actual interest stays separate in your ledger.
      </p>
    </section>
  );
}
function displayDate(date: string) {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/London',
  }).format(new Date(`${date}T12:00:00Z`));
}
