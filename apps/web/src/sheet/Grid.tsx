import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type Row,
} from '@tanstack/react-table';
import {
  accountCategory,
  formatBps,
  formatPence,
  formatSpreadBps,
  formatSignedRate,
  isBalanceStale,
  realRateBps,
  spreadOverBaseBps,
  type AccountOverviewRow,
} from '@finance/shared';
import { History, Pencil, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLayoutEffect, useMemo, useRef } from 'react';
import { BankLogo } from '../components/bank-logo';
import { Button } from '../components/ui/button';
import { useSheet } from './context';
import {
  TYPE_LABELS,
  depositLabel,
  formatMaturity,
  rowBalance,
  rowChange,
  summariseBalances,
  type SheetColumn,
} from './model';

const columns: ColumnDef<AccountOverviewRow>[] = [
  { id: 'provider', header: 'Provider' },
  { id: 'account', header: 'Account' },
  { id: 'type', header: 'Type' },
  { id: 'aer', header: 'AER' },
  { id: 'last', header: 'Last balance' },
  { id: 'balance', header: 'New balance' },
  { id: 'change', header: 'Change' },
  { id: 'updated', header: 'Last updated' },
  { id: 'matures', header: 'Matures' },
  { id: 'month', header: 'This month' },
  { id: 'spread', header: 'Spread vs base' },
  { id: 'real', header: 'Real rate' },
];

