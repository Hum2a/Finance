import { TaxPotCard } from '../income/TaxPotCard';
import { BillsSummary } from '../bills/BillsSummary';
import '../income/income.css';
import { useQuery } from '@tanstack/react-query';
import {
  ISA_TYPES,
  CATEGORY_LABELS,
  accountCategory,
  allocateBalances,
  countsAsSavings,
  awaitingRollover,
  activityTotals,
  bonusEndingSoon,
  contributionSchema,
  daysUntilTaxYearEnd,
  formatBps,
  formatPence,
  historyRange,
  inflationFactor,
  realGrowthPence,
  isaAllowanceResponseSchema,
  isaTaxYears,
  ukTaxYear,
  maturingAccounts,
  rateHistorySchema,
  summariseRegularSaver,
  balanceHistoryResponseSchema,
  type AccountType,
  type IsaType,
  type OverviewResponse,
  type Contribution,
  type AllowanceBucket,
} from '@finance/shared';
import { useState } from 'react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { Button } from '../components/ui/button';
import { SavingsSummary } from '../components/summary';
import { loadOverview, request } from '../sheet/api';
import { TYPE_LABELS } from '../sheet/model';
import { SavingsChart, type ChartSeries } from './Chart';
import { DebtSummary } from '../credit/DebtSummary';
import { REFERENCE_RATES_KEY, loadReferenceRates } from '../rates/api';
import { RateHealth } from './RateHealth';
import { DepositProtection } from './DepositProtection';
import { PsaPanel } from './PsaPanel';
import { NetWorthPanel } from './NetWorthPanel';
import { RolloverDialog } from '../rollover/RolloverDialog';
import { ForecastPanel } from '../planning/ForecastPanel';
import { AttentionPanel } from './AttentionPanel';
import { usePlanningInputs } from '../planning/usePlanningInputs';

const SPANS = [
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' },
  { days: 1825, label: '5 years' },
] as const;

const TYPE_COLOURS: Record<AccountType, string> = {
  regular_saver: '#eab308',
  easy_access: '#38bdf8',
  notice: '#a78bfa',
  fixed_term: '#fb7185',
  cash_isa: '#4ade80',
  stocks_shares_isa: '#2dd4bf',
  lifetime_isa: '#f97316',
  current_account: '#94a3b8',
  other: '#a8a29e',
  pension_workplace: '#6366f1',
  pension_sipp: '#8b5cf6',
  loan: '#ef4444',
  student_loan: '#f87171',
  mortgage: '#b91c1c',
  other_liability: '#fca5a5',
};

const CATEGORY_COLOURS = { cash: '#38bdf8', investment: '#2dd4bf', pension: '#8b5cf6', liability: '#ef4444' } as const;

const ISA_LABELS: Record<IsaType, string> = {
  cash: 'Cash',
  stocks_shares: 'Stocks & shares',
  lifetime: 'Lifetime',
  innovative_finance: 'Innovative finance',
};

const ISA_COLOURS: Record<IsaType, string> = {
  cash: '#4ade80',
  stocks_shares: '#2dd4bf',
  lifetime: '#f97316',
  innovative_finance: '#a78bfa',
};

