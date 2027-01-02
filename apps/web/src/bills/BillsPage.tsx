import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarDays,
  Plus,
  RefreshCw,
  ReceiptText,
  Download,
  SlidersHorizontal,
  ArrowUpDown,
} from 'lucide-react';
import {
  addCalendarDays,
  addCalendarMonths,
  accountCategory,
  billConfigSchema,
  billMatches,
  billOccurrences,
  billsCalendar,
  billReminders,
  isBillTemplate,
  billFromTemplate,
  cancelledBillCharges,
  billSummary,
  calendarDateSchema,
  billViewPreferencesSchema,
  billUpcomingWindow,
  compareBillDisplay,
  matchesBillAmount,
  creditStatementProgress,
  formatPence,
  londonDate,
  payrollSuggestions,
  recurringBillCandidates,
  ukTaxYear,
  type Bill,
  type BillConfig,
  type BillOccurrence,
} from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { AnimatedTabs, TabPanel } from '../components/animate-ui/tabs';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { Dialog } from '../components/ui/dialog';
import { DateField } from '../components/date-field/DateField';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { loadOverview } from '../sheet/api';
import { loadCredit } from '../credit/api';
import { loadCategories } from '../spending/api';
import { loadGoals } from '../planning/api';
import { loadIncome } from '../income/api';
import { BillForm, sourceValue, type BillOptions } from './BillForm';
import { BillPayment, BillOccurrenceEditor } from './BillPayment';
import { billWrite, loadBills } from './api';
import {
  BillBulk,
  ReceiptBatch,
  ReceiptMerges,
  ReserveContext,
} from './BillConvenience';
import { BillOccurrenceCard, billDateLabel } from './BillOccurrenceCard';
import { BillsViewControls } from './BillsViewControls';
import { BillsInsights } from './BillsInsights';
import { BillReminderEditor, BillReminderSnooze } from './BillReminders';
import {
  BillManagement,
  BillQuickActions,
  BillProgress,
  BillComparison,
  BillSaveTemplate,
  BillUseTemplate,
  blankBillTemplate,
} from './BillLifeTools';
import {
  BillsPlanning,
  BillCollectionDays,
  BillSavings,
} from './BillsPlanning';
import { PayDisclosure } from '../income/PayDisclosure';
import '../income/income.css';
import './bills.css';

const TABS = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'all', label: 'All commitments' },
  { value: 'review', label: 'Review' },
  { value: 'analytics', label: 'Analytics' },
  { value: 'planning', label: 'Planning' },
  { value: 'templates', label: 'Templates' },
] as const;
const statusLabel = (s: string) =>
  ({
    needs_confirmation: 'Needs confirmation',
  no_charge: 'No charge',
    partial: 'Partially paid',
    unpaid: 'Confirmed unpaid',
    all: 'All states',
    essential: 'Essential',
    optional: 'Optional',
    upcoming: 'Upcoming',
    due: 'Due today',
    paid: 'Paid',
    failed: 'Failed',
    skipped: 'Skipped',
    waived: 'Waived',
  }[s] ?? s.replaceAll('_', ' '));
const monthlyEquivalent = (p: number) => Number((BigInt(p) + 6n) / 12n);
type Editor =
  | {
      kind: 'form';
      bill?: Bill;
      initial?: { name: string; config: BillConfig; type?: Bill['type'] };
    }
  | { kind: 'pay' | 'occurrence'; row: BillOccurrence; evidenceId?: string }
  | { kind: 'link'; evidenceId: string }
  | { kind: 'reminders'; bill: Bill }
  | {
      kind: 'manage' | 'compare' | 'save-template' | 'use-template';
      bill: Bill;
    }
  | { kind: 'quick'; bill: Bill; startAction?: 'pause' }
  | { kind: 'collection-days' | 'savings' }
  | { kind: 'history'; bill: Bill };

