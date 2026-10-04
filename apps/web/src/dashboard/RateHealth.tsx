import {
  BENCHMARK_LABELS,
  blendedAer,
  cpiLabel,
  formatSignedPercent,
  formatSignedRate,
  currentBenchmarks,
  formatBps,
  formatPence,
  formatSpreadBps,
  idleCashCost,
  latestCpi,
  latestReferenceRate,
  realRateBps,
  spreadOverBaseBps,
  type AccountOverviewRow,
  type AccountType,
  type ReferenceRate,
} from '@finance/shared';
import { motion } from 'motion/react';
import { ArrowRight, Gauge, Settings } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../components/ui/button';
import { MoneyTicker, RateTicker } from '../components/magic-ui/number-ticker';
import { TYPE_LABELS } from '../sheet/model';

export function rateGapAccounts(rows: readonly AccountOverviewRow[]) {
  return rows.map((row) => ({
    id: row.account.id,
    name: row.account.name,
    providerName: row.provider.name,
    type: row.account.type,
    status: row.account.status,
    isIsa: row.account.isIsa,
    isaType: row.account.isaType,
    isFlexibleIsa: row.account.isFlexibleIsa,
    maturesOn: row.account.maturesOn,
    noticeDays: row.account.noticeDays,
    aerBps: row.aerBps,
    balancePence: row.latestBalancePence,
  }));
}

export function RateHealth({
  rows,
  asOf,
  rates,
  loading,
  failed,
}: {
  rows: readonly AccountOverviewRow[];
  asOf: string | undefined;
  rates: readonly ReferenceRate[] | undefined;
  loading: boolean;
  failed: boolean;
}) {
  const accounts = rateGapAccounts(rows);
  const blended = blendedAer(accounts);
  const base = asOf && rates ? latestReferenceRate(rates, 'boe_base', asOf) : null;
  const spread = spreadOverBaseBps(blended.cash, base?.rateBps ?? null);
  const cpi = asOf && rates ? latestCpi(rates, asOf) : null;
  const real = realRateBps(blended.cash, cpi?.rateBps ?? null);
  const benchmarks = asOf && rates ? currentBenchmarks(rates, asOf) : {};
  const idle = asOf ? idleCashCost(accounts, benchmarks, asOf) : { annualCostPence: 0, moves: [] };
  const hasBenchmarks = Object.keys(benchmarks).length > 0;
  const types = (Object.entries(blended.byType) as [AccountType, number][]).sort(
    (left, right) => right[1] - left[1],
  );

  return (
    <section className="panel rate-health" aria-labelledby="rate-health-heading" data-testid="rate-health">
      <header className="panel-head">
        <h2 id="rate-health-heading">
          <Gauge size={16} aria-hidden="true" /> Rate health
        </h2>
        <Button variant="outline" size="sm" asChild>
          <Link to="/settings">
            <Settings size={15} /> Rates and benchmarks
          </Link>
        </Button>
      </header>
      {failed ? (
        <p role="alert" className="hint">
          Could not load the base rate and benchmarks. Account rates are still shown.
        </p>
      ) : null}
      <div className="rate-health-values">
        <div data-testid="rate-health-blended">
          <span>Blended AER</span>
          <strong>
            <RateTicker bps={blended.overall} />
          </strong>
          <small>
            Cash only {blended.cash == null ? '—' : formatBps(blended.cash)}
          </small>
        </div>
        <div data-testid="rate-health-base">
          <span>Bank of England base rate</span>
          <strong>
            <RateTicker bps={base?.rateBps ?? null} />
          </strong>
          <small>
            {loading ? 'Loading…' : base ? `Since ${base.effectiveFrom}` : 'Not set yet'}
          </small>
        </div>
        <div data-testid="rate-health-spread">
          <span>Cash spread over base</span>
          <strong className={spread != null && spread < 0 ? 'warn' : undefined}>
            {spread == null ? '—' : formatSpreadBps(spread)}
          </strong>
          <small>Blended cash AER minus base rate</small>
        </div>
        <div data-testid="rate-health-cpi">
          <span>Inflation</span>
          <strong>{cpi ? formatSignedPercent(cpi.rateBps) : '—'}</strong>
          <small>{cpi ? cpiLabel(cpi) : loading ? 'Loading…' : 'Not set yet'}</small>
        </div>
        <div data-testid="rate-health-real">
          <span>Real cash rate</span>
          <strong className={real != null && real < 0 ? 'warn' : undefined}>
            {real == null ? '—' : formatSignedRate(real)}
          </strong>
          <small>Blended cash AER after CPI</small>
        </div>
        <div data-testid="rate-health-cost">
          <span>Cost of idle cash</span>
          <strong className={idle.annualCostPence > 0 ? 'warn' : undefined}>
            <MoneyTicker pence={hasBenchmarks ? idle.annualCostPence : null} />
          </strong>
          <small>{hasBenchmarks ? 'Per year, against your benchmarks' : 'Add benchmarks to see this'}</small>
        </div>
      </div>
      {types.length > 1 ? (
        <ul className="rate-health-types" aria-label="Blended AER by account type">
          {types.map(([type, bps]) => (
            <li key={type}>
              {TYPE_LABELS[type]} <strong>{formatBps(bps)}</strong>
            </li>
          ))}
        </ul>
      ) : null}
      <h3>Biggest wins</h3>
      {!hasBenchmarks ? (
        <p className="hint" data-testid="rate-health-empty">
          There is no free best-buy feed, so add the best rates you can find in{' '}
          <Link to="/settings">Settings</Link>. Moves are then ranked by pounds lost a year.
        </p>
      ) : idle.moves.length === 0 ? (
        <p className="hint" data-testid="rate-health-empty">
          Every movable account is at or above its benchmark.
        </p>
      ) : (
        <ol className="rate-wins" data-testid="rate-health-wins">
          {idle.moves.slice(0, 3).map((move, index) => (
            <motion.li
              key={move.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
            >
              <div>
                <strong>
                  {move.providerName} {move.name}
                </strong>
                <span className="hint">
                  {formatPence(move.balancePence)} · {formatBps(move.aerBps)}{' '}
                  <ArrowRight size={12} aria-label="to" /> {formatBps(move.benchmarkBps)}{' '}
                  {BENCHMARK_LABELS[move.benchmarkKind].toLowerCase()}
                  {move.noticeDays != null ? ` · ${move.noticeDays}-day notice` : ''}
                </span>
              </div>
              <strong className="rate-win-amount">{formatPence(move.annualCostPence)}/yr</strong>
            </motion.li>
          ))}
        </ol>
      )}
      <p className="hint">
        Movable means easy access, current accounts, notice accounts, variable cash ISAs, and matured fixed terms.
        Fixed terms before maturity and regular savers are left out.
      </p>
    </section>
  );
}