export function Dashboard() {
  const [span, setSpan] = useState<(typeof SPANS)[number]['days']>(365);
  const [splitTypes, setSplitTypes] = useState(false);
  const [selectedTaxYear, setSelectedTaxYear] = useState('');
  const [rolling, setRolling] = useState<OverviewResponse['accounts'][number] | null>(null);
  const [rolloverStatus, setRolloverStatus] = useState<string | null>(null);
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => loadOverview() });
  const asOf = overview.data?.asOf;
  const taxYear = selectedTaxYear || (asOf ? ukTaxYear(asOf) : '');
  const range = asOf ? historyRange(asOf, span) : null;
  const history = useQuery({
    queryKey: ['history', range?.from, range?.to],
    enabled: range != null,
    queryFn: () => loadHistory(range?.from ?? '', range?.to ?? ''),
  });
  const allowance = useQuery({
    queryKey: ['isa-allowance', taxYear],
    enabled: !!taxYear,
    queryFn: () => loadAllowance(taxYear),
  });
  const rates = useQuery({ queryKey: ['rates'], queryFn: loadRates });
  const referenceRates = useQuery({ queryKey: REFERENCE_RATES_KEY, queryFn: loadReferenceRates });
  const planning = usePlanningInputs(overview.data);
  const contributions = useQuery({
    queryKey: ['contributions'],
    queryFn: loadContributions,
  });

  const everything = overview.data?.accounts ?? [];
  // Savings panels count cash and investments only; net worth adds pensions and liabilities.
  const accounts = everything.filter((row) => countsAsSavings(row.account));
  const categorySlices = allocateBalances(
    everything
      .filter((row) => accountCategory(row.account) !== 'liability')
      .map((row) => ({
        key: accountCategory(row.account),
        label: CATEGORY_LABELS[accountCategory(row.account)],
        colour: CATEGORY_COLOURS[accountCategory(row.account)],
        balancePence: row.latestBalancePence,
      }))
  );
  const providerSlices = allocateBalances(
    accounts.map((row) => ({
      key: row.provider.id,
      label: row.provider.name,
      colour: row.provider.colour,
      balancePence: row.latestBalancePence,
    }))
  );
  const typeSlices = allocateBalances(
    accounts.map((row) => ({
      key: row.account.type,
      label: TYPE_LABELS[row.account.type],
      colour: TYPE_COLOURS[row.account.type],
      balancePence: row.latestBalancePence,
    }))
  );
  const maturing = asOf
    ? maturingAccounts(
        accounts.map((row) => ({
          id: row.account.id,
          name: row.account.name,
          providerName: row.provider.name,
          type: row.account.type,
          maturesOn: row.account.maturesOn,
        })),
        asOf
      )
    : [];
  const watchAccounts = accounts.map((row) => ({
    id: row.account.id,
    name: row.account.name,
    providerName: row.provider.name,
    aerBps: row.aerBps,
    balancePence: row.latestBalancePence,
    rates: (rates.data ?? [])
      .filter((rate) => rate.accountId === row.account.id)
      .map((rate) => ({
        aerBps: rate.aerBps,
        effectiveFrom: rate.effectiveFrom,
        isBonus: rate.isBonus,
        bonusEndsOn: rate.bonusEndsOn,
      })),
  }));
  const bonuses = asOf ? bonusEndingSoon(watchAccounts, asOf) : [];
  const series = chartSeries(history.data, splitTypes);
  const funding = range ? activityTotals(contributions.data ?? [], range.from, range.to) : null;
  const growth = realGrowth(history.data?.total, funding?.netFundingPence ?? 0, referenceRates.data ?? []);

  return (
    <motion.div
      className="sheet dashboard"
      data-testid="dashboard"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">THE BIGGER PICTURE</p>
          <h1>
            Your savings, at a glance<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">
            Make space for what matters. See how your money is growing.
          </p>
        </div>
        <div className="toolbar-actions">
          <Button variant="outline" asChild>
            <Link to="/quick-update" data-testid="dashboard-quick-update">
              Quick update
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/">
              Update balances <ArrowUpRight size={16} />
            </Link>
          </Button>
        </div>
      </header>
      <AttentionPanel />
      <SavingsSummary rows={accounts} />
      <DebtSummary overview={overview.data} />
      <BillsSummary />
      <NetWorthPanel rows={everything} range={range} />
      <section className="panel" data-testid="funding-analytics">
        <header className="panel-head">
          <div>
            <h2>Where the growth came from</h2>
            <p className="hint">
              Recorded payments in the selected{' '}
              {span === 90 ? '90 days' : span === 365 ? 'year' : '5 years'}. Transfers and plans are
              excluded from new funding.
            </p>
          </div>
          <Button variant="outline" asChild>
            <Link to="/activity">
              Review payments <ArrowUpRight size={15} />
            </Link>
          </Button>
        </header>
        {contributions.isError ? (
          <p role="alert" className="hint">
            Could not load payment totals.
          </p>
        ) : contributions.isPending ? (
          <p className="hint">Loading payment totals…</p>
        ) : (
          <div className="funding-analytics-values">
            <div>
              <span>Deposits</span>
              <strong>{formatPence(funding?.depositsPence ?? 0)}</strong>
            </div>
            <div>
              <span>Withdrawals</span>
              <strong>{formatPence(funding?.withdrawalsPence ?? 0)}</strong>
            </div>
            <div>
              <span>Interest actually paid</span>
              <strong>{formatPence(funding?.interestPence ?? 0)}</strong>
            </div>
            <div>
              <span>Fees and charges</span>
              <strong>{formatPence(funding?.feesPence ?? 0)}</strong>
            </div>
            <div data-testid="real-growth">
              <span>Growth after inflation</span>
              <strong className={growth?.realPence != null && growth.realPence < 0 ? 'warn' : undefined}>
                {growth?.realPence == null ? '—' : formatPence(growth.realPence)}
              </strong>
              <small className="hint">
                {growth == null
                  ? 'Needs balances at both ends'
                  : growth.realPence == null
                    ? `Nominal ${formatPence(growth.nominalPence)}; add CPI in Settings`
                    : `Nominal ${formatPence(growth.nominalPence)}, deposits removed`}
              </small>
            </div>
          </div>
        )}
        <p className="hint">
          Changes in statement balances are not automatically labelled as interest. Record missing
          payments to explain those changes.
        </p>
      </section>
      <div className="dashboard-body">
        {overview.isPending ? <p className="sheet-status">Loading dashboard…</p> : null}
        {overview.isError ? <p className="sheet-status">Could not load accounts.</p> : null}
        <section className="panel" aria-labelledby="savings-heading">
          <header className="panel-head">
            <h2 id="savings-heading">Net savings</h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh dashboard"
              disabled={overview.isFetching || history.isFetching}
              onClick={() => {
                void overview.refetch();
                void history.refetch();
                void allowance.refetch();
                void rates.refetch();
                void contributions.refetch();
                void referenceRates.refetch();
              }}
            >
              <RefreshCw size={16} />
            </Button>
            <div className="segmented" role="group" aria-label="History range">
              {SPANS.map((item) => (
                <button
                  key={item.days}
                  type="button"
                  aria-pressed={span === item.days}
                  onClick={() => setSpan(item.days)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              data-testid="chart-toggle-type"
              aria-pressed={splitTypes}
              onClick={() => setSplitTypes((current) => !current)}
            >
              By type
            </button>
          </header>
          {history.isError ? <p className="hint">Could not load balance history.</p> : null}
          {history.isPending ? (
            <div className="chart-skeleton" aria-label="Loading savings history" />
          ) : null}
          {history.data ? <SavingsChart series={series} /> : null}
        </section>
        <ForecastPanel inputs={planning.inputs} loading={planning.loading} failed={planning.failed} />
        <RateHealth
          rows={accounts}
          asOf={asOf}
          rates={referenceRates.data}
          loading={referenceRates.isPending}
          failed={referenceRates.isError}
        />
        <div className="dash-cards">
          <Allocation title="By provider" slices={providerSlices} testId="allocation-provider" />
          <Allocation title="By type" slices={typeSlices} testId="allocation-type" />
          <Allocation title="By category" slices={categorySlices} testId="allocation-category" />
          <DepositProtection rows={accounts} asOf={asOf} />
          <section className="panel" aria-labelledby="isa-heading" data-testid="isa-card">
            <div className="panel-head isa-panel-head">
              <h2 id="isa-heading">ISA allowance {taxYear}</h2>
              <label className="isa-year-select">
                <span className="sr-only">ISA tax year</span>
                <select aria-label="ISA tax year" value={taxYear} onChange={(event) => setSelectedTaxYear(event.target.value)}>
                  {asOf && isaTaxYears(accounts.map((row) => row.account.openedOn), asOf,
                    (contributions.data ?? []).map((entry) => entry.contributedOn))
                    .map((year) => <option key={year} value={year}>{year}</option>)}
                </select>
              </label>
            </div>
            {allowance.data && asOf ? (
              <>
                <p className="isa-remaining" data-testid="isa-remaining">
                  Remaining {formatPence(allowance.data.overall.remainingPence)}
                </p>
                {taxYear === ukTaxYear(asOf) && <p className="hint" data-testid="isa-days">
                  {daysLabel(daysUntilTaxYearEnd(asOf))}
                </p>}
                <IsaMeter label="Overall ISA" bucket={allowance.data.overall} colour="#2dd4bf" testId="isa-overall-meter" />
                <IsaMeter label="Lifetime ISA" bucket={allowance.data.lifetime} colour={ISA_COLOURS.lifetime} testId="isa-lifetime-meter" />
                {allowance.data.cash && <IsaMeter label="Cash ISA" bucket={allowance.data.cash} colour={ISA_COLOURS.cash} testId="isa-cash-meter" />}
                {allowance.data.assumed && <p className="entry-warning" role="status">Limits not yet confirmed for {taxYear}; using the last known limits.</p>}
                {allowance.data.cashLimitAssumesUnder65 && <p className="hint">Assuming you are under 65. <Link to="/settings">Add your date of birth</Link> for your age-specific limit.</p>}
                {taxYear === '2026/27' && <p className="hint" data-testid="isa-next-year-note">From 6 April 2027, the cash ISA limit drops to £12,000 for savers who remain under 65 throughout the tax year. The overall limit stays £20,000.</p>}
                <p className="eyebrow isa-breakdown-label">SUBSCRIPTIONS BY TYPE</p>
                {ISA_TYPES.map((type) => (
                  <div key={type} className="meter">
                    <span>
                      {ISA_LABELS[type]} <strong>{formatPence(allowance.data.byType[type])}</strong>
                    </span>
                    <div className="bar">
                      <span
                        style={{
                          width: barWidth(
                            allowance.data.byType[type],
                            allowance.data.overall.limitPence
                          ),
                          background: ISA_COLOURS[type],
                        }}
                      />
                    </div>
                  </div>
                ))}
                <p className="hint">
                  Lifetime limit left {formatPence(allowance.data.lifetime.remainingPence)}
                </p>
                {allowance.data.lifetimeBonusPendingPence > 0 && <p className="entry-context" data-testid="lisa-dashboard-pending">
                  LISA bonus pending {formatPence(allowance.data.lifetimeBonusPendingPence)} · all contribution years
                </p>}
              </>
            ) : (
              <p className="hint">
                {allowance.isError ? 'Could not load the allowance.' : 'Loading…'}
              </p>
            )}
          </section>
          <TaxPotCard />
          <PsaPanel asOf={asOf} openedOn={accounts.map((row) => row.account.openedOn)} entryDates={(contributions.data ?? []).map((entry) => entry.contributedOn)} />
          <section className="panel" aria-labelledby="savers-heading" data-testid="regular-savers">
            <h2 id="savers-heading">Regular savers</h2>
            <SaverList
              overview={overview.data}
              contributions={contributions.data}
              rates={rates.data}
            />
          </section>
          <section className="panel" aria-labelledby="maturity-heading">
            <h2 id="maturity-heading">Maturing in 90 days</h2>
            {asOf && accounts.some((row) => awaitingRollover(row.account, asOf)) ? (
              <ul className="plain" data-testid="matured-list">
                {accounts
                  .filter((row) => awaitingRollover(row.account, asOf))
                  .map((row) => (
                    <li key={row.account.id}>
                      <strong>{row.account.name}</strong>
                      <span className="warn">Matured {row.account.maturesOn}</span>
                      <Button variant="outline" size="sm" onClick={() => setRolling(row)} data-testid={`dashboard-rollover-${row.account.id}`}>
                        Matured – what next?
                      </Button>
                    </li>
                  ))}
              </ul>
            ) : null}
            {rolloverStatus ? (
              <p role="status" className="hint">
                {rolloverStatus}
              </p>
            ) : null}
            {maturing.length === 0 ? (
              <p className="hint">Nothing maturing in the next 90 days.</p>
            ) : (
              <ul className="plain" data-testid="maturity-list">
                {maturing.map((row) => (
                  <li key={row.id}>
                    <strong>{row.name}</strong>
                    <span className="hint">
                      {row.providerName} · {TYPE_LABELS[row.type]} · {row.maturesOn} ·{' '}
                      {row.daysLeft === 0 ? 'today' : `${row.daysLeft}d`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {rolling && asOf ? (
              <RolloverDialog row={rolling} rows={accounts} asOf={asOf} onClose={() => setRolling(null)} onDone={setRolloverStatus} />
            ) : null}
          </section>
          <section className="panel" aria-labelledby="rates-heading" data-testid="rate-watch">
            <h2 id="rates-heading">Rate watch</h2>
            <h3>Bonus ending</h3>
            {bonuses.length === 0 ? (
              <p className="hint">No bonus ending in the next 60 days.</p>
            ) : (
              <ul className="plain" data-testid="rate-watch-bonus">
                {bonuses.map((row) => (
                  <li key={row.id}>
                    <strong>{row.name}</strong>
                    <span className="hint">
                      {formatBps(row.aerBps)} ends {row.bonusEndsOn}
                      {row.daysLeft === 0 ? ' (today)' : ` · ${row.daysLeft}d`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </motion.div>
  );
}

function Allocation({
  title,
  slices,
  testId,
}: {
  title: string;
  slices: ReturnType<typeof allocateBalances>;
  testId: string;
}) {
  const total = slices.reduce((sum, slice) => sum + slice.balancePence, 0);
  return (
    <section className="panel" data-testid={testId}>
      <h2>{title}</h2>
      {slices.length === 0 ? (
        <p className="hint">No balances yet.</p>
      ) : (
        <ul className="plain">
          {slices.map((slice) => (
            <li key={slice.key}>
              <span>
                {slice.colour ? (
                  <i className="swatch" style={{ background: slice.colour }} />
                ) : null}
                {slice.label}
                <strong>{formatPence(slice.balancePence)}</strong>
              </span>
              <div className="bar">
                <span
                  style={{
                    width: barWidth(slice.balancePence, total),
                    background: slice.colour ?? '#38bdf8',
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SaverList({
  overview,
  contributions,
  rates,
}: {
  overview: OverviewResponse | undefined;
  contributions: Contribution[] | undefined;
  rates:
    | {
        accountId: string;
        aerBps: number;
        effectiveFrom: string;
        isBonus: boolean;
        bonusEndsOn: string | null;
      }[]
    | undefined;
}) {
  if (!overview) return <p className="hint">Loading…</p>;
  const savers = overview.accounts.filter((row) => row.account.type === 'regular_saver');
  if (savers.length === 0) return <p className="hint">No regular savers.</p>;
  if (!contributions || !rates) return <p className="hint">Loading…</p>;
  return (
    <ul className="plain">
      {savers.map((row) => {
        const summary = summariseRegularSaver({
          today: overview.asOf,
          openedOn: row.account.openedOn,
          maturesOn: row.account.maturesOn,
          depositDay: row.account.depositDay,
          monthlyLimitPence: row.account.monthlyLimitPence,
          deposits: contributions
            .filter(
              (item) =>
                item.accountId === row.account.id &&
                !item.isPlanned &&
                item.contributedOn <= overview.asOf &&
                (item.kind === 'deposit' || item.kind === 'transfer_in')
            )
            .map((item) => ({
              contributedOn: item.contributedOn,
              amountPence: item.amountPence,
            })),
          rates: rates
            .filter((item) => item.accountId === row.account.id)
            .map((item) => ({
              aerBps: item.aerBps,
              effectiveFrom: item.effectiveFrom,
              isBonus: item.isBonus,
              bonusEndsOn: item.bonusEndsOn,
            })),
        });
        const hasOutflows = contributions.some(
          (item) =>
            item.accountId === row.account.id &&
            !item.isPlanned &&
            item.contributedOn <= overview.asOf &&
            item.amountPence < 0
        );
        return (
          <li key={row.account.id} data-testid={`saver-${row.account.id}`}>
            <strong>
              {row.provider.name} {row.account.name}
            </strong>
            <span>
              {summary.monthsElapsed} / {summary.termMonths} months
            </span>
            <span>
              Deposits {summary.depositsMade} of {summary.depositsExpected}
            </span>
            <span>
              {hasOutflows
                ? 'Projection needs a review after withdrawals'
                : `Interest at maturity ${formatPence(summary.projectedInterestPence)}`}
            </span>
            {summary.depositLate ? (
              <span className="warn" data-testid={`saver-warning-${row.account.id}`}>
                This month's deposit is not logged
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function chartSeries(
  history:
    | {
        total: ChartSeries['points'];
        byType: Partial<Record<AccountType, ChartSeries['points']>>;
      }
    | undefined,
  splitTypes: boolean
): ChartSeries[] {
  if (!history) return [];
  const total: ChartSeries = {
    id: 'total',
    label: 'Total',
    colour: 'var(--primary)',
    points: history.total,
  };
  if (!splitTypes) return [total];
  const types = Object.entries(history.byType).flatMap(([type, points]) => {
    if (!points || !points.some((point) => point.balancePence != null)) return [];
    const accountType = type as AccountType;
    return [
      {
        id: accountType,
        label: TYPE_LABELS[accountType],
        colour: TYPE_COLOURS[accountType],
        points,
      },
    ];
  });
  return [total, ...types];
}

/** Balance change over the range minus net deposits, then deflated by CPI. */
function realGrowth(
  total: readonly { date: string; balancePence: number | null }[] | undefined,
  netDepositsPence: number,
  rates: readonly { kind: string; rateBps: number; effectiveFrom: string }[],
) {
  const known = (total ?? []).filter((point) => point.balancePence != null);
  const first = known[0];
  const last = known.at(-1);
  if (!first || !last || first === last) return null;
  return realGrowthPence({
    startPence: first.balancePence!,
    endPence: last.balancePence!,
    netDepositsPence,
    inflationFactor: inflationFactor(rates, first.date, last.date),
  });
}

function loadHistory(from: string, to: string) {
  const params = new URLSearchParams({ from, to });
  return request(`/api/balances/history?${params}`).then((body) =>
    balanceHistoryResponseSchema.parse(body)
  );
}

function IsaMeter({ label, bucket, colour, testId }: { label: string; bucket: AllowanceBucket; colour: string; testId: string }) {
  return <div className="meter" data-testid={testId}>
    <span>{label} <strong>{formatPence(bucket.usedPence)} of {formatPence(bucket.limitPence)}</strong></span>
    <div className="bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={bucket.limitPence}
      aria-valuenow={Math.max(0, Math.min(bucket.limitPence, bucket.usedPence))}
      aria-valuetext={`${formatPence(bucket.usedPence)} of ${formatPence(bucket.limitPence)}`}>
      <motion.span initial={{ width: 0 }} animate={{ width: barWidth(bucket.usedPence, bucket.limitPence) }} style={{ background: colour }} />
    </div>
    {bucket.remainingPence < 0 && <p className="entry-warning">Over the limit by {formatPence(-bucket.remainingPence)}.</p>}
  </div>;
}

function loadAllowance(taxYear: string) {
  return request(`/api/isa/allowance?tax_year=${encodeURIComponent(taxYear)}`).then((body) => isaAllowanceResponseSchema.parse(body));
}

function loadRates() {
  return request('/api/rates').then((body) => rateHistorySchema.array().parse(body));
}

function loadContributions() {
  return request('/api/contributions').then((body) => contributionSchema.array().parse(body));
}

function barWidth(used: number, limit: number): string {
  if (limit <= 0) return '0%';
  return `${Math.min(100, (Math.max(0, used) / limit) * 100)}%`;
}

function daysLabel(days: number): string {
  if (days === 0) return '5 April is today';
  if (days === 1) return '1 day until 5 April';
  return `${days} days until 5 April`;
}
