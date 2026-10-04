import { Landmark, PiggyBank, TrendingUp, Wallet } from 'lucide-react';
import { countsAsSavings, type AccountOverviewRow } from '@finance/shared';
import { rowChange, summariseBalances } from '../sheet/model';
import { MoneyTicker } from './magic-ui/number-ticker';
import { StarBorder } from './react-bits/star-border';

export function SavingsSummary({
  rows,
  drafts = {},
}: {
  rows: readonly AccountOverviewRow[];
  drafts?: Record<string, number>;
}) {
  // Pensions and liabilities appear in net worth, never in net savings.
  const savings = rows.filter((row) => countsAsSavings(row.account));
  const totals = summariseBalances(
    savings.map((row) => ({
      balancePence: drafts[row.account.id] ?? row.latestBalancePence,
      isIsa: row.account.isIsa,
      isRegularSaver: row.account.type === 'regular_saver',
      changePence: rowChange(row.latestBalancePence, row.deltaPence, drafts[row.account.id]),
    })),
  );
  return (
    <div className="summary-grid" aria-label="Savings summary">
      <StarBorder className="summary-primary">
        <div className="summary-label">
          <Wallet size={17} /> Total savings
        </div>
        <strong>
          <MoneyTicker pence={totals.totalPence} />
        </strong>
        <span>
          {savings.length} accounts · {new Set(savings.map((row) => row.provider.id)).size} providers
        </span>
      </StarBorder>
      <div className="summary-card">
        <div className="summary-label">
          <Landmark size={17} /> ISA balances
        </div>
        <strong>
          <MoneyTicker pence={totals.isaPence} />
        </strong>
        <span>Your savings in ISA accounts</span>
      </div>
      <div className="summary-card">
        <div className="summary-label">
          <PiggyBank size={17} /> Regular savers
        </div>
        <strong>
          <MoneyTicker pence={totals.regularPence} />
        </strong>
        <span>Building a monthly habit</span>
      </div>
      <div className="summary-card">
        <div className="summary-label">
          <TrendingUp size={17} /> Latest balance change
        </div>
        <strong>
          <MoneyTicker pence={totals.changePence} />
        </strong>
        <span>Across accounts with a previous balance</span>
      </div>
    </div>
  );
}
