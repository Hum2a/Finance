import { arrayMove } from '@dnd-kit/sortable';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatPence,
  awaitingRollover,
  countsAsSavings,
  latestCpi,
  latestReferenceRate,
  londonDate,
  providersOverLimit,
  parsePercentToBps,
  parsePoundsToPence,
  type AccountOverviewRow,
  type OverviewResponse,
} from '@finance/shared';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { CalendarCheck, LayoutGrid, Table2, Plus, Search, RefreshCw, X, Wallet, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';
import { DateField } from '../components/date-field/DateField';
import { RolloverDialog } from '../rollover/RolloverDialog';
import { motion } from 'motion/react';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';
import { SavingsSummary } from '../components/summary';
import { BillsSummary } from '../bills/BillsSummary';
import { createRate, loadOverview, loadProviders, saveBalances, updateAccount } from './api';
import { Cards } from './Cards';
import { SheetProvider, type SheetContextValue } from './context';
import { Drawer } from './Drawer';
import type { EditField } from './editing';
import { Grid } from './Grid';
import { REFERENCE_RATES_KEY, loadReferenceRates } from '../rates/api';
import { exposureFor } from '../dashboard/DepositProtection';
import {
  filterAccounts,
  groupSheetRows,
  moveCell,
  rowBalance,
  rowChange,
  sheetColumns,
  summariseBalances,
  visibleAccountIds,
  type GroupMode,
  type AccountFilter,
  type SheetColumn,
} from './model';

export function Sheet() {
  const queryClient = useQueryClient();
  const overview = useQuery({ queryKey: OVERVIEW_KEY, queryFn: () => loadOverview(true) });
  const [showMatured, setShowMatured] = useState(false);
  const [rolling, setRolling] = useState<AccountOverviewRow | null>(null);
  const [groupMode, setGroupMode] = useState<GroupMode>(storedGroup);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<SheetContextValue['editing']>(null);
  const [focus, setFocus] = useState<{ accountId: string; col: number } | null>(null);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [accountEditor, setAccountEditor] = useState<
    { mode: 'create' } | { mode: 'edit'; row: AccountOverviewRow } | null
  >(null);
  const narrow = useNarrow();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AccountFilter>('all');
  const [cardView, setCardView] = useState(false);
  const [showSpread, setShowSpread] = useState(() => storedFlag('finance.spread'));
  const [showReal, setShowReal] = useState(() => storedFlag('finance.real'));
  const columns = useMemo(() => sheetColumns({ spread: showSpread, real: showReal }), [showSpread, showReal]);
  const referenceRates = useQuery({ queryKey: REFERENCE_RATES_KEY, queryFn: loadReferenceRates });

  const providers = useQuery({
    queryKey: ['providers'],
    queryFn: loadProviders,
    enabled: accountEditor != null,
  });

  const allRows = useMemo(() => overview.data?.accounts ?? [], [overview.data]);
  const activeRows = useMemo(() => allRows.filter((row) => row.account.status === 'active'), [allRows]);
  const rows = showMatured ? allRows : activeRows;
  const awaiting = activeRows.filter((row) => awaitingRollover(row.account, asOfDate(overview.data)));
  const asOf = overview.data?.asOf ?? londonDate();
  const recordedOn = pickedDate ?? asOf;
  const baseRateBps = referenceRates.data
    ? (latestReferenceRate(referenceRates.data, 'boe_base', asOf)?.rateBps ?? null)
    : null;
  const cpiBps = referenceRates.data ? (latestCpi(referenceRates.data, asOf)?.rateBps ?? null) : null;
  const filteredRows = useMemo(
    () => filterAccounts(rows, search, filter, asOf),
    [rows, search, filter, asOf],
  );
  const groups = useMemo(() => groupSheetRows(filteredRows, groupMode), [filteredRows, groupMode]);
  const visibleIds = useMemo(() => visibleAccountIds(groups, collapsed), [groups, collapsed]);
  const rowById = useMemo(() => new Map(rows.map((row) => [row.account.id, row])), [rows]);
  const totals = useMemo(
    () =>
      summariseBalances(
        // Net savings: pensions and liabilities are shown but never added in.
        rows.filter((row) => countsAsSavings(row.account)).map((row) => ({
          balancePence: rowBalance(row.latestBalancePence, drafts[row.account.id]),
          isIsa: row.account.isIsa,
          isRegularSaver: row.account.type === 'regular_saver',
          changePence: rowChange(row.latestBalancePence, row.deltaPence, drafts[row.account.id]),
        })),
      ),
    [rows, drafts],
  );
  const changeCount = Object.keys(drafts).length;

  const save = useMutation({
    mutationFn: (
      items: {
        account_id: string;
        balance_pence: number;
        recorded_on: string;
      }[],
    ) => saveBalances(items),
    onSuccess: async () => {
      setDrafts({});
      setEditing(null);
      setStatus('Balances saved.');
      await queryClient.invalidateQueries({ queryKey: ['overview'] });
    },
    onError: (error: unknown) => {
      setStatus(error instanceof Error ? error.message : 'Could not save');
    },
  });

  useEffect(() => {
    if (!focus) return;
    const node = document.querySelector<HTMLElement>(
      `[data-cell="${CSS.escape(focus.accountId)}:${focus.col}"]`,
    );
    if (node && document.activeElement !== node) node.focus();
  }, [focus, collapsed, groupMode, narrow, rows]);

  function focusCell(accountId: string, col: number) {
    setFocus((current) =>
      current?.accountId === accountId && current.col === col ? current : { accountId, col },
    );
  }

  function commitBalance(accountId: string, raw: string): boolean {
    const row = rowById.get(accountId);
    if (!row) return false;
    if (raw.trim() === '') {
      setDrafts((current) => omitKey(current, accountId));
      setEditing((current) =>
        current?.accountId === accountId && current.field === 'balance' ? null : current,
      );
      setStatus(null);
      return true;
    }
    const pence = parsePoundsToPence(raw);
    if (pence == null) {
      setStatus('Enter an amount like 1,234.56 or £1234');
      return false;
    }
    setDrafts((current) =>
      pence === row.latestBalancePence
        ? omitKey(current, accountId)
        : { ...current, [accountId]: pence },
    );
    setEditing((current) =>
      current?.accountId === accountId && current.field === 'balance' ? null : current,
    );
    setStatus(null);
    return true;
  }

  function commitField(accountId: string, field: EditField, raw: string): boolean {
    if (field === 'balance') return commitBalance(accountId, raw);
    const row = rowById.get(accountId);
    if (!row) return false;
    if (field === 'aer') {
      const bps = parsePercentToBps(raw);
      if (bps == null) {
        setStatus('Enter an AER like 5.25');
        return false;
      }
      setEditing(null);
      setStatus(null);
      if (bps !== row.aerBps) {
        void createRate({ accountId, aerBps: bps, effectiveFrom: asOf })
          .then(() => queryClient.invalidateQueries({ queryKey: ['overview'] }))
          .catch((error: unknown) => {
            setStatus(error instanceof Error ? error.message : 'Could not save the rate');
          });
      }
      return true;
    }
    const notes = raw.trim() === '' ? null : raw.trim();
    setEditing(null);
    setStatus(null);
    if (notes === (row.account.notes ?? null)) return true;
    void updateAccount(accountId, { notes })
      .then(() => queryClient.invalidateQueries({ queryKey: ['overview'] }))
      .catch((error: unknown) => {
        setStatus(error instanceof Error ? error.message : 'Could not save the note');
      });
    return true;
  }

  function begin(accountId: string, field: EditField) {
    const row = rowById.get(accountId);
    if (!row) return;
    if (field === 'notes') {
      setEditing({ accountId, field, value: row.account.notes ?? '' });
      return;
    }
    if (field === 'aer') {
      setEditing({
        accountId,
        field,
        value: row.aerBps == null ? '' : (row.aerBps / 100).toFixed(2),
      });
      return;
    }
    const draft = drafts[accountId];
    setEditing({
      accountId,
      field,
      value: draft === undefined ? '' : (draft / 100).toFixed(2),
    });
  }

  function moveFrom(
    accountId: string,
    col: number,
    key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Tab',
    shift: boolean,
  ) {
    const row = visibleIds.indexOf(accountId);
    if (row < 0) return;
    const next = moveCell({
      row,
      col,
      rowCount: visibleIds.length,
      colCount: columns.length,
      key,
      shift,
    });
    const nextId = visibleIds[next.row];
    if (!nextId) return;
    setFocus((current) =>
      current?.accountId === nextId && current.col === next.col
        ? current
        : { accountId: nextId, col: next.col },
    );
  }

  function onCellKeyDown(event: KeyboardEvent, accountId: string, col: number) {
    const column = columns[col];
    if (!column) return;
    const field = fieldFor(column);
    const isEditing = editing?.accountId === accountId && field != null && editing.field === field;
    if (event.key === 'Escape') {
      event.preventDefault();
      setEditing(null);
      setStatus(null);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (isEditing && field && editing) {
        if (commitField(accountId, field, editing.value))
          moveFrom(accountId, col, 'ArrowDown', false);
        return;
      }
      if (field) begin(accountId, field);
      else moveFrom(accountId, col, 'ArrowDown', false);
      return;
    }
    if (event.key === 'Tab' || event.key.startsWith('Arrow')) {
      const key = arrowKey(event.key);
      if (!key) return;
      if (isEditing && field && editing && !commitField(accountId, field, editing.value)) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      moveFrom(accountId, col, key, event.shiftKey);
      return;
    }
    if (!isEditing && field && field !== 'notes' && isStarter(column, event.key)) {
      event.preventDefault();
      const value = event.key === '£' || event.key === '%' ? '' : event.key;
      setEditing({ accountId, field, value });
      setStatus(null);
      focusCell(accountId, col);
    }
  }

  function reorder(activeId: string, overId: string) {
    const group = groups.find((item) => item.rows.some((row) => row.account.id === activeId));
    if (!group || !group.rows.some((row) => row.account.id === overId)) return;
    const ids = group.rows.map((row) => row.account.id);
    const from = ids.indexOf(activeId);
    const to = ids.indexOf(overId);
    if (from < 0 || to < 0 || from === to) return;
    const next = arrayMove(ids, from, to);
    const order = new Map(next.map((id, index) => [id, index]));
    queryClient.setQueryData<OverviewResponse>(OVERVIEW_KEY, (current) => {
      if (!current) return current;
      return {
        ...current,
        accounts: current.accounts.map((row) => {
          const sortOrder = order.get(row.account.id);
          return sortOrder === undefined ? row : { ...row, account: { ...row.account, sortOrder } };
        }),
      };
    });
    void Promise.all(
      next.flatMap((id, index) => {
        const previous = group.rows.find((row) => row.account.id === id)?.account.sortOrder;
        return previous === index ? [] : [updateAccount(id, { sortOrder: index })];
      }),
    ).catch((error: unknown) => {
      setStatus(error instanceof Error ? error.message : 'Could not reorder');
      void queryClient.invalidateQueries({ queryKey: ['overview'] });
    });
  }

  function toggleColumn(key: 'finance.spread' | 'finance.real', set: typeof setShowSpread) {
    set((current) => {
      try {
        localStorage.setItem(key, current ? 'off' : 'on');
      } catch {
        // The sheet still works if storage is blocked.
      }
      return !current;
    });
  }

  function chooseGroup(mode: GroupMode) {
    setGroupMode(mode);
    try {
      localStorage.setItem('finance.group', mode);
    } catch {
      // The sheet still works if storage is blocked.
    }
  }

  const overLimitProviderIds = useMemo(() => providersOverLimit(exposureFor(activeRows, asOf)), [activeRows, asOf]);

  const value: SheetContextValue = {
    asOf,
    columns,
    baseRateBps,
    cpiBps,
    overLimitProviderIds,
    groups,
    collapsed,
    toggleGroup: (key) => setCollapsed((current) => ({ ...current, [key]: !current[key] })),
    drafts,
    editing,
    focus,
    focusCell,
    visibleIds,
    onCellKeyDown,
    onEditValue: (next) =>
      setEditing((current) => (current ? { ...current, value: next } : current)),
    startEdit: (accountId, field, next) => {
      setEditing({ accountId, field, value: next });
      setStatus(null);
    },
    commitBalance,
    reorder,
    editAccount: (accountId) => {
      const row = rowById.get(accountId);
      if (row) setAccountEditor({ mode: 'edit', row });
    },
  };

  const nextSort = rows.reduce((max, row) => Math.max(max, row.account.sortOrder), -1) + 1;

  return (
    <motion.div
      className="sheet"
      data-testid="sheet"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">YOUR SAVINGS, IN ONE PLACE</p>
          <h1>
            Accounts<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">
            A clear view of every account. A little closer to your goals.
          </p>
        </div>
        <div className="toolbar-actions">
          <Button variant="outline" asChild>
            <Link to="/quick-update" data-testid="quick-update-link">
              <Zap size={16} /> Quick update
            </Link>
          </Button>
          <AnimatedButton data-testid="add-account" onClick={() => setAccountEditor({ mode: 'create' })}>
            <Plus size={16} />
            Add account
          </AnimatedButton>
        </div>
      </header>
      <SavingsSummary rows={activeRows} drafts={drafts} />
      <BillsSummary />
      {awaiting.length > 0 ? (
        <section className="rollover-banner" data-testid="rollover-banner" aria-label="Matured accounts">
          <CalendarCheck size={18} aria-hidden="true" />
          <div>
            <strong>{awaiting.length === 1 ? 'An account has matured' : `${awaiting.length} accounts have matured`}</strong>
            <span className="hint">Record the final balance and move the money so your totals stay right.</span>
          </div>
          <div className="rollover-actions">
            {awaiting.map((row) => (
              <Button key={row.account.id} variant="outline" size="sm" data-testid={`rollover-${row.account.id}`} onClick={() => setRolling(row)}>
                {row.provider.name} {row.account.name}: what next?
              </Button>
            ))}
          </div>
        </section>
      ) : null}
      <div className="account-tools">
        <label className="search-field">
          <Search size={17} />
          <input
            aria-label="Search accounts"
            placeholder="Search accounts or providers…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Clear search"
              onClick={() => setSearch('')}
            >
              <X size={15} />
            </Button>
          )}
        </label>
        <div className="filter-tabs" role="group" aria-label="Filter accounts">
          {(
            [
              ['all', 'All accounts'],
              ['isa', 'ISAs'],
              ['regular', 'Regular savers'],
              ['stale', 'Needs update'],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              variant="ghost"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      <div className="table-toolbar">
        <span className="hint">
          {filteredRows.length} of {rows.length} accounts
        </span>
        <div className="segmented" role="group" aria-label="Group accounts">
          <button
            type="button"
            data-testid="group-toggle-provider"
            aria-pressed={groupMode === 'provider'}
            onClick={() => chooseGroup('provider')}
          >
            Provider
          </button>
          <button
            type="button"
            data-testid="group-toggle-type"
            aria-pressed={groupMode === 'type'}
            onClick={() => chooseGroup('type')}
          >
            Type
          </button>
          <button
            type="button"
            data-testid="group-toggle-category"
            aria-pressed={groupMode === 'category'}
            onClick={() => chooseGroup('category')}
          >
            Category
          </button>
        </div>
        <button
          type="button"
          className="column-toggle"
          data-testid="matured-toggle"
          aria-pressed={showMatured}
          onClick={() => setShowMatured((current) => !current)}
        >
          Show matured
        </button>
        {!narrow && !cardView && (
          <button
            type="button"
            className="column-toggle"
            data-testid="spread-toggle"
            aria-pressed={showSpread}
            title={baseRateBps == null ? 'Set the base rate in Settings to see spreads' : undefined}
            onClick={() => toggleColumn('finance.spread', setShowSpread)}
          >
            Spread vs base
          </button>
        )}
        {!narrow && !cardView && (
          <button
            type="button"
            className="column-toggle"
            data-testid="real-toggle"
            aria-pressed={showReal}
            title={cpiBps == null ? 'Set CPI in Settings to see real rates' : undefined}
            onClick={() => toggleColumn('finance.real', setShowReal)}
          >
            Real rate
          </button>
        )}
        {!narrow && (
          <div className="segmented" role="group" aria-label="Account view">
            <Button
              size="icon"
              variant="ghost"
              aria-label="Table view"
              aria-pressed={!cardView}
              onClick={() => setCardView(false)}
            >
              <Table2 size={17} />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Card view"
              aria-pressed={cardView}
              onClick={() => setCardView(true)}
            >
              <LayoutGrid size={17} />
            </Button>
          </div>
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh accounts"
          disabled={overview.isFetching}
          onClick={() => void overview.refetch()}
        >
          <RefreshCw size={16} className={overview.isFetching ? 'refreshing' : ''} />
        </Button>
      </div>
      {overview.isPending ? <p className="sheet-status">Loading accounts…</p> : null}
      {overview.isError ? (
        <p className="sheet-status">
          {overview.error instanceof Error ? overview.error.message : 'Could not load accounts'}
        </p>
      ) : null}
      {overview.data && filteredRows.length > 0 ? (
        <SheetProvider value={value}>{narrow || cardView ? <Cards /> : <Grid />}</SheetProvider>
      ) : null}
      {overview.data && filteredRows.length === 0 && (
        <div className="empty-state">
          <Wallet size={30} />
          <h2>{rows.length === 0 ? 'Your savings story starts here' : 'No matching accounts'}</h2>
          <p className="hint">
            {rows.length === 0
              ? 'Add your first account to start building the bigger picture.'
              : 'Try another search or clear your filters.'}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              if (rows.length === 0) setAccountEditor({ mode: 'create' });
              else {
                setSearch('');
                setFilter('all');
              }
            }}
          >
            {rows.length === 0 ? 'Add an account' : 'Clear filters'}
          </Button>
        </div>
      )}
      <footer className="totals">
        <span data-testid="footer-total">Total {money(totals.totalPence)}</span>
        <span data-testid="footer-isa">ISAs {money(totals.isaPence)}</span>
        <span data-testid="footer-regular">Regular savers {money(totals.regularPence)}</span>
        <span data-testid="footer-change">Change {signedMoney(totals.changePence)}</span>
      </footer>
      <div className={`savebar${changeCount > 0 ? ' has-changes' : ''}`}>
        <label>
          Balance date
          <DateField
            data-testid="balance-date"
            value={recordedOn}
            onChange={(event) => setPickedDate(event.target.value)}
          />
        </label>
        <p className="save-status" role="status">
          {status}
        </p>
        <button
          type="button"
          data-testid="discard-changes"
          disabled={changeCount === 0 || save.isPending}
          onClick={() => {
            setDrafts({});
            setEditing((current) => (current?.field === 'balance' ? null : current));
            setStatus(null);
          }}
        >
          Discard
        </button>
        <button
          type="button"
          data-testid="save-changes"
          disabled={changeCount === 0 || save.isPending}
          onClick={() => {
            save.mutate(
              Object.entries(drafts).map(([account_id, balance_pence]) => ({
                account_id,
                balance_pence,
                recorded_on: recordedOn,
              })),
            );
          }}
        >
          {save.isPending
            ? 'Saving…'
            : changeCount === 1
            ? 'Save 1 change'
            : `Save ${changeCount} changes`}
        </button>
      </div>
      {rolling ? (
        <RolloverDialog row={rolling} rows={activeRows} asOf={asOf} onClose={() => setRolling(null)} onDone={setStatus} />
      ) : null}
      {accountEditor ? (
        <Drawer
          key={accountEditor.mode === 'edit' ? accountEditor.row.account.id : 'create'}
          editing={accountEditor.mode === 'edit' ? accountEditor.row : null}
          providers={providers.data ?? []}
          providersLoading={providers.isPending}
          providersError={providers.isError}
          onRetryProviders={() => { void providers.refetch(); }}
          asOf={asOf}
          lineage={lineage(accountEditor.mode === 'edit' ? accountEditor.row : null, allRows)}
          baseRateBps={baseRateBps}
          cpiBps={cpiBps}
          sortOrder={nextSort}
          onClose={() => setAccountEditor(null)}
          onCreated={async () => {
            if (accountEditor.mode === 'edit') setStatus('Account updated.');
            await queryClient.invalidateQueries({ queryKey: ['overview'] });
            await queryClient.invalidateQueries({ queryKey: ['providers'] });
          }}
          onDeleted={async (accountId) => {
            setDrafts((current) => omitKey(current, accountId));
            setEditing((current) => (current?.accountId === accountId ? null : current));
            setStatus('Account removed from your sheet.');
            await queryClient.invalidateQueries({ queryKey: ['overview'] });
          }}
        />
      ) : null}
    </motion.div>
  );
}

const OVERVIEW_KEY = ['overview', 'with-matured'] as const;

function asOfDate(data: OverviewResponse | undefined): string {
  return data?.asOf ?? londonDate();
}

/** "Rolled into X" and "Continues from Y" links for the drawer. */
function lineage(row: AccountOverviewRow | null, all: readonly AccountOverviewRow[]) {
  if (!row) return null;
  const name = (other: AccountOverviewRow) => `${other.provider.name} ${other.account.name}`;
  const into = row.account.rolledIntoAccountId ? all.find((other) => other.account.id === row.account.rolledIntoAccountId) : undefined;
  const from = all.find((other) => other.account.rolledIntoAccountId === row.account.id);
  return {
    rolledInto: into ? { id: into.account.id, name: name(into), on: row.account.maturesOn } : null,
    continuesFrom: from ? { id: from.account.id, name: name(from), on: from.account.maturesOn } : null,
  };
}

function storedFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'on';
  } catch {
    return false;
  }
}