export function Grid() {
  const sheet = useSheet();
  const data = useMemo(() => sheet.groups.flatMap((group) => group.rows), [sheet.groups]);
  const visible = useMemo(
    () => columns.filter((column) => sheet.columns.includes(column.id as SheetColumn)),
    [sheet.columns],
  );
  const table = useReactTable({
    data,
    columns: visible,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.account.id,
  });
  const rowById = new Map(table.getRowModel().rows.map((row) => [row.id, row]));
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  function onDragEnd(event: DragEndEvent) {
    const overId = event.over?.id;
    if (!overId || event.active.id === overId) return;
    sheet.reorder(String(event.active.id), String(overId));
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <div className="grid-scroll">
        <table className="grid" data-testid="account-grid">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                <th className="handle-col" />
                {headerGroup.headers.map((header) => (
                  <th key={header.id} className={numeric(header.column.id) ? 'num' : undefined}>
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          {sheet.groups.map((group) => {
            const subtotal = summariseBalances(
              group.rows.map((row) => {
                const balance = rowBalance(row.latestBalancePence, sheet.drafts[row.account.id]);
                // A group's subtotal is its net position: amounts owed subtract.
                return {
                balancePence: balance != null && accountCategory(row.account) === 'liability' ? -balance : balance,
                isIsa: row.account.isIsa,
                isRegularSaver: row.account.type === 'regular_saver',
                changePence: null,
                };
              }),
            );
            const open = !sheet.collapsed[group.key];
            return (
              <tbody key={group.key}>
                <tr className="group-row">
                  <td colSpan={sheet.columns.length + 1}>
                    <button
                      type="button"
                      className="group-button"
                      aria-expanded={open}
                      data-testid={`group-${group.key}`}
                      onClick={() => sheet.toggleGroup(group.key)}
                    >
                      <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                      {group.colour ? (
                        <i className="swatch" style={{ background: group.colour }} />
                      ) : (
                        <i className="swatch muted-swatch" />
                      )}
                      <span>{group.label}</span>
                      <span className="count">{group.rows.length}</span>
                      <span className="num subtotal">
                        {subtotal.totalPence == null ? '—' : formatPence(subtotal.totalPence)}
                      </span>
                    </button>
                  </td>
                </tr>
                {open ? (
                  <SortableContext
                    items={group.rows.map((row) => row.account.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {group.rows.map((row) => {
                      const tableRow = rowById.get(row.account.id);
                      return tableRow ? <DataRow key={row.account.id} row={tableRow} /> : null;
                    })}
                  </SortableContext>
                ) : null}
              </tbody>
            );
          })}
        </table>
      </div>
    </DndContext>
  );
}

function DataRow({ row }: { row: Row<AccountOverviewRow> }) {
  const sheet = useSheet();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.original.account.id,
  });
  const stale = isBalanceStale(row.original.latestRecordedOn, sheet.asOf, row.original.account.staleAfterDays);
  return (
    <tr
      ref={setNodeRef}
      className={isDragging ? 'dragging' : undefined}
      data-stale={stale ? 'true' : 'false'}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <td className="handle-col">
        <button
          type="button"
          className="drag"
          aria-label={`Reorder ${row.original.account.name}`}
          {...attributes}
          {...listeners}
          tabIndex={-1}
        >
          ⋮⋮
        </button>
      </td>
      {sheet.columns.map((column, col) => (
        <Cell key={column} row={row.original} column={column} col={col} />
      ))}
    </tr>
  );
}

function Cell({ row, column, col }: { row: AccountOverviewRow; column: SheetColumn; col: number }) {
  if (column === 'balance' || column === 'aer' || column === 'account') {
    return <EditableCell row={row} column={column} col={col} />;
  }
  return <ReadCell row={row} column={column} col={col} />;
}

function ReadCell({ row, column, col }: { row: AccountOverviewRow; column: SheetColumn; col: number }) {
  const sheet = useSheet();
  const id = row.account.id;
  const focused = sheet.focus != null && sheet.focus.accountId === id && sheet.focus.col === col;
  return (
    <td
      className={numeric(column) ? 'num' : undefined}
      tabIndex={focused ? 0 : -1}
      data-cell={`${id}:${col}`}
      onFocus={() => sheet.focusCell(id, col)}
      onKeyDown={(event) => sheet.onCellKeyDown(event, id, col)}
    >
      <ReadValue row={row} column={column} />
    </td>
  );
}

function EditableCell({ row, column, col }: { row: AccountOverviewRow; column: SheetColumn; col: number }) {
  const sheet = useSheet();
  const id = row.account.id;
  const field = column === 'account' ? 'notes' : column === 'aer' ? 'aer' : 'balance';
  const inputRef = useRef<HTMLInputElement>(null);
  const wasEditing = useRef(false);
  const editing =
    sheet.editing != null && sheet.editing.accountId === id && sheet.editing.field === field
      ? sheet.editing
      : null;
  useLayoutEffect(() => {
    const node = inputRef.current;
    const active = editing != null;
    if (node && active && !wasEditing.current) {
      node.setSelectionRange(node.value.length, node.value.length);
    }
    wasEditing.current = active;
  }, [editing]);
  const draft = sheet.drafts[id];
  const focused = sheet.focus != null && sheet.focus.accountId === id && sheet.focus.col === col;
  const shown = editing
    ? editing.value
    : field === 'balance'
      ? draft !== undefined
        ? formatPence(draft)
        : ''
      : field === 'aer'
        ? row.aerBps == null
          ? ''
          : formatBps(row.aerBps)
        : (row.account.notes ?? '');
  const stale = isBalanceStale(row.latestRecordedOn, sheet.asOf, row.account.staleAfterDays);
  return (
    <td className={`${numeric(column) ? 'num' : 'text'}${draft !== undefined && field === 'balance' ? ' edited' : ''}`}>
      {field === 'notes' ? (
        <div className="account-cell">
          <span className="name">
            {row.account.name}
            {row.account.status === 'matured' ? <span className="matured-tag">Matured</span> : null}
            {stale ? (
              <span className="stale" data-testid={`stale-${id}`}>
                30d+
              </span>
            ) : null}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="row-action"
            aria-label={`Edit ${row.account.name}`}
            data-testid={`edit-account-${id}`}
            onClick={() => sheet.editAccount(id)}
          >
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon" asChild><Link to={`/activity?account=${encodeURIComponent(id)}`} aria-label={`Payment history for ${row.account.name}`}><History size={15} /></Link></Button>
        </div>
      ) : null}
      <input
        ref={inputRef}
        className={field === 'notes' ? 'notes-input' : 'cell-input'}
        data-cell={`${id}:${col}`}
        data-testid={field === 'balance' ? `balance-cell-${id}` : field === 'aer' ? `aer-cell-${id}` : `notes-cell-${id}`}
        aria-label={
          field === 'balance' ? `New balance for ${row.account.name}` : field === 'aer' ? `AER for ${row.account.name}` : `Notes for ${row.account.name}`
        }
        inputMode={field === 'notes' ? 'text' : 'decimal'}
        readOnly={editing == null}
        tabIndex={focused || (sheet.focus == null && sheet.visibleIds[0] === id && field === 'balance') ? 0 : -1}
        value={shown}
        placeholder={field === 'balance' ? 'New' : field === 'aer' ? 'AER' : 'Notes'}
        onFocus={() => sheet.focusCell(id, col)}
        onPaste={(event) => {
          if (editing || field === 'notes') return;
          event.preventDefault();
          sheet.startEdit(id, field, event.clipboardData.getData('text'));
        }}
        onChange={(event) => {
          if (editing) sheet.onEditValue(event.target.value);
        }}
        onKeyDown={(event) => sheet.onCellKeyDown(event, id, col)}
      />
    </td>
  );
}

function ReadValue({ row, column }: { row: AccountOverviewRow; column: SheetColumn }) {
  const sheet = useSheet();
  const draft = sheet.drafts[row.account.id];
  if (column === 'provider') {
    return (
      <span className="provider-cell">
        <BankLogo name={row.provider.name} />
        {row.provider.name}
        {sheet.overLimitProviderIds.has(row.provider.id) ? (
          <Link
            to="/dashboard"
            className="fscs-chip"
            data-testid={`fscs-chip-${row.account.id}`}
            title="Cash with this banking licence is over the FSCS limit"
          >
            <ShieldAlert size={12} aria-hidden="true" /> Over FSCS limit
          </Link>
        ) : null}
      </span>
    );
  }
  if (column === 'type') return TYPE_LABELS[row.account.type];
  if (column === 'last') return row.latestBalancePence == null ? '—' : formatPence(row.latestBalancePence);
  if (column === 'change') {
    const change = rowChange(row.latestBalancePence, row.deltaPence, draft);
    if (change == null) return '—';
    const tone = change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
    return <span className={tone}>{change > 0 ? `+${formatPence(change)}` : formatPence(change)}</span>;
  }
  if (column === 'updated') return row.latestRecordedOn ?? 'Never';
  if (column === 'real') {
    const real = realRateBps(row.aerBps, sheet.cpiBps);
    if (real == null) return '—';
    return (
      <span className={real < 0 ? 'spread-down' : 'spread-up'} data-testid={`real-${row.account.id}`}>
        {formatSignedRate(real)}
      </span>
    );
  }
  if (column === 'spread') {
    const spread = spreadOverBaseBps(row.aerBps, sheet.baseRateBps);
    if (spread == null) return '—';
    return (
      <span className={spread < 0 ? 'spread-down' : 'spread-up'} data-testid={`spread-${row.account.id}`}>
        {formatSpreadBps(spread)}
      </span>
    );
  }
  if (column === 'matures') return formatMaturity(row.account.maturesOn, row.daysToMaturity);
  if (column === 'month') {
    if (row.account.type !== 'regular_saver') return '—';
    const limit = row.account.monthlyLimitPence == null ? 'No limit' : formatPence(row.account.monthlyLimitPence);
    return (
      <span>
        {limit}
        <span className={`status status-${row.regularSaverDeposit ?? 'none'}`}> {depositLabel(row.regularSaverDeposit)}</span>
      </span>
    );
  }
  return '—';
}

function numeric(column: string): boolean {
  return (
    column === 'aer' ||
    column === 'last' ||
    column === 'balance' ||
    column === 'change' ||
    column === 'month' ||
    column === 'spread' ||
    column === 'real'
  );
}