export function BillsPage() {
  const client = useQueryClient(),
    reduced = useReducedMotion(),
    [params, setParams] = useSearchParams();
  const [historyFrom, setHistoryFrom] = useState(
    calendarDateSchema.safeParse(params.get('since')).success
      ? params.get('since')!
      : addCalendarDays(londonDate(), -400)
  );
  const autoChecked = useRef(0);
  const query = useQuery({
      queryKey: ['bills', historyFrom],
      queryFn: () => loadBills(historyFrom),
    }),
    accounts = useQuery({
      queryKey: ['overview'],
      queryFn: () => loadOverview(),
    });
  const credit = useQuery({ queryKey: ['credit'], queryFn: loadCredit }),
    categories = useQuery({
      queryKey: ['categories'],
      queryFn: loadCategories,
    });
  const goals = useQuery({ queryKey: ['goals'], queryFn: loadGoals }),
    income = useQuery({ queryKey: ['income'], queryFn: () => loadIncome() });
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>(() => {
    try {
      const t = localStorage.getItem('finance.bills.tab');
      return TABS.find((v) => v.value === t)?.value ?? 'upcoming';
    } catch {
      return 'upcoming';
    }
  });
  const prefs = useMemo(() => {
    try {
      const saved: unknown = JSON.parse(
        localStorage.getItem('finance.bills.filters') ?? '{}'
      );
      return saved && typeof saved === 'object' && !Array.isArray(saved)
        ? Object.fromEntries(
            Object.entries(saved).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string'
            )
          )
        : {};
    } catch {
      return {};
    }
  }, []);
  const [view, setView] = useState(() => {
    try {
      const saved = billViewPreferencesSchema.safeParse(
        JSON.parse(localStorage.getItem('finance.bills.view') ?? '{}')
      );
      return saved.success ? saved.data : billViewPreferencesSchema.parse({});
    } catch {
      return billViewPreferencesSchema.parse({});
    }
  });
  const [moreFilters, setMoreFilters] = useState(false);
  const [month, setMonth] = useState(
      calendarDateSchema.safeParse(params.get('since')).success
        ? params.get('since')!.slice(0, 7)
        : londonDate().slice(0, 7)
    ),
    [search, setSearch] = useState(
      typeof prefs.search === 'string' ? prefs.search : ''
    ),
    [source, setSource] = useState(prefs.source ?? 'all'),
    [category, setCategory] = useState(prefs.category ?? 'all'),
    [filter, setFilter] = useState(prefs.filter ?? 'all'),
    [billType, setBillType] = useState(prefs.billType ?? 'all');
  const [archived, setArchived] = useState(false),
    [editor, setEditor] = useState<Editor | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState('');
  const [selectedBills, setSelectedBills] = useState<string[]>([]),
    [bulk, setBulk] = useState(false),
    [rowLimit, setRowLimit] = useState(100);
  const [payday, setPayday] = useState(addCalendarDays(londonDate(), 30));
  const data = query.data,
    today = data?.asOf ?? londonDate();
  const options: BillOptions = {
    sources: [
      ...(accounts.data?.accounts ?? [])
        .map((r) => r.account)
        .filter(
          (a) =>
            !a.archivedAt &&
            !a.isIsa &&
            ['current_account', 'easy_access'].includes(a.type)
        )
        .map((a) => ({ value: `account:${a.id}`, name: a.name })),
      ...(credit.data?.cards ?? [])
        .filter((c) => !c.archivedAt && c.status === 'active')
        .map((c) => ({ value: `card:${c.id}`, name: `${c.name} · card` })),
    ],
    categories: (categories.data ?? []).filter((c) => c.kind === 'spending'),
    goals: (goals.data ?? []).map((g) => ({ id: g.id, name: g.name })),
  };
  const from = `${month}-01`,
    to = addCalendarDays(addCalendarMonths(from, 1), -1);
  const nextRows = useMemo(
    () =>
      data
        ? billOccurrences(data, today, addCalendarMonths(today, 24), today)
        : [],
    [data, today]
  );
  const rows = useMemo(
    () =>
      data
        ? billOccurrences(
            data,
            addCalendarMonths(today, -12),
            addCalendarDays(addCalendarMonths(today, 12), -1),
            today
          )
        : [],
    [data, today]
  );
  function matchesConfig(config: BillConfig, amount: number | null) {
    return (
      (view.importance === 'all' ||
        config.essential === (view.importance === 'essential')) &&
      (view.frequency === 'all' || config.frequency === view.frequency) &&
      (view.method === 'all' || config.method === view.method) &&
      matchesBillAmount(amount, view.amount)
    );
  }
  function matchesFilters(r: BillOccurrence) {
    const bill = data?.bills.find((b) => b.id === r.billId);
    return (
      (billType === 'all' || bill?.type === billType) &&
      (!bill?.archivedAt || archived) &&
      (source === 'all' ||
        (sourceValue(r.config.source) || 'unassigned') === source) &&
      (category === 'all' ||
        (r.config.categoryId ?? 'unassigned') === category) &&
      (filter === 'all' ||
        (filter === 'essential' && r.config.essential) ||
        (filter === 'optional' && !r.config.essential) ||
        filter === r.status) &&
      `${bill?.name} ${r.config.tags.join(' ')}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      matchesConfig(r.config, r.amountPence)
    );
  }
  const visibleRows = rows.filter(matchesFilters);
  const selectedMonthRows = useMemo(
    () => (data ? billOccurrences(data, from, to, today) : []),
    [data, from, to, today]
  );
  const summary = billSummary(selectedMonthRows.filter(matchesFilters));
  const forecastRows = useMemo(
    () =>
      data
        ? billOccurrences(
            data,
            from,
            addCalendarDays(addCalendarMonths(from, 6), -1),
            today
          )
        : [],
    [data, from, today]
  );
  const names = new Map((data?.bills ?? []).map((b) => [b.id, b.name]));
  const sortRows = (items: BillOccurrence[]) =>
    [...items].sort((a, b) =>
      compareBillDisplay(
        { ...a, name: names.get(a.billId) ?? '' },
        { ...b, name: names.get(b.billId) ?? '' },
        view.sort
      )
    );
  const upcomingRows = sortRows(
    billUpcomingWindow(
      visibleRows,
      today,
      Number(view.horizon),
      ['paid', 'skipped', 'waived'].includes(filter)
    ).filter((r) => view.showSnoozed || !hiddenAttentionForData(`due:${r.id}`))
  );
  function hiddenAttentionForData(key: string) {
    return data?.attention.some(
      (a) => a.id === key && (a.dismissed || (a.until && a.until >= today))
    );
  }
  const advancedCount =
    [view.amount, view.importance, view.frequency, view.method].filter(
      (v) => v !== 'all'
    ).length + Number(view.showSnoozed);
  const filterCount =
    advancedCount +
    [source, category, billType, filter].filter((v) => v !== 'all').length +
    Number(Boolean(search));
  function resetFilters() {
    setSearch('');
    setSource('all');
    setCategory('all');
    setBillType('all');
    setFilter('all');
    setView((v) => ({
      ...v,
      amount: 'all',
      importance: 'all',
      frequency: 'all',
      method: 'all',
      showSnoozed: false,
    }));
  }
  const historyRows = data
    ? data.overrides
        .flatMap((o) =>
          billOccurrences(data, o.dueOn, o.dueOn, today).filter(
            (r) => r.id === o.id
          )
        )
        .sort((a, b) => b.dueOn.localeCompare(a.dueOn))
    : [];
  const revision = (bill: Bill) =>
    data!.revisions
      .filter((r) => r.billId === bill.id)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0]!;
  async function refresh() {
    await Promise.all(
      [
        'bills',
        'transactions',
        'budgets',
        'credit',
        'overview',
        'income',
        'activity',
        'history',
      ].map((key) => client.invalidateQueries({ queryKey: [key] }))
    );
    setStatus('Saved. Related totals are up to date.');
  }
  async function run(path: string, body?: unknown, method = 'POST') {
    setBusy(true);
    setError('');
    try {
      await billWrite(path, body, method);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (
      !data ||
      query.dataUpdatedAt === autoChecked.current ||
      !data.revisions.some((r) => r.config.autoMatch)
    )
      return;
    autoChecked.current = query.dataUpdatedAt;
    void billWrite('/reconcile')
      .then((r) => {
        if ((r as { linked: number }).linked > 0)
          return client.invalidateQueries({ queryKey: ['bills'] });
      })
      .catch((e: unknown) =>
        setError(
          e instanceof Error
            ? e.message
            : 'Automatic receipt review could not finish.'
        )
      );
  }, [data, query.dataUpdatedAt, client]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void query.refetch();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [query.refetch]);
  useEffect(() => {
    try {
      localStorage.setItem(
        'finance.bills.filters',
        JSON.stringify({ search, source, category, filter, billType })
      );
    } catch {
      /* Optional preferences. */
    }
  }, [search, source, category, filter, billType]);
  useEffect(() => {
    try {
      localStorage.setItem('finance.bills.view', JSON.stringify(view));
    } catch {
      /* Optional browser preference. */
    }
  }, [view]);
  useEffect(() => {
    setRowLimit(100);
  }, [
    view.horizon,
    view.sort,
    view.amount,
    view.importance,
    view.frequency,
    view.method,
    view.showSnoozed,
    source,
    category,
    billType,
    filter,
    search,
  ]);
  useEffect(() => {
    try {
      localStorage.setItem('finance.bills.tab', tab);
    } catch {
      /* Optional preference. */
    }
  }, [tab]);
  useEffect(() => {
    if (!data || editor) return;
    const bill = data.bills.find((b) => b.id === params.get('bill'));
    const e = data.evidence.find((r) => r.id === params.get('from'));
    const receipt = data.evidence.find(
      (r) => r.id === params.get('receipt') && r.eligible && r.amountPence > 0
    );
    if (bill) {
      setEditor({ kind: 'history', bill });
      setParams({}, { replace: true });
    } else if (receipt) {
      setEditor({ kind: 'link', evidenceId: receipt.id });
      setParams({}, { replace: true });
    } else if (e) {
      setEditor({
        kind: 'form',
        initial: {
          name: e.merchant,
          config: billConfigSchema.parse({
            anchorOn: e.postedOn,
            amountPence: Math.abs(e.amountPence),
            source: { kind: e.kind, id: e.sourceId },
            categoryId: e.categoryId,
          }),
        },
      });
      setParams({}, { replace: true });
    }
  }, [data, params, editor, setParams]);
  const hiddenAttention = (key: string) =>
    data?.attention.some(
      (a) => a.id === key && (a.dismissed || (a.until && a.until >= today))
    );
  const [showHiddenReminders, setShowHiddenReminders] = useState(false);
  const reminders = data
    ? billReminders(data, today, { includeHidden: showHiddenReminders }).filter(
        ({ bill, config }) =>
          `${bill.name} ${config.tags.join(' ')}`
            .toLowerCase()
            .includes(search.toLowerCase()) &&
          (billType === 'all' || bill.type === billType) &&
          (source === 'all' ||
            (sourceValue(config.source) || 'unassigned') === source) &&
          (category === 'all' ||
            (config.categoryId ?? 'unassigned') === category) &&
          (filter !== 'essential' || config.essential) &&
          (filter !== 'optional' || !config.essential) &&
          matchesConfig(config, config.amountPence)
      )
    : [];
  const candidates = data
    ? recurringBillCandidates(
        data.evidence.filter((e) => e.postedOn >= historyFrom)
      ).filter(
        (c) =>
          c.name.toLowerCase().includes(search.toLowerCase()) &&
          (source === 'all' || sourceValue(c.source) === source) &&
          !hiddenAttention(`candidate:${c.key}`) &&
          !data.bills.some(
            (b) =>
              !isBillTemplate(data, b.id) &&
              b.name.toLowerCase() === c.name.toLowerCase() &&
              sourceValue(revision(b).config.source) === sourceValue(c.source)
          )
      )
    : [];
  function renderRow(row: BillOccurrence) {
    const bill = data!.bills.find((b) => b.id === row.billId)!;
    return (
      <BillOccurrenceCard
        key={row.id}
        bill={bill}
        row={row}
        today={today}
        sourceName={
          row.config.source
            ? options.sources.find(
                (s) => s.value === sourceValue(row.config.source)
              )?.name ?? 'Previous / unavailable payment source'
            : 'Payment source not assigned'
        }
        categoryName={
          options.categories.find((c) => c.id === row.config.categoryId)?.name
        }
        busy={busy}
        onPay={() => setEditor({ kind: 'pay', row })}
        onEdit={() => setEditor({ kind: 'occurrence', row })}
        onHistory={() => setEditor({ kind: 'history', bill })}
        onSnooze={() =>
          void run(
            '/attention',
            {
              id: 'due:' + row.id,
              until: addCalendarDays(today, 7),
              dismissed: false,
            },
            'PUT'
          )
        }
      />
    );
  }
  const close = () => setEditor(null);
  if (query.isPending)
    return (
      <p role="status" className="sheet-status">
        Loading bills and subscriptions…
      </p>
    );
  if (!data)
    return (
      <div className="panel">
        <p role="alert">Could not load bills.</p>
        <AnimatedButton onClick={() => void query.refetch()}>
          Retry
        </AnimatedButton>
      </div>
    );
  const calendarRows = selectedMonthRows.filter(matchesFilters);
  const beforePayday = billSummary(
    rows.filter((r) => r.dueOn >= today && r.dueOn <= payday)
  );
  return (
    <motion.div
      className={`sheet bills-page bills-layout-${view.layout} bills-accent-${view.accent}`}
      data-testid="bills"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <header className="bills-toolbar">
        <div>
          <p className="eyebrow">KNOW WHAT'S COMING</p>
          <h1>
            Bills & subscriptions<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">
            Every commitment, with payment evidence and room for real life.
          </p>
        </div>
        <div className="income-actions">
          <BillsViewControls value={view} onChange={setView} />
          <AnimatedButton onClick={() => setEditor({ kind: 'form' })}>
            <Plus size={16} />
            Add bill
          </AnimatedButton>
          <AnimatedButton
            variant="outline"
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={15} />
            Refresh
          </AnimatedButton>
          <AnimatedButton
            variant="outline"
            onClick={() => {
              const stamp = new Date()
                .toISOString()
                .replace(/[-:]/g, '')
                .replace(/\.\d+Z$/, 'Z');
              const blob = new Blob(
                [
                  billsCalendar(
                    rows.filter((r) => r.dueOn >= today),
                    new Map(data.bills.map((b) => [b.id, b.name])),
                    stamp,
                    billReminders(data, today, { includeFuture: true })
                      .filter(
                        (r) =>
                          r.date >= today &&
                          r.date <= addCalendarMonths(today, 12)
                      )
                      .map((r) => ({ ...r, name: r.bill.name }))
                  ),
                ],
                { type: 'text/calendar' }
              );
              const url = URL.createObjectURL(blob),
                a = document.createElement('a');
              a.href = url;
              a.download = 'finance-bills.ics';
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            <Download size={15} />
            Calendar export
          </AnimatedButton>
        </div>
      </header>
      {status && (
        <p role="status" className="hint">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="bills-error">
          {error}
        </p>
      )}
      {(accounts.isError || credit.isError || income.isError) && (
        <p role="alert" className="income-warning">
          Some account, card or income context could not load. Bill totals are
          available; linked obligations and payment-source choices are
          incomplete.
        </p>
      )}
      {data.evidenceTruncated && (
        <p role="alert" className="income-warning">
          Receipt review is limited to the most recent 10,000 records per
          source. Discovery is incomplete; use a narrower history range before
          relying on patterns.
        </p>
      )}
      <div className="bills-filters">
        <label>
          Review receipts since
          <DateField
            value={historyFrom}
            max={today}
            onChange={(e) => {
              if (e.target.value) setHistoryFrom(e.target.value);
            }}
          />
        </label>
        <label>
          Month
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value || today.slice(0, 7))}
          />
        </label>
        <label>
          Search bills
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name or tag"
          />
        </label>
        <label>
          Payment source
          <select
            aria-label="Payment source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="all">All accounts & cards</option>
            <option value="unassigned">Unassigned source</option>
            {options.sources.map((s) => (
              <option key={s.value} value={s.value}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Bill category
          <select
            aria-label="Bill category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="all">All categories</option>
            <option value="unassigned">Uncategorised</option>
            {options.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Bill type
          <select
            aria-label="Bill type"
            value={billType}
            onChange={(e) => setBillType(e.target.value)}
          >
            <option value="all">All types</option>
            <option value="bill">Bills</option>
            <option value="subscription">Subscriptions</option>
            <option value="one_off">One-off invoices</option>
          </select>
        </label>
        <label>
          Show
          <select
            aria-label="Show"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {[
              'all',
              'essential',
              'optional',
              'upcoming',
              'due',
              'needs_confirmation',
              'paid',
              'partial',
              'failed',
              'unpaid',
              'skipped',
              'waived',
            ].map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="bill-view-toolbar">
        <label>
          <ArrowUpDown size={16} aria-hidden="true" />
          Sort bills
          <select
            aria-label="Sort bills"
            value={view.sort}
            onChange={(e) =>
              setView({
                ...view,
                sort: billViewPreferencesSchema.shape.sort.parse(
                  e.target.value
                ),
              })
            }
          >
            <option value="date">Soonest first</option>
            <option value="date_desc">Latest first</option>
            <option value="amount_desc">Largest collection</option>
            <option value="amount_asc">Smallest collection</option>
            <option value="name">Name A–Z</option>
            <option value="attention">Needs attention first</option>
          </select>
        </label>
        <label>
          Upcoming window
          <select
            aria-label="Upcoming window"
            value={view.horizon}
            onChange={(e) =>
              setView({
                ...view,
                horizon: billViewPreferencesSchema.shape.horizon.parse(
                  e.target.value
                ),
              })
            }
          >
            <option value="7">Next 7 days</option>
            <option value="30">Next 30 days</option>
            <option value="90">Next 90 days</option>
            <option value="365">Next 12 months</option>
          </select>
        </label>
        <AnimatedButton
          variant="outline"
          aria-expanded={moreFilters}
          aria-controls="bill-advanced-filters"
          onClick={() => setMoreFilters(!moreFilters)}
        >
          <SlidersHorizontal size={16} />
          More filters{advancedCount > 0 ? ` (${advancedCount})` : ''}
        </AnimatedButton>
        {filterCount > 0 && (
          <AnimatedButton variant="ghost" onClick={resetFilters}>
            Clear filters ({filterCount})
          </AnimatedButton>
        )}
      </div>
      <AnimatePresence initial={false}>
        {moreFilters && (
          <motion.div
            id="bill-advanced-filters"
            className="bills-filters bill-advanced-filters"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.2 }}
          >
            <label>
              Collection amount
              <select
                aria-label="Collection amount"
                value={view.amount}
                onChange={(e) =>
                  setView({
                    ...view,
                    amount: billViewPreferencesSchema.shape.amount.parse(
                      e.target.value
                    ),
                  })
                }
              >
                <option value="all">Any amount</option>
                <option value="small">Under £20</option>
                <option value="medium">£20 to under £100</option>
                <option value="large">£100 or more</option>
                <option value="unknown">Amount unknown</option>
              </select>
            </label>
            <label>
              Importance
              <select
                aria-label="Importance"
                value={view.importance}
                onChange={(e) =>
                  setView({
                    ...view,
                    importance:
                      billViewPreferencesSchema.shape.importance.parse(
                        e.target.value
                      ),
                  })
                }
              >
                <option value="all">Essential & optional</option>
                <option value="essential">Essential only</option>
                <option value="optional">Optional only</option>
              </select>
            </label>
            <label>
              Schedule
              <select
                aria-label="Schedule"
                value={view.frequency}
                onChange={(e) =>
                  setView({
                    ...view,
                    frequency: billViewPreferencesSchema.shape.frequency.parse(
                      e.target.value
                    ),
                  })
                }
              >
                <option value="all">Any schedule</option>
                <option value="months">Monthly / every N months</option>
                <option value="weeks">Weekly / every N weeks</option>
                <option value="years">Yearly / every N years</option>
                <option value="days">Every N days</option>
                <option value="once">One-off</option>
                <option value="dates">Dated instalments</option>
              </select>
            </label>
            <label>
              Payment method
              <select
                aria-label="Payment method"
                value={view.method}
                onChange={(e) =>
                  setView({
                    ...view,
                    method: billViewPreferencesSchema.shape.method.parse(
                      e.target.value
                    ),
                  })
                }
              >
                <option value="all">Any method</option>
                <option value="direct_debit">Direct Debit</option>
                <option value="card">Card</option>
                <option value="standing_order">Standing order</option>
                <option value="manual">Manual</option>
                <option value="unknown">Not specified</option>
              </select>
            </label>
            <label className="bills-check">
              <input
                type="checkbox"
                checked={view.showSnoozed}
                onChange={(e) =>
                  setView({ ...view, showSnoozed: e.target.checked })
                }
              />
              Include snoozed collections
            </label>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="bills-summaries">
        <div>
          <span>Known expected · {month}</span>
          <strong>
            <MoneyTicker pence={summary.expectedPence} />
          </strong>
          {summary.expectedUnknownCount > 0 && (
            <span className="hint">
              Plus {summary.expectedUnknownCount} unknown invoice amount(s)
            </span>
          )}
        </div>
        <div>
          <span>Confirmed receipts · {month}</span>
          <strong>
            <MoneyTicker pence={summary.paidPence} />
          </strong>
        </div>
        <div>
          <span>Remaining expected · {month}</span>
          <strong>
            <MoneyTicker pence={summary.remainingPence} />
          </strong>
          <span className="hint">
            {summary.unknownCount
              ? `Plus ${summary.unknownCount} unknown amount(s)`
              : 'Variable amounts remain estimates'}
          </span>
        </div>
      </div>
      <p className="hint bill-plan-note">
        Bills describe expected collections. Receipts count once in Spending or
        Credit cards. Unknown, pending and expected payments never become paid
        automatically. Calendar downloads are snapshots.
      </p>
      {(!!reminders.length ||
        data.attention.some(
          (a) =>
            !a.id.startsWith('due:') &&
            !a.id.startsWith('candidate:') &&
            !a.id.startsWith('charge:') &&
            (a.dismissed || a.until)
        )) && (
        <section className="panel">
          <h2>Deadlines to review</h2>
          <label className="bills-check">
            <input
              type="checkbox"
              checked={showHiddenReminders}
              onChange={(e) => setShowHiddenReminders(e.target.checked)}
            />
            Show snoozed and dismissed reminders
          </label>
          <ul className="bills-list">
            {reminders.map((r) => (
              <li key={r.id} className="bill-row">
                <div>
                  <strong>{r.bill.name}</strong>
                  <p>
                    {r.label} · {r.date}
                    {r.hidden
                      ? r.attention?.dismissed
                        ? ' · Dismissed'
                        : ` · Snoozed through ${r.attention?.until}`
                      : r.date < today
                      ? ' · Overdue'
                      : ''}
                  </p>
                </div>
                <AnimatedButton
                  variant="outline"
                  onClick={() =>
                    setEditor({
                      kind: ['review', 'followup', 'cancel'].includes(r.kind)
                        ? 'manage'
                        : 'history',
                      bill: r.bill,
                    })
                  }
                >
                  Review
                </AnimatedButton>
                {r.kind === 'review' && (
                  <>
                    <AnimatedButton
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          `/${r.bill.id}/manage`,
                          {
                            version: r.bill.version,
                            care: {
                              ...r.config.care,
                              reviewedOn: today,
                              reviewOn: addCalendarMonths(
                                today,
                                r.config.care.reviewEveryMonths
                              ),
                            },
                            cancellation: r.config.cancellation,
                            cancellationOn: r.config.cancellationOn,
                          },
                          'PUT'
                        )
                      }
                    >
                      Keep it
                    </AnimatedButton>
                    <AnimatedButton
                      variant="ghost"
                      onClick={() =>
                        setEditor({
                          kind: 'quick',
                          bill: r.bill,
                          startAction: 'pause',
                        })
                      }
                    >
                      Pause
                    </AnimatedButton>
                    <AnimatedButton
                      variant="ghost"
                      onClick={() =>
                        setEditor({ kind: 'manage', bill: r.bill })
                      }
                    >
                      Start cancellation
                    </AnimatedButton>
                  </>
                )}
                <AnimatedButton
                  variant="outline"
                  onClick={() => setEditor({ kind: 'reminders', bill: r.bill })}
                >
                  Configure reminders
                </AnimatedButton>
                {r.config.url && (
                  <a href={r.config.url} target="_blank" rel="noreferrer">
                    Manage with provider
                  </a>
                )}
                <BillReminderSnooze
                  today={today}
                  disabled={busy}
                  onSave={(date) =>
                    void run(
                      '/attention',
                      { id: r.id, until: date, dismissed: false },
                      'PUT'
                    )
                  }
                />
                {r.hidden && (
                  <AnimatedButton
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        '/attention',
                        { id: r.id, until: null, dismissed: false },
                        'PUT'
                      )
                    }
                  >
                    Restore reminder
                  </AnimatedButton>
                )}
                <AnimatedButton
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      '/attention',
                      {
                        id: r.id,
                        until: addCalendarDays(today, 7),
                        dismissed: false,
                      },
                      'PUT'
                    )
                  }
                >
                  Snooze 7 days
                </AnimatedButton>
                <AnimatedButton
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      '/attention',
                      { id: r.id, until: null, dismissed: true },
                      'PUT'
                    )
                  }
                >
                  Dismiss
                </AnimatedButton>
              </li>
            ))}
          </ul>
        </section>
      )}
      <AnimatedTabs
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
        items={TABS}
        label="Bills views"
      >
        <TabPanel value="upcoming">
          <section className="panel">
            <div className="bill-heading bill-section-heading">
              <div>
                <h2>Upcoming & needing confirmation</h2>
                <p className="hint">
                  {upcomingRows.length} matching collection(s) · next{' '}
                  {view.horizon === '365'
                    ? '12 months'
                    : `${view.horizon} days`}
                  {upcomingRows.some((r) => r.dueOn < today)
                    ? ' and earlier items to review'
                    : ''}
                </p>
              </div>
              <span className="bill-section-count">{upcomingRows.length}</span>
            </div>
            {!data.bills.some((b) => !isBillTemplate(data, b.id)) ? (
              <StarBorder>
                <div className="bill-preview">
                  <ReceiptText />
                  <strong>A clear picture of every bill</strong>
                  <p>
                    Add rent, utilities, subscriptions or an annual renewal.
                    Start manually or turn a Spending transaction into a bill.
                  </p>
                  <AnimatedButton onClick={() => setEditor({ kind: 'form' })}>
                    Add your first bill
                  </AnimatedButton>
                </div>
              </StarBorder>
            ) : (
              <ul className="bills-list bill-collections">
                <AnimatePresence initial={false}>
                  {upcomingRows.slice(0, rowLimit).map(renderRow)}
                </AnimatePresence>
              </ul>
            )}
            {!upcomingRows.length &&
              data.bills.some((b) => !isBillTemplate(data, b.id)) && (
                <p className="hint">
                  No collections match this view. Change the window or clear
                  filters to see more.
                </p>
              )}
            {upcomingRows.length > rowLimit && (
              <AnimatedButton
                variant="outline"
                onClick={() => setRowLimit((count) => count + 100)}
              >
                Show more outstanding history
              </AnimatedButton>
            )}
          </section>
          <section className="panel">
            <h2>Before your next payday</h2>
            <div className="bills-filters">
              <label>
                Expected payday
                <DateField
                  value={payday}
                  min={today}
                  onChange={(e) => setPayday(e.target.value)}
                />
              </label>
              <label>
                Use a payroll suggestion
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) setPayday(e.target.value);
                  }}
                >
                  <option value="">Choose a role or use a date</option>
                  {income.data?.payrollSources.flatMap((s) => {
                    const next = payrollSuggestions(
                      s,
                      income.data!.payrollPayments,
                      ukTaxYear(today),
                      today
                    ).find((p) => p.upcoming);
                    return next
                      ? [
                          <option key={s.id} value={next.paidOn}>
                            {s.name} · {next.paidOn} (expected)
                          </option>,
                        ]
                      : [];
                  })}
                </select>
              </label>
            </div>
            <p>
              <strong>{formatPence(beforePayday.remainingPence)}</strong> known
              expected commitments
              {beforePayday.unknownCount
                ? ` plus ${beforePayday.unknownCount} unknown amounts`
                : ''}
              .
            </p>
            <p className="hint">
              This is a commitments estimate, not safe-to-spend cash. Other
              spending, stale balances, variable bills and expected income can
              change the picture. Card charges are card commitments, not cash
              debits.
            </p>
          </section>
          <section className="panel">
            <h2>Other tracked obligations</h2>
            <p className="hint">
              Managed in their original workspace, never copied into bill
              spending.
            </p>
            {credit.data?.statements
              .filter((s) => {
                const p = creditStatementProgress(
                  s,
                  credit.data!.entries,
                  credit.data!.statements,
                  today
                );
                return p.remainingPence > 0 && p.status !== 'superseded';
              })
              .map((s) => (
                <p key={s.id}>
                  <Link to="/cards">
                    {credit.data!.cards.find((c) => c.id === s.cardId)?.name} ·
                    statement due {s.dueOn} ·{' '}
                    {formatPence(
                      creditStatementProgress(
                        s,
                        credit.data!.entries,
                        credit.data!.statements,
                        today
                      ).minimumRemainingPence
                    )}{' '}
                    minimum remaining
                  </Link>
                </p>
              ))}
            {income.data?.summary.deadlines
              .filter(
                (d) =>
                  d.outstandingPence > 0 &&
                  d.dueOn <= addCalendarMonths(today, 12)
              )
              .map((d) => (
                <p key={d.key}>
                  <Link to="/income">
                    {d.title} · {d.dueOn} · {formatPence(d.outstandingPence)}{' '}
                    outstanding
                    {d.estimated ? ' (estimated)' : ''}
                  </Link>
                </p>
              ))}
            {accounts.data?.accounts
              .filter(
                ({ account: a }) =>
                  accountCategory(a.type) === 'liability' &&
                  a.monthlyPaymentPence != null
              )
              .map(({ account: a }) => (
                <p key={a.id}>
                  <Link to="/">
                    {a.name} · {formatPence(a.monthlyPaymentPence!)} monthly
                    payment context; collection date unknown
                  </Link>
                </p>
              ))}
            <p className="hint">
              Tax figures carry the Income workspace’s assumptions. Loan
              principal/interest and card repayments are never duplicated as
              bill purchases.
            </p>
          </section>
        </TabPanel>
        <TabPanel value="calendar">
          <section className="panel">
            <h2>
              <CalendarDays size={18} /> Collection agenda · {month}
            </h2>
            {calendarRows.length ? (
              [...new Set(calendarRows.map((r) => r.dueOn))].map((date) => (
                <div className="bill-agenda-day" key={date}>
                  <h3 className="bill-agenda-date">
                    <time dateTime={date}>{billDateLabel(date)}</time>
                  </h3>
                  <ul className="bills-list bill-collections">
                    {sortRows(calendarRows.filter((r) => r.dueOn === date)).map(
                      renderRow
                    )}
                  </ul>
                </div>
              ))
            ) : (
              <p className="hint">No scheduled bills in this month.</p>
            )}
          </section>
        </TabPanel>
        <TabPanel value="all">
          <section className="panel">
            <div className="bill-heading">
              <h2>All commitments</h2>
              <AnimatedButton
                variant="outline"
                disabled={!selectedBills.length}
                onClick={() => setBulk(true)}
              >
                Change {selectedBills.length} selected
              </AnimatedButton>
              <label className="bills-check">
                <input
                  type="checkbox"
                  checked={archived}
                  onChange={(e) => setArchived(e.target.checked)}
                />
                Include archived
              </label>
            </div>
            <ul className="bills-list bill-commitments">
              {data.bills
                .filter(
                  (b) =>
                    !isBillTemplate(data, b.id) &&
                    (archived || !b.archivedAt) &&
                    `${b.name} ${revision(b).config.tags.join(' ')}`
                      .toLowerCase()
                      .includes(search.toLowerCase()) &&
                    (billType === 'all' || b.type === billType) &&
                    (source === 'all' ||
                      (sourceValue(revision(b).config.source) ||
                        'unassigned') === source) &&
                    (category === 'all' ||
                      (revision(b).config.categoryId ?? 'unassigned') ===
                        category) &&
                    matchesConfig(
                      revision(b).config,
                      nextRows.find((r) => r.billId === b.id)
                        ? nextRows.find((r) => r.billId === b.id)!.amountPence
                        : revision(b).config.amountPence
                    ) &&
                    (filter === 'all' ||
                      (filter === 'essential' &&
                        revision(b).config.essential) ||
                      (filter === 'optional' &&
                        !revision(b).config.essential) ||
                      rows.some(
                        (r) => r.billId === b.id && r.status === filter
                      ))
                )
                .sort((a, b) => {
                  const first = (bill: Bill) => {
                    const next = nextRows.find(
                      (r) =>
                        r.billId === bill.id &&
                        !['paid', 'waived', 'skipped'].includes(r.status)
                    );
                    return {
                      id: bill.id,
                      name: bill.name,
                      dueOn: next?.dueOn ?? null,
                      amountPence: next?.amountPence ?? null,
                      status: next?.status ?? 'none',
                    };
                  };
                  return compareBillDisplay(first(a), first(b), view.sort);
                })
                .map((bill) => {
                  const r = revision(bill),
                    previous = data.revisions
                      .filter(
                        (old) =>
                          old.billId === bill.id &&
                          old.effectiveFrom < r.effectiveFrom
                      )
                      .sort((a, b) =>
                        b.effectiveFrom.localeCompare(a.effectiveFrom)
                      )[0],
                    future = rows.filter(
                      (o) => o.billId === bill.id && o.dueOn >= today
                    ),
                    total = billSummary(future),
                    next = nextRows.find(
                      (o) =>
                        o.billId === bill.id &&
                        !['paid', 'waived', 'skipped'].includes(o.status)
                    );
                  return (
                    <li className="bill-row bill-commitment" key={bill.id}>
                      <div>
                        <label className="bills-check">
                          <input
                            type="checkbox"
                            aria-label={`Select ${bill.name}`}
                            checked={selectedBills.includes(bill.id)}
                            onChange={(e) =>
                              setSelectedBills((ids) =>
                                e.target.checked
                                  ? [...ids, bill.id]
                                  : ids.filter((id) => id !== bill.id)
                              )
                            }
                          />
                          Select
                        </label>
                        <h3>
                          {bill.name}
                          {bill.archivedAt ? ' · archived' : ''}
                        </h3>
                        <p className="hint">
                          {bill.type.replaceAll('_', ' ')} ·{' '}
                          {r.config.essential ? 'Essential' : 'Optional'}
                          {r.config.pauseFrom ? ' · Pause configured' : ''}
                          {r.config.cancellation !== 'none'
                            ? ` · Cancellation ${r.config.cancellation}`
                            : ''}
                        </p>
                        {previous?.config.amountPence != null &&
                          r.config.amountPence != null &&
                          r.config.amountPence !==
                            previous.config.amountPence && (
                            <p className="hint">
                              Price changed {r.effectiveFrom}:{' '}
                              {formatPence(previous.config.amountPence)} →{' '}
                              {formatPence(r.config.amountPence)} per collection
                            </p>
                          )}
                        <p className="hint">
                          {next
                            ? `Next ${next.dueOn}`
                            : 'No scheduled collections in the next year'}
                        </p>
                        <p className="hint">
                          Next 12 months: {formatPence(total.expectedPence)}
                          {total.expectedUnknownCount
                            ? ' plus unknown amounts'
                            : ''}{' '}
                          ·{' '}
                          {formatPence(monthlyEquivalent(total.expectedPence))}
                          /month equivalent
                        </p>
                        {r.config.endOn && (
                          <p className="hint">
                            Last collection date: {r.config.endOn}
                          </p>
                        )}
                        <BillProgress
                          data={data}
                          billId={bill.id}
                          today={today}
                        />
                        {next && (
                          <ReserveContext row={next} options={options} />
                        )}
                      </div>
                      <div className="income-actions">
                        <AnimatedButton
                          variant="outline"
                          onClick={() => setEditor({ kind: 'history', bill })}
                        >
                          Details & history
                        </AnimatedButton>
                        <AnimatedButton
                          variant="ghost"
                          onClick={() => setEditor({ kind: 'form', bill })}
                        >
                          Edit future
                        </AnimatedButton>
                        <AnimatedButton
                          variant="ghost"
                          onClick={() => setEditor({ kind: 'reminders', bill })}
                        >
                          Reminders
                        </AnimatedButton>
                        {!bill.archivedAt && (
                          <AnimatedButton
                            variant="outline"
                            onClick={() => setEditor({ kind: 'manage', bill })}
                          >
                            Manage & review
                          </AnimatedButton>
                        )}
                        {!bill.archivedAt &&
                          r.config.cancellation !== 'confirmed' && (
                            <AnimatedButton
                              variant="outline"
                              onClick={() => setEditor({ kind: 'quick', bill })}
                            >
                              Quick actions
                            </AnimatedButton>
                          )}
                        <PayDisclosure label="More options">
                          {!bill.archivedAt && (
                            <AnimatedButton
                              variant="ghost"
                              onClick={() =>
                                setEditor({ kind: 'compare', bill })
                              }
                            >
                              Compare plans
                            </AnimatedButton>
                          )}
                          <AnimatedButton
                            variant="ghost"
                            onClick={() =>
                              setEditor({ kind: 'save-template', bill })
                            }
                          >
                            Save as template
                          </AnimatedButton>
                        </PayDisclosure>
                        <AnimatedButton
                          variant="ghost"
                          onClick={() =>
                            setEditor({
                              kind: 'form',
                              initial: {
                                name: `${bill.name} copy`,
                                config: billFromTemplate(r.config, today),
                                type: bill.type,
                              },
                            })
                          }
                        >
                          Duplicate
                        </AnimatedButton>
                        <AnimatedButton
                          variant="ghost"
                          disabled={busy}
                          onClick={() =>
                            void run(`/${bill.id}/archive`, {
                              archived: !bill.archivedAt,
                            })
                          }
                        >
                          {bill.archivedAt ? 'Restore' : 'Archive'}
                        </AnimatedButton>
                      </div>
                    </li>
                  );
                })}
            </ul>
          </section>
        </TabPanel>
        <TabPanel value="review">
          {!!cancelledBillCharges(data).length && (
            <section className="panel">
              <h2>Charges after cancellation</h2>
              <p className="hint">
                Recorded charges that may need a refund or a provider follow-up.
                Matching names can be ambiguous; check final invoices before
                disputing.
              </p>
              <ul className="bills-list">
                {cancelledBillCharges(data).map(({ id, bill, evidence }) => (
                  <li key={id} className="bill-row">
                    <div>
                      <strong>{bill.name}</strong>
                      <p>
                        {evidence.postedOn} ·{' '}
                        {formatPence(evidence.amountPence)} ·{' '}
                        {evidence.merchant}
                      </p>
                    </div>
                    <AnimatedButton
                      variant="outline"
                      onClick={() => setEditor({ kind: 'manage', bill })}
                    >
                      Follow up with provider
                    </AnimatedButton>
                    <Link
                      to={evidence.kind === 'card' ? '/cards' : '/spending'}
                    >
                      Open recorded charges
                    </Link>
                    <AnimatedButton
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          '/attention',
                          { id, until: null, dismissed: true },
                          'PUT'
                        )
                      }
                    >
                      Dismiss charge
                    </AnimatedButton>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <ReceiptBatch data={data} rows={visibleRows} onSaved={refresh} />
          <section className="panel">
            <h2>Possible recurring payments</h2>
            <p className="hint">
              Patterns are suggestions. Confirm the schedule and amount before
              adding; no payments are created.
            </p>
            <ul className="bills-list">
              {candidates.map((c) => (
                <li className="bill-row" key={c.key}>
                  <div>
                    <strong>{c.name}</strong>
                    <p>
                      {c.confidence} · {c.count} receipts ·{' '}
                      {formatPence(c.amountPence)}
                      {c.variable ? ' varies' : ''}
                    </p>
                    <p className="hint">
                      Observed dates:{' '}
                      {c.evidence.map((e) => e.postedOn).join(', ')}
                    </p>
                  </div>
                  <AnimatedButton
                    onClick={() =>
                      setEditor({
                        kind: 'form',
                        initial: {
                          name: c.name.slice(0, 160),
                          config: billConfigSchema.parse({
                            anchorOn: c.lastOn,
                            amountPence: c.amountPence,
                            source: c.source,
                            variable: c.variable,
                            frequency: c.frequency,
                            interval: c.interval,
                            aliases: [c.name.slice(0, 500)],
                          }),
                        },
                      })
                    }
                  >
                    Review & add
                  </AnimatedButton>
                  <AnimatedButton
                    disabled={busy}
                    variant="ghost"
                    onClick={() =>
                      void run(
                        '/attention',
                        {
                          id: `candidate:${c.key}`,
                          until: null,
                          dismissed: true,
                        },
                        'PUT'
                      )
                    }
                  >
                    Dismiss pattern
                  </AnimatedButton>
                </li>
              ))}
            </ul>
            {!candidates.length && (
              <p className="hint">
                No new clear recurring patterns. Import more history in Spending
                or add a bill manually.
              </p>
            )}
            <AnimatedButton
              disabled={busy}
              variant="ghost"
              onClick={() =>
                void Promise.all(
                  data.attention
                    .filter((a) => a.id.startsWith('candidate:'))
                    .map((a) =>
                      run(
                        '/attention',
                        { id: a.id, until: null, dismissed: false },
                        'PUT'
                      )
                    )
                )
              }
            >
              Revisit dismissed patterns
            </AnimatedButton>
          </section>
          <section className="panel">
            <h2>Amounts to check</h2>
            <ul className="bills-list">
              {visibleRows
                .filter(
                  (r) => !['paid', 'waived', 'skipped'].includes(r.status)
                )
                .flatMap((r) => {
                  const bill = data.bills.find((b) => b.id === r.billId)!;
                  const nearby = billMatches(
                    { ...r, config: { ...r.config, variable: true } },
                    bill,
                    data.evidence,
                    data.allocations
                  );
                  return nearby
                    .filter((m) => !m.exactAmount && !r.config.variable)
                    .map((m) => (
                      <li className="bill-row" key={`${r.id}:${m.evidence.id}`}>
                        <div>
                          <strong>
                            {bill.name} · due {r.dueOn}
                          </strong>
                          <p>
                            Expected{' '}
                            {r.amountPence == null
                              ? 'amount unknown'
                              : formatPence(r.amountPence)}
                            ; receipt {m.evidence.postedOn} is{' '}
                            {formatPence(m.evidence.amountPence)}.
                          </p>
                          <p className="hint">
                            Merchant, source and date match. Review an invoice
                            change, split charge or duplicate before settling.
                          </p>
                        </div>
                        <AnimatedButton
                          variant="outline"
                          onClick={() =>
                            setEditor({
                              kind: 'pay',
                              row: r,
                              evidenceId: m.evidence.id,
                            })
                          }
                        >
                          Review different amount
                        </AnimatedButton>
                      </li>
                    ));
                })
                .slice(0, 100)}
            </ul>
            {visibleRows.some((r) => r.amountPence == null) && (
              <p className="hint">
                Some bills have no invoice amount. Edit an individual occurrence
                when the invoice arrives; the other months remain unknown.
              </p>
            )}
          </section>
          <section className="panel">
            <h2>Receipts to review</h2>
            <ul className="bills-list">
              {visibleRows
                .filter(
                  (r) =>
                    !['paid', 'waived', 'skipped'].includes(r.status) &&
                    billMatches(
                      r,
                      data.bills.find((b) => b.id === r.billId)!,
                      data.evidence,
                      data.allocations
                    ).length
                )
                .slice(0, 100)
                .map(renderRow)}
            </ul>
            <p className="hint">
              The receipt picker explains matches and available allocations.
              Multiple candidates always need your choice.
            </p>
          </section>
          <ReceiptMerges data={data} onSaved={refresh} />
        </TabPanel>
        <TabPanel value="analytics">
          <BillsInsights
            rows={selectedMonthRows.filter(matchesFilters)}
            forecast={forecastRows.filter(matchesFilters)}
            month={month}
            bills={data.bills}
            options={options}
            onCategory={(id) => {
              setCategory(id);
              setTab('calendar');
            }}
            onSource={(id) => {
              setSource(id);
              setTab('calendar');
            }}
            onBill={(bill) => setEditor({ kind: 'history', bill })}
          />
        </TabPanel>
        <TabPanel value="planning">
          <BillsPlanning
            data={data}
            search={search}
            onDates={() => setEditor({ kind: 'collection-days' })}
            onSavings={() => setEditor({ kind: 'savings' })}
            onCompare={(bill) => setEditor({ kind: 'compare', bill })}
          />
        </TabPanel>
        <TabPanel value="templates">
          <section className="panel">
            <div className="bill-heading">
              <h2>Reusable bill templates</h2>
              <AnimatedButton
                onClick={() =>
                  setEditor({
                    kind: 'form',
                    initial: { name: '', config: blankBillTemplate(today) },
                  })
                }
              >
                Create template
              </AnimatedButton>
            </div>
            <p className="hint">
              Save a familiar setup once. Templates stay out of totals and
              reminders until you use one to create a bill.
            </p>
            <ul className="bills-list">
              {data.bills
                .filter(
                  (b) =>
                    isBillTemplate(data, b.id) && (archived || !b.archivedAt)
                )
                .map((bill) => (
                  <li key={bill.id} className="bill-row">
                    <div>
                      <strong>
                        {bill.name}
                        {bill.archivedAt ? ' · archived' : ''}
                      </strong>
                      <p className="hint">
                        {revision(bill).config.frequency} ·{' '}
                        {revision(bill).config.priceStages.length} price
                        change(s)
                      </p>
                    </div>
                    {!bill.archivedAt && (
                      <>
                        <AnimatedButton
                          onClick={() =>
                            setEditor({ kind: 'use-template', bill })
                          }
                        >
                          Use template
                        </AnimatedButton>
                        <AnimatedButton
                          variant="outline"
                          onClick={() => setEditor({ kind: 'form', bill })}
                        >
                          Edit template
                        </AnimatedButton>
                      </>
                    )}
                    <AnimatedButton
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        void run(`/${bill.id}/archive`, {
                          archived: !bill.archivedAt,
                        })
                      }
                    >
                      {bill.archivedAt
                        ? 'Restore template'
                        : 'Archive template'}
                    </AnimatedButton>
                  </li>
                ))}
            </ul>
            {!data.bills.some(
              (b) => isBillTemplate(data, b.id) && !b.archivedAt
            ) && (
              <p className="hint">
                Create a template here, or choose “Save as template” under a
                commitment's More options.
              </p>
            )}
            <label className="bills-check">
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => setArchived(e.target.checked)}
              />
              Include archived templates
            </label>
          </section>
        </TabPanel>
      </AnimatedTabs>
      {bulk && (
        <BillBulk
          data={data}
          selected={data.bills.filter((b) => selectedBills.includes(b.id))}
          options={options}
          onClose={() => setBulk(false)}
          onSaved={async () => {
            await refresh();
            setSelectedBills([]);
          }}
        />
      )}
      {editor?.kind === 'link' && (
        <Dialog
          open
          title="Link receipt to a bill"
          description="Choose the collection this receipt pays. You can allocate part of it in the next step; no duplicate expense is created."
          onClose={close}
          className="bill-dialog"
        >
          <div className="bills-form">
            <label>
              Collection
              <select
                aria-label="Collection"
                defaultValue=""
                onChange={(e) => {
                  const row = [
                    ...rows,
                    ...selectedMonthRows,
                    ...historyRows,
                  ].find((r) => r.id === e.target.value);
                  if (row)
                    setEditor({
                      kind: 'pay',
                      row,
                      evidenceId: editor.evidenceId,
                    });
                }}
              >
                <option value="">Choose a bill occurrence</option>
                {[
                  ...new Map(
                    [...rows, ...selectedMonthRows, ...historyRows].map((r) => [
                      r.id,
                      r,
                    ])
                  ).values(),
                ]
                  .filter(
                    (r) => !['paid', 'waived', 'skipped'].includes(r.status)
                  )
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {data.bills.find((b) => b.id === r.billId)!.name} ·{' '}
                      {r.dueOn} ·{' '}
                      {r.remainingPence == null
                        ? 'Unknown'
                        : formatPence(r.remainingPence)}
                    </option>
                  ))}
              </select>
            </label>
            <p className="hint">
              For another historic collection, close this picker and choose its
              calendar month.
            </p>
          </div>
        </Dialog>
      )}
      {editor?.kind === 'reminders' && (
        <BillReminderEditor
          bill={editor.bill}
          config={revision(editor.bill).config}
          onClose={() => setEditor(null)}
          onSaved={refresh}
        />
      )}
      {editor?.kind === 'manage' && (
        <BillManagement
          bill={editor.bill}
          config={revision(editor.bill).config}
          today={today}
          onClose={close}
          onSaved={refresh}
        />
      )}
      {editor?.kind === 'quick' && (
        <BillQuickActions
          bill={editor.bill}
          data={data}
          today={today}
          {...(editor.startAction ? { startAction: editor.startAction } : {})}
          onClose={close}
          onSaved={refresh}
        />
      )}
      {editor?.kind === 'compare' && (
        <BillComparison
          bill={editor.bill}
          config={revision(editor.bill).config}
          onClose={close}
          onSaved={refresh}
        />
      )}
      {editor?.kind === 'save-template' && (
        <BillSaveTemplate
          bill={editor.bill}
          onClose={close}
          onSaved={refresh}
        />
      )}
      {editor?.kind === 'use-template' && (
        <BillUseTemplate
          bill={editor.bill}
          config={revision(editor.bill).config}
          today={today}
          onClose={close}
          onUse={(initial) => setEditor({ kind: 'form', initial })}
        />
      )}
      {editor?.kind === 'collection-days' && (
        <BillCollectionDays
          data={data}
          today={today}
          onClose={close}
          onSaved={refresh}
        />
      )}
      {editor?.kind === 'savings' && (
        <BillSavings data={data} today={today} onClose={close} />
      )}
      {editor?.kind === 'form' && (
        <BillForm
          minimumEffective={
            editor.bill
              ? data.overrides
                  .filter((o) => o.billId === editor.bill!.id)
                  .reduce(
                    (date, o) =>
                      o.originalOn >= date
                        ? addCalendarDays(o.originalOn, 1)
                        : date,
                    addCalendarDays(revision(editor.bill).effectiveFrom, 1)
                  )
              : today
          }
          bill={
            editor.bill
              ? data.bills.find((b) => b.id === editor.bill!.id)
              : undefined
          }
          revision={editor.bill ? revision(editor.bill) : undefined}
          initial={editor.initial}
          today={today}
          options={options}
          onClose={close}
          onSaved={refresh}
        />
      )}
      {editor?.kind === 'pay' && (
        <BillPayment
          initialEvidenceId={editor.evidenceId}
          row={editor.row}
          bill={data.bills.find((b) => b.id === editor.row.billId)!}
          data={data}
          options={options}
          onClose={close}
          onSaved={refresh}
        />
      )}
      {editor?.kind === 'occurrence' && (
        <BillOccurrenceEditor
          row={editor.row}
          savedNote={
            data.overrides.find((o) => o.id === editor.row.id)?.note ?? null
          }
          onClose={close}
          onSaved={refresh}
        />
      )}
      {editor?.kind === 'history' && (
        <Dialog
          open
          title={editor.bill.name}
          description="Price revisions and confirmed receipts are retained separately."
          onClose={close}
          className="bill-dialog"
          testId="bill-history"
        >
          <div className="bills-page">
            <p>{revision(editor.bill).config.notes}</p>
            <BillProgress data={data} billId={editor.bill.id} today={today} />
            {revision(editor.bill).config.url && (
              <a
                href={revision(editor.bill).config.url!}
                target="_blank"
                rel="noreferrer"
              >
                Manage with provider
              </a>
            )}
            <AnimatedButton
              onClick={() => setEditor({ kind: 'form', bill: editor.bill })}
            >
              Edit future terms
            </AnimatedButton>
            <h3>Price & schedule history</h3>
            <ul className="bill-history">
              {data.revisions
                .filter((r) => r.billId === editor.bill.id)
                .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
                .map((r) => (
                  <li key={r.id}>
                    From {r.effectiveFrom} ·{' '}
                    {r.config.amountPence == null
                      ? 'Amount unknown'
                      : formatPence(r.config.amountPence)}{' '}
                    · every {r.config.interval} {r.config.frequency}
                    {r.config.variable ? ' (estimated)' : ''}
                  </li>
                ))}
            </ul>
            <h3>Recorded occurrences</h3>
            <ul className="bill-history">
              {historyRows
                .filter((r) => r.billId === editor.bill.id)
                .map((r) => (
                  <li key={r.id}>
                    <strong>
                      {r.dueOn} · {statusLabel(r.status)}
                    </strong>
                    <p>
                      Paid {formatPence(r.paidPence)} · refunds{' '}
                      {formatPence(r.refundsPence)} · reimbursements{' '}
                      {formatPence(r.reimbursementsPence)}
                    </p>
                    <p className="hint">
                      Your expected share:{' '}
                      {r.amountPence == null
                        ? 'Unknown'
                        : formatPence(
                            Number(
                              (BigInt(r.amountPence) *
                                BigInt(r.config.shareBps) +
                                5000n) /
                                10000n
                            )
                          )}
                    </p>
                    <div className="income-actions">
                      <AnimatedButton
                        variant="outline"
                        onClick={() => setEditor({ kind: 'pay', row: r })}
                      >
                        Receipt / refund
                      </AnimatedButton>
                      <AnimatedButton
                        variant="ghost"
                        onClick={() =>
                          setEditor({ kind: 'occurrence', row: r })
                        }
                      >
                        Correct occurrence
                      </AnimatedButton>
                      {data.allocations
                        .filter((a) => a.occurrenceId === r.id)
                        .map((a) => (
                          <AnimatedButton
                            key={a.id}
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              void run(
                                `/allocations/${a.id}`,
                                undefined,
                                'DELETE'
                              )
                            }
                          >
                            Unlink {a.kind} {formatPence(a.amountPence)}
                            {' · '}
                            {data.evidence.find(
                              (e) =>
                                e.id === (a.transactionId ?? a.creditEntryId)
                            )?.postedOn ?? 'Receipt date unavailable'}
                          </AnimatedButton>
                        ))}
                    </div>
                    <p className="hint">
                      Unlinking keeps the Spending/card receipt and recalculates
                      bill settlement.
                    </p>
                  </li>
                ))}
            </ul>
          </div>
        </Dialog>
      )}
    </motion.div>
  );
}
