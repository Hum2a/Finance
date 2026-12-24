import { useQuery } from '@tanstack/react-query';
import {
  CATEGORY_LABELS,
  creditTotals,
  formatPence,
  netWorth,
  netWorthHistorySchema,
  type AccountOverviewRow,
} from '@finance/shared';
import { Scale } from 'lucide-react';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { loadCredit } from '../credit/api';
import { request } from '../sheet/api';
import { SavingsChart } from './Chart';

/** Cash + investments + pensions − liabilities − card debt. Net savings is unchanged. */
export function NetWorthPanel({ rows, range }: { rows: readonly AccountOverviewRow[]; range: { from: string; to: string } | null }) {
  const credit = useQuery({ queryKey: ['credit'], queryFn: loadCredit });
  const history = useQuery({
    queryKey: ['net-worth', range?.from, range?.to],
    enabled: range != null,
    queryFn: () =>
      request(`/api/net-worth/history?${new URLSearchParams({ from: range!.from, to: range!.to })}`).then((body) =>
        netWorthHistorySchema.parse(body),
      ),
  });
  const cardDebt = credit.data
    ? creditTotals(
        credit.data.cards,
        credit.data.entries,
        credit.data.statements,
        credit.data.asOf,
        credit.data.balanceSnapshots ?? [],
      ).netDebtPence
    : 0;
  const totals = netWorth(
    rows.map((row) => ({ type: row.account.type, isaType: row.account.isaType, balancePence: row.latestBalancePence })),
    cardDebt,
  );
  const parts = [
    { label: CATEGORY_LABELS.cash, pence: totals.cashPence },
    { label: CATEGORY_LABELS.investment, pence: totals.investmentPence },
    { label: CATEGORY_LABELS.pension, pence: totals.pensionPence },
    { label: 'Loans and mortgages', pence: -totals.liabilityPence },
    { label: 'Credit cards', pence: -totals.cardDebtPence },
  ];
  return (
    <section className="panel net-worth-panel" aria-labelledby="net-worth-heading" data-testid="net-worth">
      <header className="panel-head">
        <h2 id="net-worth-heading">
          <Scale size={16} aria-hidden="true" /> Net worth
        </h2>
      </header>
      <div className="net-worth-headline">
        <strong data-testid="net-worth-total" className={totals.netWorthPence < 0 ? 'warn' : undefined}>
          <MoneyTicker pence={totals.netWorthPence} />
        </strong>
        <span className="hint">
          {credit.isPending ? 'Loading card balances…' : credit.isError ? 'Card balances could not be loaded and are left out.' : 'Everything you own, less everything you owe.'}
        </span>
      </div>
      <dl className="net-worth-parts">
        {parts.map((part) => (
          <div key={part.label}>
            <dt>{part.label}</dt>
            <dd className={part.pence < 0 ? 'down' : undefined}>{formatPence(part.pence)}</dd>
          </div>
        ))}
      </dl>
      {history.isError ? <p className="hint">Could not load net worth history.</p> : null}
      {history.data ? (
        <SavingsChart
          testId="net-worth-chart"
          label="Net worth over time"
          series={[
            {
              id: 'net-worth',
              label: 'Net worth',
              colour: 'var(--primary)',
              points: history.data.points.map((point) => ({ date: point.date, balancePence: point.netWorthPence })),
            },
          ]}
        />
      ) : null}
      <p className="hint">
        Liabilities are recorded as the amount owed. Net savings above stays cash and investments only.
      </p>
    </section>
  );
}
