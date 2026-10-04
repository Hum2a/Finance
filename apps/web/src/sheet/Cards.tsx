import { formatPence, isBalanceStale, type AccountOverviewRow } from '@finance/shared';
import { History, Pencil } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { BankLogo } from '../components/bank-logo';
import { Button } from '../components/ui/button';
import { useSheet } from './context';
import { TYPE_LABELS, depositLabel, formatMaturity, rowChange } from './model';

export function Cards() {
  const sheet = useSheet();
  return (
    <div className="cards" data-testid="account-cards">
      {sheet.groups.map((group) => {
        const open = !sheet.collapsed[group.key];
        return (
          <section key={group.key}>
            <button
              type="button"
              className="group-button"
              aria-expanded={open}
              onClick={() => sheet.toggleGroup(group.key)}
            >
              <span aria-hidden="true">{open ? '▾' : '▸'}</span>
              {group.colour ? <i className="swatch" style={{ background: group.colour }} /> : null}
              <span>{group.label}</span>
              <span className="count">{group.rows.length}</span>
            </button>
            {open ? group.rows.map((row) => <Card key={row.account.id} row={row} />) : null}
          </section>
        );
      })}
    </div>
  );
}

function Card({ row }: { row: AccountOverviewRow }) {
  const sheet = useSheet();
  const draft = sheet.drafts[row.account.id];
  const [text, setText] = useState(draft !== undefined ? formatPence(draft) : '');
  useEffect(() => {
    setText(draft === undefined ? '' : formatPence(draft));
  }, [draft]);
  const stale = isBalanceStale(row.latestRecordedOn, sheet.asOf, row.account.staleAfterDays);
  const change = rowChange(row.latestBalancePence, row.deltaPence, draft);
  return (
    <article className={`card${draft !== undefined ? ' edited' : ''}`} data-testid={`card-${row.account.id}`}>
      <header>
        <span className="provider-cell">
          <BankLogo name={row.provider.name} />
          {row.provider.name}
        </span>
        <strong>{row.account.name}</strong>
        <Button variant="ghost" size="icon" asChild><Link to={`/activity?account=${encodeURIComponent(row.account.id)}`} aria-label={`Payment history for ${row.account.name}`}><History size={15} /></Link></Button>
        {stale ? (
          <span className="stale" data-testid={`stale-${row.account.id}`}>
            30d+
          </span>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="row-action"
          aria-label={`Edit ${row.account.name}`}
          data-testid={`edit-account-${row.account.id}`}
          onClick={() => sheet.editAccount(row.account.id)}
        >
          <Pencil />
        </Button>
      </header>
      <p className="meta">
        {TYPE_LABELS[row.account.type]}
        {row.aerBps == null ? '' : ` · ${(row.aerBps / 100).toFixed(2)}%`}
        {row.latestBalancePence == null ? '' : ` · ${formatPence(row.latestBalancePence)}`}
        {change == null ? '' : ` · ${change > 0 ? '+' : ''}${formatPence(change)}`}
      </p>
      {row.account.type === 'regular_saver' ? (
        <p className="meta">
          {row.account.monthlyLimitPence == null ? 'No limit' : formatPence(row.account.monthlyLimitPence)} ·{' '}
          {depositLabel(row.regularSaverDeposit)}
        </p>
      ) : null}
      <p className="meta">
        {row.latestRecordedOn ?? 'Never'}
        {row.account.maturesOn ? ` · Matures ${formatMaturity(row.account.maturesOn, row.daysToMaturity)}` : ''}
      </p>
      <label>
        New balance
        <input
          data-testid={`balance-input-${row.account.id}`}
          inputMode="decimal"
          value={text}
          placeholder="1,234.56"
          onChange={(event) => setText(event.target.value)}
          onBlur={() => {
            sheet.commitBalance(row.account.id, text);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              if (sheet.commitBalance(row.account.id, text)) event.currentTarget.blur();
            }
          }}
        />
      </label>
    </article>
  );
}
