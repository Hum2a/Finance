import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  addCalendarDays,
  addCalendarMonths,
  billOccurrences,
  billSummary,
  formatPence,
  londonDate,
} from '@finance/shared';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { loadBills } from './api';
export function BillsSummary({ month, accountId }: { month?: string; accountId?: string }) {
  const query = useQuery({ queryKey: ['bills'], queryFn: () => loadBills() });
  if (query.isPending)
    return (
      <section className="panel">
        <p role="status">Loading upcoming bills…</p>
      </section>
    );
  if (!query.data)
    return (
      <section className="panel">
        <p>Upcoming bills unavailable.</p>
        <Link to="/bills">Open bills to retry</Link>
      </section>
    );
  const data = query.data,
    from = month ? `${month}-01` : londonDate(),
    to = month ? addCalendarDays(addCalendarMonths(from, 1), -1) : addCalendarDays(from, 30);
  const rows = billOccurrences(data, from, to, data.asOf).filter(
      (r) =>
        !accountId || (r.config.source?.kind === 'account' && r.config.source.id === accountId),
    ),
    summary = billSummary(rows);
  return (
    <section className="panel" data-testid="bills-summary">
      <div className="income-section-head">
        <h2>{month ? 'Bills this month' : 'Bills in the next 30 days'}</h2>
        <Link to="/bills">Manage bills →</Link>
      </div>
      <strong>
        <MoneyTicker pence={summary.remainingPence} />
      </strong>
      <p className="hint">
        Remaining expected
        {summary.unknownCount ? ` plus ${summary.unknownCount} unknown amount(s)` : ''}. Confirmed
        receipts: {formatPence(summary.paidPence)}. Variable amounts are estimates.
      </p>
      {rows.slice(0, 3).map((r) => (
        <p key={r.id}>
          <Link to={`/bills?bill=${encodeURIComponent(r.billId)}`}>
            {data.bills.find((b) => b.id === r.billId)?.name}
          </Link>{' '}
          · {r.dueOn} · {r.remainingPence == null ? 'Unknown' : formatPence(r.remainingPence)}
        </p>
      ))}
    </section>
  );
}
