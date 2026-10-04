import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { billOccurrences, billSummary, cardSpendingEvidence } from '@finance/shared';
import { loadCredit } from '../credit/api';
import { loadBills } from '../bills/api';
import { BillsSummary } from '../bills/BillsSummary';
import {
  addCalendarMonths,
  addCalendarDays,
  budgetProgress,
  calendarDaysBetween,
  daysInCalendarMonth,
  formatPence,
  formatSignedRate,
  londonDate,
  parsePoundsToPence,
  summariseMonth,
  type Category,
  type Transaction,
} from '@finance/shared';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Link2, ReceiptText, Search, Wand2 } from 'lucide-react';
import { AnimatedTabs, TabPanel } from '../components/animate-ui/tabs';
import { Button } from '../components/ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { ApiError, loadOverview, request } from '../sheet/api';
import { loadContributions } from '../planning/api';
import { ImportWizard } from './ImportWizard';
import {
  SPENDING_KEYS,
  createRule,
  loadBudgets,
  loadCategories,
  loadTransactions,
  saveBudget,
  updateTransaction,
} from './api';

const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'transactions', label: 'Transactions' },
  { value: 'import', label: 'Import' },
  { value: 'budgets', label: 'Budgets' },
] as const;

export function SpendingPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('overview');
  const [month, setMonth] = useState(londonDate().slice(0, 7));
  const [status, setStatus] = useState<string | null>(null);
  const [sources, setSources] = useState('cash');
  const credit = useQuery({ queryKey: ['credit'], queryFn: loadCredit });
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => loadOverview() });
  const categories = useQuery({ queryKey: SPENDING_KEYS.categories, queryFn: loadCategories });
  const from = `${addCalendarMonths(`${month}-01`, -1)}`;
  const to = `${month}-${String(daysInCalendarMonth(`${month}-01`)).padStart(2, '0')}`;
  const transactions = useQuery({
    queryKey: SPENDING_KEYS.transactions(from, to),
    queryFn: () => loadTransactions({ from, to }),
  });
  const summary = useMemo(
    () => summariseMonth([...(sources !== 'cards' ? transactions.data ?? [] : []), ...(sources !== 'cash' ? cardSpendingEvidence(credit.data?.entries ?? [], categories.data ?? [], londonDate()) : [])], categories.data ?? [], month),
    [transactions.data, categories.data, credit.data, sources, month],
  );

  return (
    <motion.div className="sheet spending-page" data-testid="spending" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">WHERE THE MONEY GOES</p>
          <h1>
            Spending<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">Imported from your current account. Separate from your savings records.</p>
        </div>
        <div className="month-picker" role="group" aria-label="Month">
          <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setMonth(addCalendarMonths(`${month}-01`, -1).slice(0, 7))}>
            <ChevronLeft size={16} />
          </Button>
          <strong data-testid="spending-month">{monthName(month)}</strong>
          <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setMonth(addCalendarMonths(`${month}-01`, 1).slice(0, 7))}>
            <ChevronRight size={16} />
          </Button>
        </div>
      </header>
      {status ? (
        <p role="status" className="hint">
          {status}
        </p>
      ) : null}
      <label>Spending sources<select value={sources} onChange={(e) => setSources(e.target.value)}><option value="cash">Account transactions</option><option value="cards">Posted card spending</option><option value="all">Accounts & posted cards</option></select></label>
      {sources !== 'cash' && credit.isError && <p role="alert">Card spending could not load; totals are incomplete.</p>}
      <BillsSummary month={month} />
      <AnimatedTabs value={tab} onChange={(value) => setTab(value as typeof tab)} items={TABS} label="Spending views">
        <TabPanel value="overview">
          {transactions.isError ? <p role="alert" className="sheet-status">Could not load transactions.</p> : null}
          {transactions.isPending || sources !== 'cash' && credit.isPending ? <p className="sheet-status">Loading spending…</p> : null}
          {transactions.data && (sources === 'cash' || credit.data) ? <Overview summary={summary} onImport={() => setTab('import')} hasAny={transactions.data.length > 0} /> : null}
        </TabPanel>
        <TabPanel value="transactions">
          <p className="hint">Editable account transactions below. Posted card receipts are managed in <Link to="/cards">Credit cards</Link>; the source selector above controls summary totals.</p>
          <Transactions
            rows={(transactions.data ?? []).filter((row) => row.postedOn.startsWith(month))}
            categories={categories.data ?? []}
            onStatus={setStatus}
          />
        </TabPanel>
        <TabPanel value="import">
          <ImportWizard
            accounts={overview.data?.accounts ?? []}
            onDone={(message) => {
              setStatus(message);
              setTab('transactions');
            }}
          />
        </TabPanel>
        <TabPanel value="budgets">
          <Budgets sources={sources} month={month} categories={categories.data ?? []} summary={summary} />
        </TabPanel>
      </AnimatedTabs>
    </motion.div>
  );
}