function storedGroup(): GroupMode {
  try {
    const saved = localStorage.getItem('finance.group');
    return saved === 'type' || saved === 'category' ? saved : 'provider';
  } catch {
    return 'provider';
  }
}

function useNarrow(): boolean {
  const query = '(max-width: 720px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setNarrow(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

function fieldFor(column: SheetColumn): EditField | null {
  if (column === 'account') return 'notes';
  if (column === 'aer') return 'aer';
  if (column === 'balance') return 'balance';
  return null;
}

function isStarter(column: SheetColumn, key: string): boolean {
  if (key.length !== 1) return false;
  if (column === 'balance') return /[0-9£.\-]/.test(key);
  if (column === 'aer') return /[0-9.%]/.test(key);
  return false;
}

function arrowKey(
  key: string,
): 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Tab' | null {
  if (
    key === 'Tab' ||
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'ArrowLeft' ||
    key === 'ArrowRight'
  ) {
    return key;
  }
  return null;
}

function omitKey(current: Record<string, number>, key: string): Record<string, number> {
  if (!(key in current)) return current;
  const next = { ...current };
  delete next[key];
  return next;
}

function money(pence: number | null): string {
  return pence == null ? '—' : formatPence(pence);
}

function signedMoney(pence: number | null): string {
  if (pence == null) return '—';
  return pence > 0 ? `+${formatPence(pence)}` : formatPence(pence);
}
