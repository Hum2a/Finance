import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { AlertTriangle, ArrowUpRight, ReceiptText } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  formatBps,
  formatPence,
  isaTaxYears,
  psaResponseSchema,
  ukTaxYear,
} from '@finance/shared';
import { request } from '../sheet/api';
import { Button } from '../components/ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';

export function PsaPanel({
  asOf,
  openedOn,
  entryDates,
}: {
  asOf: string | undefined;
  openedOn: string[];
  entryDates: string[];
}) {
  const [selected, setSelected] = useState('');
  const year = selected || (asOf ? ukTaxYear(asOf) : '');
  const query = useQuery({
    queryKey: ['psa', year],
    enabled: !!year,
    retry: false,
    queryFn: async () =>
      psaResponseSchema.parse(
        await request(`/api/psa?tax_year=${encodeURIComponent(year)}`)
      ),
  });
  const data = query.data;
  const over = !!data && data.projectedExcessPence > 0;
  const width = data
    ? data.totalAllowancePence === 0
      ? data.usedPence > 0
        ? 100
        : 0
      : Math.min(
          100,
          Math.max(0, (data.usedPence * 100) / data.totalAllowancePence)
        )
    : 0;
  return (
    <section
      className={`panel psa-panel${over ? ' psa-amber' : ''}`}
      data-testid="psa-panel"
      data-tone={over ? 'warning' : 'normal'}
      aria-labelledby="psa-heading"
    >
      <header className="panel-head isa-panel-head">
        <h2 id="psa-heading">
          <ReceiptText size={18} aria-hidden="true" /> Personal Savings
          Allowance {year}
        </h2>
        <label className="isa-year-select">
          <span className="sr-only">PSA tax year</span>
          <select
            aria-label="PSA tax year"
            value={year}
            onChange={(event) => setSelected(event.target.value)}
          >
            {asOf &&
              isaTaxYears(openedOn, asOf, entryDates).map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
          </select>
        </label>
      </header>
      {query.isError ? (
        <div className="hint" role="alert">
          Could not load your savings allowance.{' '}
          <Button variant="ghost" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <div
          className="activity-skeleton"
          role="status"
          aria-label="Loading Personal Savings Allowance"
        />
      ) : (
        <>
          <p className="hint">
            {data.taxBand === 'basic'
              ? 'Basic'
              : data.taxBand === 'higher'
              ? 'Higher'
              : 'Additional'}{' '}
            rate · PSA {formatPence(data.allowancePence)}
            {data.bandAssumed && (
              <>
                {' '}
                · assuming basic rate;{' '}
                <Link to="/settings">set your tax band</Link>
              </>
            )}
          </p>
          <div className="meter" data-testid="psa-used-meter">
            <span>
              Interest paid{' '}
              <strong>
                {formatPence(data.usedPence)} of{' '}
                {formatPence(data.totalAllowancePence)} tax-free
              </strong>
            </span>
            <div
              className="bar"
              role="meter"
              aria-label="Tax-free savings interest used"
              aria-valuemin={0}
              aria-valuemax={Math.max(1, data.totalAllowancePence)}
              aria-valuenow={Math.min(
                Math.max(1, data.totalAllowancePence),
                data.usedPence
              )}
              aria-valuetext={`${formatPence(
                data.usedPence
              )} paid; ${formatPence(data.totalAllowancePence)} tax-free`}
            >
              <motion.span
                initial={{ width: 0 }}
                animate={{ width: `${width}%` }}
                style={{
                  background: over ? 'var(--warning)' : 'var(--positive)',
                }}
              />
            </div>
          </div>
          <div className="psa-projection">
            <span>Projected by 5 April</span>
            <strong>
              <MoneyTicker pence={data.projectedTotalPence} />
            </strong>
          </div>
          <p className="hint">
            {formatPence(data.plannedPence)} planned +{' '}
            {formatPence(data.estimatedPence)} estimated future payments.
          </p>
          {over && (
            <p className="psa-warning" role="status" data-testid="psa-warning">
              <AlertTriangle size={16} aria-hidden="true" /> Projected over by{' '}
              {formatPence(data.projectedExcessPence)} · estimated tax{' '}
              {formatPence(data.estimatedTaxPence)} at{' '}
              {formatBps(data.savingsTaxRateBps)}.
            </p>
          )}
          {(data.startingRateAvailablePence > 0 ||
            data.personalAllowanceAvailablePence > 0) && (
            <p className="hint">
              Your tax-free total includes{' '}
              {formatPence(data.startingRateAvailablePence)} starting-rate band
              and {formatPence(data.personalAllowanceAvailablePence)} unused
              personal allowance.
            </p>
          )}
          {data.rulesAssumed && (
            <p className="entry-warning">
              Savings tax rules not yet confirmed for {year}.
            </p>
          )}
          {data.missingAccountIds.length > 0 && (
            <p className="entry-warning">
              Projection incomplete: {data.missingAccountIds.length} account(s)
              need a balance, rate or maturity date.
            </p>
          )}
          {data.accounts.length ? (
            <>
              <h3 className="psa-subheading">What’s driving it</h3>
              <ul className="plain psa-account-list">
                {data.accounts.slice(0, 5).map((row) => (
                  <li key={row.accountId}>
                    <Link
                      to={`/activity?account=${encodeURIComponent(
                        row.accountId
                      )}`}
                    >
                      {row.name} <ArrowUpRight size={12} aria-hidden="true" />
                    </Link>
                    <strong>{formatPence(row.projectedPence)}</strong>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="hint">
              No taxable interest recorded yet.{' '}
              <Link to="/activity">Log your first interest payment</Link>.
            </p>
          )}
          {data.maturities.length > 0 && (
            <>
              <h3 className="psa-subheading">
                Maturity payments before 5 April
              </h3>
              <ul className="plain psa-maturity-list">
                {data.maturities.map((row) => (
                  <li key={`${row.accountId}:${row.date}`}>
                    <strong>
                      {row.name} · {formatPence(row.amountPence)}
                    </strong>
                    <span className="hint">
                      {row.date}
                      {row.tipsOver ? ' · tips you over the allowance' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <details className="psa-assumptions">
            <summary>Projection assumptions</summary>
            <ul>
              {data.assumptions.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}