function Overview({
  summary,
  hasAny,
  onImport,
}: {
  summary: ReturnType<typeof summariseMonth>;
  hasAny: boolean;
  onImport: () => void;
}) {
  if (!hasAny)
    return (
      <section className="panel goals-empty">
        <ReceiptText size={28} aria-hidden="true" />
        <h2>No transactions this month</h2>
        <p className="hint">Import a Monzo or Emma CSV to see where your money goes.</p>
        <Button onClick={onImport}>Import a CSV</Button>
      </section>
    );
  const change = summary.spendingPence - summary.previousSpendingPence;
  const max = Math.max(1, ...summary.byCategory.map((row) => Math.max(row.spendingPence, row.previousPence)));
  return (
    <div className="spending-overview">
      <div className="summary-grid">
        <div className="summary-card">
          <div className="summary-label">Spent</div>
          <strong data-testid="spending-total">
            <MoneyTicker pence={summary.spendingPence} />
          </strong>
          <span className={change > 0 ? 'warn' : undefined}>
            {change === 0 ? 'Same as last month' : `${change > 0 ? '+' : ''}${formatPence(change)} on last month`}
          </span>
        </div>
        <div className="summary-card">
          <div className="summary-label">Income</div>
          <strong data-testid="spending-income">
            <MoneyTicker pence={summary.incomePence} />
          </strong>
          <span>Spent {summary.incomePence > 0 ? `${Math.round((summary.spendingPence / summary.incomePence) * 100)}%` : '—'} of it</span>
        </div>
        <div className="summary-card">
          <div className="summary-label">Moved to savings</div>
          <strong>
            <MoneyTicker pence={summary.savedPence} />
          </strong>
          <span>Transfers are not spending</span>
        </div>
        <div className="summary-card">
          <div className="summary-label">Savings rate</div>
          <strong data-testid="spending-savings-rate">{summary.savingsRateBps == null ? '—' : formatSignedRate(summary.savingsRateBps).replace('+', '')}</strong>
          <span>Moved to savings ÷ income</span>
        </div>
      </div>
      <div className="dash-cards spending-cards">
        <section className="panel" aria-labelledby="by-category-heading" data-testid="spending-by-category">
          <h2 id="by-category-heading">By category</h2>
          <ul className="plain">
            {summary.byCategory.map((row) => (
              <li key={row.categoryId ?? 'none'}>
                <span>
                  <i className="swatch" style={{ background: row.colour ?? '#a8a29e' }} />
                  {row.name}
                  <strong>{formatPence(row.spendingPence)}</strong>
                </span>
                <div className="bar" title={`Last month ${formatPence(row.previousPence)}`}>
                  <motion.span
                    initial={{ width: 0 }}
                    animate={{ width: `${(Math.max(0, row.spendingPence) / max) * 100}%` }}
                    style={{ background: row.colour ?? '#a8a29e' }}
                  />
                </div>
                <span className="hint">Last month {formatPence(row.previousPence)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel" aria-labelledby="merchants-heading">
          <h2 id="merchants-heading">Top merchants</h2>
          {summary.topMerchants.length === 0 ? (
            <p className="hint">No spending yet this month.</p>
          ) : (
            <ol className="plain" data-testid="top-merchants">
              {summary.topMerchants.map((row) => (
                <li key={row.merchant}>
                  <strong>{row.merchant}</strong>
                  <span className="hint">
                    {formatPence(row.spendingPence)} · {row.count} payment{row.count === 1 ? '' : 's'}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}

function Transactions({
  rows,
  categories,
  onStatus,
}: {
  rows: readonly Transaction[];
  categories: readonly Category[];
  onStatus: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const bills = useQuery({ queryKey: ['bills'], queryFn: () => loadBills() });
  const [search, setSearch] = useState('');
  const [recurring, setRecurring] = useState(false);
  const [category, setCategory] = useState('all');
  const contributions = useQuery({ queryKey: ['contributions'], queryFn: loadContributions });
  const kindOf = (id: string | null) => categories.find((item) => item.id === id)?.kind;
  const visible = rows.filter((row) => {
    if (recurring && !bills.data?.allocations.some((a) => a.transactionId === row.id)) return false;
    const text = `${row.merchant ?? ''} ${row.description}`.toLowerCase();
    if (search && !text.includes(search.trim().toLowerCase())) return false;
    if (category === 'none') return row.categoryId == null;
    return category === 'all' || row.categoryId === category;
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof updateTransaction>[1] }) => updateTransaction(id, patch),
    onSuccess: () => Promise.all(['transactions', 'bills'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
    onError: (error) => onStatus(error instanceof ApiError ? error.message : 'Could not update the transaction.'),
  });
  const always = useMutation({
    mutationFn: async (row: Transaction) => {
      if (!row.merchant || !row.categoryId) throw new Error('Choose a category first.');
      await createRule({ match: 'equals', pattern: row.merchant, field: 'merchant', categoryId: row.categoryId, priority: 10 });
      const others = rows.filter((other) => other.id !== row.id && other.merchant === row.merchant && other.categoryId !== row.categoryId);
      for (const other of others.slice(0, 100)) await updateTransaction(other.id, { categoryId: row.categoryId });
      return others.length;
    },
    onSuccess: async (count, row) => {
      onStatus(`${row.merchant} will always be ${categories.find((item) => item.id === row.categoryId)?.name}. Updated ${count} more.`);
      await Promise.all(['transactions', 'bills'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
      await queryClient.invalidateQueries({ queryKey: SPENDING_KEYS.rules });
    },
    onError: (error) => onStatus(error instanceof Error ? error.message : 'Could not create the rule.'),
  });
  return (
    <div className="transactions-view">
      <div className="account-tools">
        <label className="search-field">
          <Search size={17} />
          <input aria-label="Search transactions" placeholder="Search merchants or descriptions…" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label>
          <span className="sr-only">Filter by category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)} data-testid="transaction-filter">
            <option value="all">All categories</option>
            <option value="none">Uncategorised</option>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="bills-check"><input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />Recurring receipts</label><Button variant="outline" asChild>
          <a href="/api/export/transactions.csv" data-testid="export-transactions">
            <Download size={15} /> Export CSV
          </a>
        </Button>
      </div>
      {visible.length === 0 ? (
        <p className="sheet-status">No transactions match.</p>
      ) : (
        <div className="audit-table-wrap">
          <table className="interest-table" data-testid="transaction-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Merchant</th>
                <th>Category</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const transfer = kindOf(row.categoryId) === 'transfer';
                const matches = transfer
                  ? (contributions.data ?? []).filter(
                      (entry) =>
                        Math.abs(entry.amountPence) === Math.abs(row.amountPence) &&
                        Math.abs(calendarDaysBetween(entry.contributedOn, row.postedOn)) <= 3,
                    )
                  : [];
                return (
                  <tr key={row.id} data-testid={`transaction-${row.id}`}>
                    <td>{row.postedOn}</td>
                    <td>
                      <strong>{row.merchant ?? row.description}</strong>
                      {row.amountPence < 0 && !transfer && <Link to={`/bills?from=${encodeURIComponent(row.id)}&since=${row.postedOn}`}>Create bill / subscription</Link>}
                      {row.amountPence < 0 && !transfer && kindOf(row.categoryId) !== "income" && <Link to={`/bills?receipt=${encodeURIComponent(row.id)}&since=${row.postedOn}`}>Link existing receipt to bill</Link>}
                      {bills.data?.allocations.filter((a) => a.transactionId === row.id).map((a) => { const occurrence = bills.data!.overrides.find((o) => o.id === a.occurrenceId); return occurrence ? <Link key={a.id} to={`/bills?bill=${encodeURIComponent(occurrence.billId)}`}>Recurring · {bills.data!.bills.find((b) => b.id === occurrence.billId)?.name}</Link> : null; })}
                      {row.merchant ? <span className="hint">{row.description}</span> : null}
                    </td>
                    <td>
                      <div className="transaction-category">
                        <select
                          aria-label={`Category for ${row.merchant ?? row.description} on ${row.postedOn}`}
                          value={row.categoryId ?? ''}
                          onChange={(event) => update.mutate({ id: row.id, patch: { categoryId: event.target.value || null } })}
                        >
                          <option value="">Uncategorised</option>
                          {categories.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                        {row.merchant && row.categoryId ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Always categorise ${row.merchant} as ${categories.find((item) => item.id === row.categoryId)?.name}`}
                            title="Always categorise this merchant like this"
                            disabled={always.isPending}
                            onClick={() => always.mutate(row)}
                          >
                            <Wand2 size={14} />
                          </Button>
                        ) : null}
                      </div>
                      {transfer ? (
                        <label className="transfer-link">
                          <Link2 size={12} aria-hidden="true" />
                          <span className="sr-only">Link to a savings movement</span>
                          <select
                            value={row.contributionId ?? ''}
                            onChange={(event) => update.mutate({ id: row.id, patch: { contributionId: event.target.value || null } })}
                          >
                            <option value="">{matches.length ? 'Link a savings movement…' : 'No matching savings movement'}</option>
                            {matches.map((entry) => (
                              <option key={entry.id} value={entry.id}>
                                {entry.contributedOn} · {formatPence(entry.amountPence)}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                    </td>
                    <td className={`num${row.amountPence > 0 ? ' up' : ''}`}>{formatPence(row.amountPence)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">
        Linking a transfer only records the match. It never creates or changes a savings payment.
      </p>
    </div>
  );
}

function Budgets({ month, categories, summary, sources }: { sources: string; month: string; categories: readonly Category[]; summary: ReturnType<typeof summariseMonth> }) {
  const queryClient = useQueryClient();
  const budgets = useQuery({ queryKey: SPENDING_KEYS.budgets(month), queryFn: () => loadBudgets(month) });
  const bills = useQuery({ queryKey: ['bills'], queryFn: () => loadBills() });
  const [copyPreview, setCopyPreview] = useState<Awaited<ReturnType<typeof loadBudgets>> | null>(null);
  const [copyPending, setCopyPending] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: saveBudget,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: SPENDING_KEYS.budgets(month) }),
    onError: () => setError('Could not save the budget.'),
  });
  const progress = budgetProgress(budgets.data ?? [], summary);
  const spending = categories.filter((item) => item.kind === 'spending');
  return (
    <section className="panel" aria-labelledby="budgets-heading" data-testid="budgets">
      <h2 id="budgets-heading">Budgets for {monthName(month)}</h2>
      <Button variant="outline" disabled={copyPending} onClick={() => { setCopyPending(true); void loadBudgets(addCalendarMonths(`${month}-01`, -1).slice(0, 7)).then((rows) => setCopyPreview(rows.filter((r) => !budgets.data?.some((b) => b.categoryId === r.categoryId)))).catch(() => setError('Could not load previous budgets.')).finally(() => setCopyPending(false)); }}>Preview previous month's budgets</Button>
      {copyPreview && <div className="panel"><p>{copyPreview.length} missing category budgets will be copied to {month}. Existing budgets stay unchanged.</p><ul>{copyPreview.map((b) => <li key={b.id}>{categories.find((c) => c.id === b.categoryId)?.name} · {formatPence(b.amountPence)}</li>)}</ul><Button disabled={copyPending || !copyPreview.length} onClick={() => { setCopyPending(true); void request('/api/budgets/copy', { method: 'POST', body: JSON.stringify({ from: addCalendarMonths(`${month}-01`, -1).slice(0, 7), to: month }) }).then(() => { setCopyPreview(null); return queryClient.invalidateQueries({ queryKey: SPENDING_KEYS.budgets(month) }); }).catch(() => setError('Could not copy budgets.')).finally(() => setCopyPending(false)); }}>Confirm copy</Button><Button variant="ghost" onClick={() => setCopyPreview(null)}>Cancel copy</Button></div>}
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      <ul className="plain budget-list">
        {spending.map((item) => {
          const row = progress.find((entry) => entry.categoryId === item.id);
          const draft = drafts[item.id] ?? (row ? (row.budgetPence / 100).toFixed(2) : '');
          return (
            <li key={item.id}>
              <span>
                <i className="swatch" style={{ background: item.colour }} />
                {item.name}
                <strong>{row ? `${formatPence(row.spentPence)} of ${formatPence(row.budgetPence)}` : 'No budget'}</strong>
                {bills.data && (() => { const commitments = billSummary(billOccurrences(bills.data, `${month}-01`, addCalendarDays(addCalendarMonths(`${month}-01`, 1), -1), bills.data.asOf).filter((r) => r.config.categoryId === item.id && (!r.config.source || sources === 'all' || sources === 'cash' && r.config.source.kind === 'account' || sources === 'cards' && r.config.source.kind === 'card'))); return <span className="hint">Upcoming bills inside this budget: {formatPence(commitments.remainingPence)}{commitments.unknownCount ? ' plus unknown amounts' : ''}{row ? ` · Estimated room after bills: ${formatPence(row.remainingPence - commitments.remainingPence)}` : ''}</span>; })()}
              </span>
              {row ? (
                <div className="bar" role="progressbar" aria-label={`${item.name} budget used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((row.spentPence / Math.max(1, row.budgetPence)) * 100))}>
                  <motion.span
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(100, (Math.max(0, row.spentPence) / Math.max(1, row.budgetPence)) * 100)}%` }}
                    className={row.overBudget ? 'fscs-fill fscs-red' : undefined}
                  />
                </div>
              ) : null}
              <form
                className="budget-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const amountPence = parsePoundsToPence(draft);
                  if (amountPence == null || amountPence < 0) return setError(`Enter a budget for ${item.name} like 250`);
                  setError(null);
                  save.mutate({ categoryId: item.id, month, amountPence });
                }}
              >
                <input
                  aria-label={`Budget for ${item.name} (£)`}
                  inputMode="decimal"
                  value={draft}
                  placeholder="£"
                  onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))}
                />
                <Button type="submit" variant="outline" size="sm">
                  Save
                </Button>
              </form>
            </li>
          );
        })}
      </ul>
      <p className="hint">Spending counts money out less refunds. Transfers to your own accounts are left out.</p>
    </section>
  );
}

function monthName(month: string): string {
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T12:00:00Z`));
}
