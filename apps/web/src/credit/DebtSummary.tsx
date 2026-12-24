import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CreditCard } from 'lucide-react';
import { countsAsSavings, creditTotals, formatPence, type OverviewResponse } from '@finance/shared';
import { Button } from '../components/ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { loadCredit } from './api';
export function DebtSummary({ overview }: { overview: OverviewResponse | undefined }) {
  const query = useQuery({ queryKey: ['credit'], queryFn: loadCredit });
  const totals = query.data
    ? creditTotals(
      query.data.cards,
      query.data.entries,
      query.data.statements,
      query.data.asOf,
      query.data.balanceSnapshots ?? []
    )
    : null;
  const cashPence =
    overview?.accounts
      .filter((row) => countsAsSavings(row.account))
      .reduce((sum, row) => sum + (row.latestBalancePence ?? 0), 0) ?? null;
  return (
    <section className="panel credit-dashboard" data-testid="credit-dashboard">
      <header className="panel-head">
        <div>
          <p className="eyebrow">SAVINGS & BORROWING TOGETHER</p>
          <h2>
            <CreditCard size={19} /> Your card commitments
          </h2>
        </div>
        <Button variant="outline" asChild>
          <Link to="/cards">
            Manage credit cards <ArrowUpRight size={15} />
          </Link>
        </Button>
      </header>
      {query.isError ? (
        <p className="hint" role="alert">
          Card balances could not be loaded.{' '}
          <Button variant="ghost" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </p>
      ) : !totals ? (
        <p className="hint">Loading card commitments…</p>
      ) : (
        <>
          <div className="credit-dashboard-values">
            <div>
              <span>Credit card debt</span>
              <strong>
                <MoneyTicker pence={totals.debtPence} />
              </strong>
            </div>
            <div>
              <span>Minimum repayments remaining</span>
              <strong>{formatPence(totals.minimumDuePence)}</strong>
            </div>
            <div>
              <span>Tracked balances less card debt</span>
              <strong>
                {cashPence == null ? '—' : formatPence(cashPence - totals.netDebtPence)}
              </strong>
            </div>
          </div>
          <p className="hint">
            Based on active accounts with known balances and all tracked card debt. Available credit
            is excluded. Other assets and debts are not included.
          </p>
          {totals.rows
            .filter(
              (row) =>
                row.payment && ['overdue', 'due_today', 'due_soon'].includes(row.payment.status)
            )
            .map((row) => (
              <Link
                className="credit-due-link"
                to={`/cards?card=${encodeURIComponent(row.card.id)}`}
                key={row.card.id}
              >
                <span>
                  {row.card.name} ·{' '}
                  {row.payment?.status === 'overdue'
                    ? 'minimum overdue'
                    : `due ${row.latestStatement?.dueOn}`}
                </span>
                <strong>
                  {formatPence(row.payment?.minimumRemainingPence ?? 0)} <ArrowUpRight size={14} />
                </strong>
              </Link>
            ))}
        </>
      )}
    </section>
  );
}
