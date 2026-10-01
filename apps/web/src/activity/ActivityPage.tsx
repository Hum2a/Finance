import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ACTIVITY_LABELS,
  accountOverviewFigures,
  activityBalances,
  activityIsaSubscriptions,
  activityTotals,
  balanceHistoryQuerySchema,
  currentRate,
  formatBps,
  formatPence,
  reconcileStatements,
  scheduledDepositDates,
  ukTaxYear,
  type ActivityResponse,
  type BalanceSnapshot,
  type Contribution,
  type RateHistory,
  type TransferInput,
} from '@finance/shared';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  Copy,
  Download,
  FileUp,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { AnimatedButton } from '../components/animate-ui/button';
import { AnimatedTabs, TabPanel } from '../components/animate-ui/tabs';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { BankLogo } from '../components/bank-logo';
import { Drawer } from '../sheet/Drawer';
import { TYPE_LABELS } from '../sheet/model';
import { SavingsChart } from '../dashboard/Chart';
import { CheckpointForm, RateForm, TransferForm } from './AccountForms';
import { EntryForm } from './EntryForm';
import { ImportForm } from './ImportForm';
import { csvCell } from './csv';
import {
  loadActivity,
  refreshFinancialData,
  removeCheckpoint,
  removeEntry,
  removeRate,
  removeTransfer,
} from './api';

type Editor =
  | {
      type: 'entry';
      entry: Contribution | null;
      duplicate?: boolean;
      draft?: { accountId: string; contributedOn: string; amountPence: number | null };
    }
  | { type: 'transfer'; initial: TransferInput | null }
  | { type: 'checkpoint'; initial: BalanceSnapshot | null }
  | { type: 'rate'; initial: RateHistory | null }
  | { type: 'import' }
  | { type: 'account' };
const VIEWS = [
  { value: 'history', label: 'Payments' },
  { value: 'monthly', label: 'Monthly funding' },
  { value: 'balances', label: 'Statement balances' },
  { value: 'rates', label: 'Interest rates' },
];

