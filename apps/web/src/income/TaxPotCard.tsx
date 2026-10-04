import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Landmark } from 'lucide-react';
import {
  formatBps,
  formatPence,
  type SelfAssessmentSummary,
} from '@finance/shared';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { Button } from '../components/ui/button';
import { INCOME_KEY, loadIncome } from './api';
export function TaxPot({
  summary,
  compact = false,
}: {
  summary: SelfAssessmentSummary;
  compact?: boolean;
}) {
  const pot = summary.taxPot,
    short = pot.surplusPence != null && pot.surplusPence < 0;
  return (
    <StarBorder className={`income-pot ${short ? 'income-pot-short' : ''}`}>
      <section aria-label="Tax pot" className="panel income-pot-inner">
        <div className="income-section-head">
          <h2>
            <Landmark size={19} /> Tax pot
          </h2>
          {compact && (
            <Link to="/income" aria-label="Open Income & tax">
              <ArrowUpRight size={20} />
            </Link>
          )}
        </div>
        <div className="income-pot-amount">
          <MoneyTicker pence={pot.balancePence} />
          <span className="hint">
            saved{' '}
            {pot.balanceOn
              ? `· statement ${pot.balanceOn}, plus posted activity`
              : '· select an account and record a balance'}
          </span>
        </div>
        <p>
          {formatPence(pot.neededNext12MonthsPence)} needed for unpaid bills due
          in the next 12 months, including overdue amounts.
        </p>
        {pot.surplusPence != null && (
          <strong className={short ? 'income-warning' : 'income-positive'}>
            {formatPence(Math.abs(pot.surplusPence))}{' '}
            {short ? 'shortfall' : 'surplus'}
          </strong>
        )}
        <p>
          Reserve target to date:{' '}
          <strong data-testid="tax-reserve-target">
            {formatPence(pot.setAsideTargetToDatePence)}
          </strong>
        </p>
        {pot.balancePence != null && pot.setAsideTargetToDatePence > 0 && (
          <>
            <progress
              className="income-reserve-progress"
              aria-label="Tax reserve funding"
              value={Math.min(
                pot.setAsideTargetToDatePence,
                Math.max(0, pot.balancePence)
              )}
              max={pot.setAsideTargetToDatePence}
            />
            {pot.balancePence < pot.setAsideTargetToDatePence && (
              <p className="income-warning">
                Set aside another{' '}
                {formatPence(pot.setAsideTargetToDatePence - pot.balancePence)}{' '}
                to meet the reserve target for tax earned so far.
              </p>
            )}
          </>
        )}
        {!summary.previousLiabilityKnown && (
          <p className="hint">
            Earlier bill unknown: add your previous HMRC liability in Income &
            tax to complete this estimate.
          </p>
        )}
        <p className="hint">
          Set aside approximately{' '}
          <strong>{formatBps(summary.suggestedSetAsideBps)}</strong> of your
          next invoice at your current profit level. Larger invoices can cross
          tax bands.
        </p>
        {compact && <Link to="/income">Manage income and tax</Link>}
      </section>
    </StarBorder>
  );
}
export function TaxPotCard() {
  const query = useQuery({
    queryKey: [...INCOME_KEY, 'current'],
    queryFn: () => loadIncome(),
    retry: false,
  });
  if (query.isPending)
    return (
      <section
        className="panel income-skeleton"
        role="status"
        aria-label="Loading tax pot"
      />
    );
  if (query.isError)
    return (
      <section className="panel">
        <h2>Tax pot</h2>
        <p role="alert">Could not load your tax estimate.</p>
        <Button variant="ghost" onClick={() => void query.refetch()}>
          Retry
        </Button>
      </section>
    );
  return <TaxPot summary={query.data.summary} compact />;
}