export function ActivityPage() {
  const query = useQuery({ queryKey: ['activity'], queryFn: loadActivity });
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('account') ?? '';
  const [tab, setTab] = useState('history');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('all');
  const [status, setStatus] = useState('posted');
  const [oldest, setOldest] = useState(false);
  const [fromInput, setFrom] = useState<string | null>(null);
  const [toInput, setTo] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [remove, setRemove] = useState<{
    title: string;
    description: string;
    action: () => Promise<unknown>;
  } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const data = query.data;
  const account = data?.accounts.find((item) => item.id === selectedId);
  const bank = data?.providers.find((item) => item.id === account?.providerId);
  const asOf = data?.asOf ?? '';
  const taxYear = asOf ? ukTaxYear(asOf) : '';
  const from = fromInput ?? (taxYear ? `${taxYear.slice(0, 4)}-04-06` : '');
  const to = toInput ?? asOf;
  const scopeIds = useMemo(
    () =>
      account
        ? [account.id]
        : (data?.accounts ?? []).filter((item) => !item.archivedAt).map((item) => item.id),
    [account, data]
  );
  const scoped = (data?.entries ?? []).filter((entry) => scopeIds.includes(entry.accountId));
  const filtered = scoped
    .filter(
      (entry) =>
        entry.contributedOn >= from &&
        entry.contributedOn <= to &&
        (status === 'all' || entry.isPlanned === (status === 'planned')) &&
        (kind === 'all' ||
          (kind === 'transfers' ? !!entry.transferId : entry.kind === kind && !entry.transferId)) &&
        `${entry.note ?? ''} ${ACTIVITY_LABELS[entry.kind]} ${data?.accounts.find((item) => item.id === entry.accountId)?.name ?? ''}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())
    )
    .sort(
      (a, b) =>
        (oldest ? 1 : -1) * a.contributedOn.localeCompare(b.contributedOn) ||
        a.id.localeCompare(b.id)
    );
  const totals = activityTotals(scoped, from, to);
  const balances =
    data && asOf
      ? (activityBalances({
          from: asOf,
          to: asOf,
          snapshots: data.snapshots,
          entries: data.entries,
          accountIds: scopeIds,
        }).total[0]?.balancePence ?? null)
      : null;
  const chartRange = balanceHistoryQuerySchema.safeParse({ from, to });
  const chart =
    data && chartRange.success
      ? activityBalances({
          from,
          to,
          snapshots: data.snapshots,
          entries: data.entries,
          accountIds: scopeIds,
        }).total
      : [];
  const snapshots = (data?.snapshots ?? [])
    .filter((item) => scopeIds.includes(item.accountId))
    .sort((a, b) => b.recordedOn.localeCompare(a.recordedOn));
  const rates = (data?.rates ?? [])
    .filter((item) => scopeIds.includes(item.accountId))
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  const reconciliation = reconcileStatements(data?.snapshots ?? [], data?.entries ?? []);
  const plans = scoped
    .filter((entry) => entry.isPlanned)
    .sort((a, b) => a.contributedOn.localeCompare(b.contributedOn));
  const unknown = scopeIds.filter(
    (id) =>
      !(data?.snapshots ?? []).some(
        (snapshot) => snapshot.accountId === id && snapshot.recordedOn <= asOf
      )
  );
  const isa =
    data && account?.isIsa
      ? activityIsaSubscriptions([account], data.entries, taxYear, asOf)[0]
      : null;
  const onSaved = async () => {
    await refreshFinancialData(client);
    setNotice('Saved. Balances and analytics are up to date.');
    setError('');
  };
  const accountName = (id: string) =>
    data?.accounts.find((item) => item.id === id)?.name ?? 'Account';
  function transferFor(entry: Contribution): TransferInput | null {
    const pair = data?.entries.filter((item) => item.transferId === entry.transferId) ?? [];
    const sent = pair.find((item) => item.amountPence < 0);
    const received = pair.find((item) => item.amountPence > 0);
    if (!sent || !received || !entry.transferId) {
      setError('This transfer is missing a linked payment.');
      return null;
    }
    return {
      id: entry.transferId,
      fromAccountId: sent.accountId,
      toAccountId: received.accountId,
      amountPence: received.amountPence,
      sentOn: sent.contributedOn,
      receivedOn: received.contributedOn,
      isPlanned: sent.isPlanned || received.isPlanned,
      isIsaTransfer:
        data!.accounts.find((item) => item.id === sent.accountId)?.isIsa === true &&
        data!.accounts.find((item) => item.id === received.accountId)?.isIsa === true &&
        received.isaTreatment === 'none',
      note: sent.note,
    };
  }
  function edit(entry: Contribution, receive = false) {
    if (entry.transferId) {
      const initial = transferFor(entry);
      if (initial)
        setEditor({
          type: 'transfer',
          initial: receive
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
        entry: receive ? { ...entry, isPlanned: false, contributedOn: asOf, taxYear } : entry,
      });
  }
  function deletePayment(entry: Contribution) {
    setRemove({
      title: entry.transferId ? 'Remove linked transfer?' : 'Remove payment?',
      description: `${formatPence(Math.abs(entry.amountPence))} on ${entry.contributedOn}. ${entry.transferId ? 'Both linked payments will be removed together.' : 'This removes the payment from funding and ISA totals.'} Calculated balances update; statement checkpoints remain authoritative.`,
      action: () => (entry.transferId ? removeTransfer(entry.transferId) : removeEntry(entry.id)),
    });
  }
  function exportCsv() {
    const lines = [
      [
        'date',
        'amount',
        'amount_pence',
        'type',
        'account',
        'note',
        'isa_treatment',
        'planned',
        'affects_balance',
        'account_id',
        'transfer_id',
      ].join(','),
      ...filtered.map((entry) =>
        [
          csvCell(entry.contributedOn),
          `${entry.amountPence < 0 ? '-' : ''}${Math.floor(Math.abs(entry.amountPence) / 100)}.${String(Math.abs(entry.amountPence) % 100).padStart(2, '0')}`,
          entry.amountPence,
          csvCell(entry.kind),
          csvCell(accountName(entry.accountId)),
          csvCell(entry.note ?? ''),
          csvCell(entry.isaTreatment),
          entry.isPlanned,
          entry.affectsBalance,
          csvCell(entry.accountId),
          csvCell(entry.transferId ?? ''),
        ].join(',')
      ),
    ];
    const url = URL.createObjectURL(
      new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `finance-payments-${from}-${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
  if (query.isPending)
    return (
      <p className="sheet-status" role="status">
        Loading payment history…
      </p>
    );
  if (query.isError || !data)
    return (
      <section className="panel">
        <h1>Payment history</h1>
        <p role="alert">Could not load your account history.</p>
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </section>
    );
  if (selectedId && !account)
    return (
      <section className="panel">
        <h1>Account unavailable</h1>
        <Link to="/activity">View all payments</Link>
      </section>
    );
  const current = account
    ? currentRate(
        data.rates.filter((item) => item.accountId === account.id),
        asOf
      )
    : null;
  return (
    <motion.div
      className="sheet activity-page"
      data-testid="activity-page"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">EVERY PAYMENT, IN ITS PLACE</p>
          <div className="account-title">
            {bank && <BankLogo name={bank.name} size="large" />}
            <h1>
              {account?.name ?? 'Your money in motion'}
              <span className="heading-dot">.</span>
            </h1>
          </div>
          <p className="page-description">
            {account
              ? `${bank?.name ?? 'Provider'} · ${TYPE_LABELS[account.type]} · ${current ? `${formatBps(current.aerBps)} AER` : 'No current rate'} · ${account.status}`
              : 'An accurate record of what you saved, moved, earned, and spent.'}
          </p>
        </div>
        <div className="activity-actions">
          {account && (
            <Button
              variant="outline"
              onClick={() => setEditor({ type: 'account' })}
              disabled={!!account.archivedAt}
            >
              <Pencil size={15} />
              Edit account
            </Button>
          )}
          <AnimatedButton
            onClick={() => setEditor({ type: 'entry', entry: null })}
            disabled={!data.accounts.some((item) => !item.archivedAt)}
          >
            <Plus size={16} />
            Record payment
          </AnimatedButton>
        </div>
      </header>
      <div className="activity-summary">
        <StarBorder className="summary-primary">
          <Metric
            label={account ? 'Calculated balance' : 'Calculated savings'}
            amount={balances}
            caption={`As of ${asOf} · from statements and posted activity`}
          />
        </StarBorder>
        <Metric
          label="Net new funding"
          amount={totals.netFundingPence}
          caption={`Deposits less withdrawals · ${from} to ${to}`}
        />
        <Metric
          label="Interest recorded"
          amount={totals.interestPence}
          caption="Actual interest paid in this period"
        />
        <Metric
          label={isa ? `${taxYear} ISA used` : 'Payments recorded'}
          amount={isa?.amountPence ?? null}
          value={isa ? undefined : String(totals.count)}
          caption={
            isa
              ? 'Based on this account’s recorded activity'
              : `${plans.length} planned · excluded from actual totals`
          }
        />
      </div>
      {unknown.length > 0 && (
        <div className="account-notice">
          <History size={18} />
          <div>
            <strong>
              {account
                ? 'Add an opening or statement balance'
                : `${unknown.length} accounts have no starting balance`}
            </strong>
            <p>
              Payments alone do not tell us the account’s opening balance. Add a closing statement
              checkpoint to include these accounts in balance analytics.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => setEditor({ type: 'checkpoint', initial: null })}
          >
            Add balance
          </Button>
        </div>
      )}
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
      <section className="panel activity-workspace">
        <div className="activity-filterbar">
          <label className="scope-control">
            Account
            <select
              aria-label="Account"
              value={selectedId}
              onChange={(event) =>
                setParams(event.target.value ? { account: event.target.value } : {})
              }
            >
              <option value="">All accounts</option>
              {data.accounts.map((item) => (
                <option key={item.id} value={item.id}>
                  {data.providers.find((provider) => provider.id === item.providerId)?.name} ·{' '}
                  {item.name}
                  {item.archivedAt ? ' (archived)' : item.status === 'closed' ? ' (closed)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            To
            <input
              type="date"
              value={to}
              min={from}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Refresh payment history"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw size={16} />
          </Button>
        </div>
        <div className="period-shortcuts">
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
              setFrom(`${taxYear.slice(0, 4)}-04-06`);
              setTo(asOf);
            }}
          >
            This tax year
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setFrom(
                [
                  ...scoped.map((entry) => entry.contributedOn),
                  ...snapshots.map((item) => item.recordedOn),
                  asOf,
                ].sort()[0] ?? asOf
              );
              setTo([...scoped.map((entry) => entry.contributedOn), asOf].sort().at(-1) ?? asOf);
            }}
          >
            All history
          </Button>
        </div>
        {from > to && (
          <p className="form-error" role="alert">
            Choose an end date on or after the start.
          </p>
        )}
        <AnimatedTabs value={tab} onChange={setTab} items={VIEWS}>
          <TabPanel value="history">
            <div className="payment-tools">
              <label className="search-field">
                <Search size={16} />
                <input
                  aria-label="Search payments"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search account names or notes…"
                />
              </label>
              <select
                aria-label="Filter payment type"
                value={kind}
                onChange={(event) => setKind(event.target.value)}
              >
                <option value="all">All types</option>
                {['deposit', 'withdrawal', 'interest', 'fee', 'adjustment'].map((key) => (
                  <option key={key} value={key}>
                    {ACTIVITY_LABELS[key as keyof typeof ACTIVITY_LABELS]}
                  </option>
                ))}
                <option value="transfers">Transfers</option>
              </select>
              <select
                aria-label="Filter payment status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="posted">Posted payments</option>
                <option value="planned">Planned payments</option>
                <option value="all">Posted and planned</option>
              </select>
              <Button variant="ghost" onClick={() => setOldest(!oldest)}>
                {oldest ? 'Oldest first' : 'Newest first'}
              </Button>
            </div>
            <div className="payment-secondary-actions">
              <Button
                variant="outline"
                onClick={() => setEditor({ type: 'transfer', initial: null })}
              >
                <ArrowLeftRight size={15} />
                Record transfer
              </Button>
              <Button variant="outline" onClick={() => setEditor({ type: 'import' })}>
                <FileUp size={15} />
                Import CSV
              </Button>
              <Button variant="ghost" onClick={exportCsv} disabled={!filtered.length}>
                <Download size={15} />
                Export filtered
              </Button>
              <span className="hint">{filtered.length} matching payments</span>
            </div>
            {filtered.length === 0 ? (
              <div className="activity-empty">
                <CalendarDays size={30} />
                <h3>No payments in this view</h3>
                <p>Record a deposit, import past payments, or widen the date range.</p>
                <Button variant="outline" onClick={() => setEditor({ type: 'entry', entry: null })}>
                  Record your first payment
                </Button>
              </div>
            ) : (
              <div className="payment-list" data-testid="payment-list">
                {filtered.slice(0, 300).map((entry) => (
                  <article
                    key={entry.id}
                    className={`payment-row ${entry.isPlanned ? 'payment-planned' : ''}`}
                    data-testid={`payment-${entry.id}`}
                  >
                    <span className={`payment-icon ${entry.amountPence < 0 ? 'outgoing' : ''}`}>
                      {entry.transferId ? (
                        <ArrowLeftRight size={17} />
                      ) : entry.amountPence > 0 ? (
                        <ArrowDownLeft size={17} />
                      ) : (
                        <ArrowUpRight size={17} />
                      )}
                    </span>
                    <div className="payment-main">
                      <strong>
                        {entry.transferId ? 'Linked transfer' : ACTIVITY_LABELS[entry.kind]}{' '}
                        <span className="payment-account">· {accountName(entry.accountId)}</span>
                      </strong>
                      <div className="payment-meta">
                        <time dateTime={entry.contributedOn}>
                          {displayDate(entry.contributedOn)}
                        </time>
                        <span>{entry.taxYear}</span>
                        {entry.isPlanned ? (
                          <span className="status">Planned</span>
                        ) : !entry.affectsBalance ? (
                          <span>History only</span>
                        ) : null}
                        {entry.isaTreatment !== 'none' && (
                          <span>{entry.isaTreatment.replaceAll('_', ' ')}</span>
                        )}
                      </div>
                      {entry.note && <p>{entry.note}</p>}
                    </div>
                    <strong className={`payment-amount ${entry.amountPence < 0 ? 'down' : 'up'}`}>
                      {entry.amountPence > 0 ? '+' : ''}
                      {formatPence(entry.amountPence)}
                    </strong>
                    <div className="payment-row-actions">
                      {entry.isPlanned && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Mark payment ${entry.id} received`}
                          title="Mark received"
                          onClick={() => edit(entry, true)}
                        >
                          <Check size={15} />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit payment ${entry.id}`}
                        title="Edit payment"
                        onClick={() => edit(entry)}
                      >
                        <Pencil size={15} />
                      </Button>
                      {!entry.transferId && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Repeat payment ${entry.id}`}
                          title="Repeat payment"
                          onClick={() => setEditor({ type: 'entry', entry, duplicate: true })}
                        >
                          <Copy size={15} />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove payment ${entry.id}`}
                        title="Remove payment"
                        onClick={() => deletePayment(entry)}
                      >
                        <Trash2 size={15} />
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
            {filtered.length > 300 && (
              <p className="hint">
                Showing the first 300 matching payments. Narrow the date range, or export to review
                all {filtered.length}.
              </p>
            )}
          </TabPanel>
          <TabPanel value="monthly">
            <MonthlyFunding
              data={data}
              accountIds={scopeIds}
              asOf={asOf}
              onRecord={(draft) => setEditor({ type: 'entry', entry: null, draft })}
            />
          </TabPanel>
          <TabPanel value="balances">
            <div className="panel-head">
              <div>
                <h2>Closing statement checkpoints</h2>
                <p className="hint">
                  The closing balance includes every movement on that day. Later payments build from
                  it.
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => setEditor({ type: 'checkpoint', initial: null })}
              >
                <Plus size={15} />
                Add balance
              </Button>
            </div>
            {snapshots.length ? (
              <div className="history-records">
                {snapshots.map((item) => (
                  <article key={item.id}>
                    <div>
                      <strong>{formatPence(item.balancePence)}</strong>
                      <p className="hint">
                        {accountName(item.accountId)} · {displayDate(item.recordedOn)}
                        {item.note ? ` · ${item.note}` : ''}
                      </p>
                      <p className="hint">
                        {reconciliation[item.id] == null
                          ? 'Opening checkpoint — earlier movements are included in this balance.'
                          : reconciliation[item.id]!.differencePence === 0
                            ? 'Reconciled — recorded payments explain this statement balance.'
                            : `${formatPence(reconciliation[item.id]!.differencePence)} unexplained difference. Expected ${formatPence(reconciliation[item.id]!.expectedPence)} from the previous statement and recorded payments.`}
                      </p>
                    </div>
                    <div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit statement ${item.id}`}
                        onClick={() => setEditor({ type: 'checkpoint', initial: item })}
                      >
                        <Pencil size={15} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove statement ${item.id}`}
                        onClick={() =>
                          setRemove({
                            title: 'Remove statement balance?',
                            description:
                              'This checkpoint will no longer anchor the balance chart. Earlier statements and recorded payments will determine the balance instead.',
                            action: () => removeCheckpoint(item.id),
                          })
                        }
                      >
                        <Trash2 size={15} />
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="hint">No statement balances recorded yet.</p>
            )}
          </TabPanel>
          <TabPanel value="rates">
            <div className="panel-head">
              <div>
                <h2>Your rate history</h2>
                <p className="hint">
                  Dated AER changes support estimates; actual interest is recorded as a payment.
                </p>
              </div>
              <Button variant="outline" onClick={() => setEditor({ type: 'rate', initial: null })}>
                <Plus size={15} />
                Add rate
              </Button>
            </div>
            {rates.length ? (
              <div className="history-records">
                {rates.map((item) => (
                  <article key={item.id}>
                    <div>
                      <strong>
                        {formatBps(item.aerBps)} AER {item.isBonus ? '· bonus' : ''}
                      </strong>
                      <p className="hint">
                        {accountName(item.accountId)} · from {displayDate(item.effectiveFrom)}
                        {item.bonusEndsOn ? ` · ends ${displayDate(item.bonusEndsOn)}` : ''}
                      </p>
                    </div>
                    <div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit rate ${item.id}`}
                        onClick={() => setEditor({ type: 'rate', initial: item })}
                      >
                        <Pencil size={15} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove rate ${item.id}`}
                        onClick={() =>
                          setRemove({
                            title: 'Remove interest rate?',
                            description:
                              'This rate will be removed from the account’s history and estimates.',
                            action: () => removeRate(item.id),
                          })
                        }
                      >
                        <Trash2 size={15} />
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="hint">No interest rates recorded yet.</p>
            )}
          </TabPanel>
        </AnimatedTabs>
      </section>
      <section className="panel">
        <header className="panel-head">
          <div>
            <h2>Balance over time</h2>
            <p className="hint">
              Statements anchor the chart; posted movements fill the days between them. Planned
              payments are excluded.
            </p>
          </div>
        </header>
        {!chartRange.success && (
          <p role="alert" className="form-error">
            Choose valid dates in order, with a range of no more than 10 years.
          </p>
        )}
        <SavingsChart
          series={[
            {
              id: 'activity',
              label: account?.name ?? 'All accounts',
              colour: 'var(--primary)',
              points: chart,
            },
          ]}
        />
      </section>
      {plans.length > 0 && (
        <section className="panel">
          <h2>Payments to follow up</h2>
          <p className="hint">Plans require confirmation. They never post automatically.</p>
          <ul className="plain">
            {plans.slice(0, 8).map((entry) => (
              <li key={entry.id}>
                <span>
                  {accountName(entry.accountId)} · {formatPence(Math.abs(entry.amountPence))}
                  <span className="hint">
                    {displayDate(entry.contributedOn)}{' '}
                    {entry.contributedOn < asOf ? '· overdue' : ''}
                  </span>
                </span>
                <Button variant="outline" onClick={() => edit(entry, true)}>
                  Mark received
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {editor?.type === 'entry' && (
        <EntryForm
          data={data}
          accountId={selectedId}
          {...(editor.draft ? { draft: editor.draft } : {})}
          entry={editor.entry}
          {...(editor.duplicate ? { duplicate: true } : {})}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {editor?.type === 'transfer' && (
        <TransferForm
          data={data}
          accountId={selectedId}
          initial={editor.initial}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {editor?.type === 'checkpoint' && (
        <CheckpointForm
          data={data}
          accountId={selectedId}
          initial={editor.initial}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {editor?.type === 'rate' && (
        <RateForm
          data={data}
          accountId={selectedId}
          initial={editor.initial}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {editor?.type === 'import' && (
        <ImportForm
          data={data}
          accountId={selectedId}
          onClose={() => setEditor(null)}
          onSaved={onSaved}
        />
      )}
      {editor?.type === 'account' && account && bank && (
        <Drawer
          editing={{
            account,
            provider: bank,
            ...accountOverviewFigures({
              today: asOf,
              type: account.type,
              maturesOn: account.maturesOn,
              depositDay: account.depositDay,
              snapshots: snapshots,
              rates: rates,
              contributionDates: scoped
                .filter((entry) => !entry.isPlanned && entry.kind === 'deposit')
                .map((entry) => entry.contributedOn),
            }),
          }}
          providers={data.providers.filter((item) => !item.archivedAt)}
          providersLoading={false}
          providersError={false}
          onRetryProviders={() => void query.refetch()}
          asOf={asOf}
          sortOrder={account.sortOrder}
          onClose={() => setEditor(null)}
          onCreated={onSaved}
          onDeleted={async () => {
            await onSaved();
            setParams({});
          }}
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
          testId="remove-payment-dialog"
        >
          <div className="form-actions">
            <Button variant="outline" disabled={removing} onClick={() => setRemove(null)}>
              Keep it
            </Button>
            <AnimatedButton
              variant="destructive"
              disabled={removing}
              onClick={async () => {
                setRemoving(true);
                try {
                  await remove.action();
                  await onSaved();
                  setRemove(null);
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : 'Could not remove the record.');
                } finally {
                  setRemoving(false);
                }
              }}
            >
              {removing ? 'Removing…' : 'Remove record'}
            </AnimatedButton>
          </div>
        </Dialog>
      )}
    </motion.div>
  );
}

function Metric({
  label,
  amount,
  value,
  caption,
}: {
  label: string;
  amount: number | null;
  value?: string | undefined;
  caption: string;
}) {
  return (
    <div className="summary-card">
      <span className="summary-label">{label}</span>
      <strong>{value ?? (amount == null ? '—' : <MoneyTicker pence={amount} />)}</strong>
      <span>{caption}</span>
    </div>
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
function MonthlyFunding({
  data,
  accountIds,
  asOf,
  onRecord,
}: {
  data: ActivityResponse;
  accountIds: string[];
  asOf: string;
  onRecord: (draft: {
    accountId: string;
    contributedOn: string;
    amountPence: number | null;
  }) => void;
}) {
  const savers = data.accounts.filter(
    (item) => accountIds.includes(item.id) && item.type === 'regular_saver'
  );
  if (!savers.length)
    return (
      <div className="activity-empty">
        <CalendarDays size={30} />
        <h3>Monthly funding is for regular savers</h3>
        <p>Set a monthly limit and deposit day in the account details to track each month.</p>
      </div>
    );
  return (
    <div className="monthly-accounts">
      {savers.map((account) => (
        <section key={account.id}>
          <div className="panel-head">
            <h2>{account.name}</h2>
            <Button
              variant="outline"
              disabled={!!account.archivedAt}
              onClick={() =>
                onRecord({
                  accountId: account.id,
                  contributedOn: asOf,
                  amountPence: account.monthlyLimitPence,
                })
              }
            >
              Record deposit
            </Button>
          </div>
          <div className="funding-months">
            {scheduledDepositDates(
              account.openedOn,
              account.depositDay ?? Number(account.openedOn.slice(8, 10)),
              12
            )
              .filter((date) => !account.maturesOn || date <= account.maturesOn)
              .map((date) => {
                const month = date.slice(0, 7);
                const paid = data.entries
                  .filter(
                    (entry) =>
                      entry.accountId === account.id &&
                      !entry.isPlanned &&
                      entry.contributedOn <= asOf &&
                      entry.contributedOn.slice(0, 7) === month &&
                      ['deposit', 'transfer_in'].includes(entry.kind)
                  )
                  .reduce((sum, entry) => sum + Math.max(0, entry.amountPence), 0);
                const target = account.monthlyLimitPence;
                const future = date > asOf;
                const state =
                  paid > 0
                    ? target != null && paid > target
                      ? 'Over limit'
                      : target != null && paid < target
                        ? 'Part funded'
                        : 'Funded'
                    : future
                      ? 'Upcoming'
                      : date === asOf
                        ? 'Due today'
                        : 'Not funded';
                return (
                  <article
                    key={month}
                    className={`funding-month ${paid > 0 ? 'funded' : future ? '' : 'unfunded'}`}
                  >
                    <span>
                      {new Intl.DateTimeFormat('en-GB', {
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Europe/London',
                      }).format(new Date(`${date}T12:00:00Z`))}
                    </span>
                    <strong>{formatPence(paid)}</strong>
                    <span>{state}</span>
                    <p className="hint">
                      {target == null
                        ? 'No monthly limit set'
                        : `${formatPence(Math.max(0, target - paid))} left`}{' '}
                      · due {date.slice(8, 10)}
                    </p>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!!account.archivedAt}
                      aria-label={`Record deposit for ${account.name} on ${date}`}
                      onClick={() =>
                        onRecord({
                          accountId: account.id,
                          contributedOn: date,
                          amountPence: target != null && target > paid ? target - paid : null,
                        })
                      }
                    >
                      {future ? 'Plan deposit' : paid > 0 ? 'Add payment' : 'Record deposit'}
                    </Button>
                  </article>
                );
              })}
          </div>
        </section>
      ))}
    </div>
  );
}
