import { useQuery } from '@tanstack/react-query';
import {
  formatPence,
  interestReportSchema,
  lastTwelveMonths,
  londonDate,
  ukTaxYear,
  type InterestAccountReport,
  type InterestReport,
} from '@finance/shared';
import { motion } from 'motion/react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, CalendarClock, Coins, History, Hourglass } from 'lucide-react';
import { Button } from '../components/ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { request } from '../sheet/api';
import { TYPE_LABELS } from '../sheet/model';
import { InterestChart } from './InterestChart';

type View = 'all' | 'tax-year';

export function InterestPage() {
  const report = useQuery({ queryKey: ['interest'], queryFn: loadInterest });
  const [view, setView] = useState<View>('all');
  const today = report.data?.to ?? londonDate();
  const taxYear = ukTaxYear(today);
  const chartMonths = report.data ? recentMonths(report.data, today) : [];
  const accrued = (report.data?.accounts ?? []).filter((row) => (row.accruedNotPaidPence ?? 0) > 0);

  return (
    <motion.div className="sheet interest-page" data-testid="interest" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">WHAT YOUR MONEY EARNED</p>
          <h1>
            Interest<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">Interest you have logged, next to what your rates say you should earn.</p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/activity">
            Log interest <ArrowUpRight size={16} />
          </Link>
        </Button>
      </header>
      {report.isError ? (
        <p role="alert" className="sheet-status">
          Could not load interest. <button type="button" className="link-button" onClick={() => void report.refetch()}>Try again</button>
        </p>
      ) : null}
      {report.isPending ? <p className="sheet-status">Loading interest…</p> : null}
      {report.data ? (
        <>
          <div className="summary-grid interest-headline" aria-label="Interest earned">
            <StarBorder className="summary-primary">
              <div className="summary-label">
                <Coins size={17} /> This tax year ({taxYear})
              </div>
              <strong data-testid="interest-tax-year">
                <MoneyTicker pence={report.data.headline.thisTaxYearPence} />
              </strong>
              <span>Logged since 6 April</span>
            </StarBorder>
            <div className="summary-card">
              <div className="summary-label">
                <CalendarClock size={17} /> Last 12 months
              </div>
              <strong data-testid="interest-12-months">
                <MoneyTicker pence={report.data.headline.last12MonthsPence} />
              </strong>
              <span>Rolling year to today</span>
            </div>
            <div className="summary-card">
              <div className="summary-label">
                <History size={17} /> All time
              </div>
              <strong data-testid="interest-all-time">
                <MoneyTicker pence={report.data.headline.allTimePence} />
              </strong>
              <span>Every interest payment logged</span>
            </div>
            <div className="summary-card">
              <div className="summary-label">
                <Hourglass size={17} /> Accrued, not yet paid
              </div>
              <strong data-testid="interest-accrued">
                <MoneyTicker pence={report.data.accruedNotPaidPence} />
              </strong>
              <span>Estimated, for accounts paying at maturity</span>
            </div>
          </div>
          <section className="panel" aria-labelledby="interest-chart-heading">
            <header className="panel-head">
              <h2 id="interest-chart-heading">Interest by month</h2>
              <span className="hint">Last 12 months, by provider</span>
            </header>
            <InterestChart months={chartMonths} />
          </section>
          <section className="panel" aria-labelledby="interest-table-heading">
            <header className="panel-head">
              <h2 id="interest-table-heading">Actual versus expected</h2>
              <div className="segmented" role="group" aria-label="Interest period">
                <button type="button" aria-pressed={view === 'all'} onClick={() => setView('all')}>
                  Since tracking
                </button>
                <button type="button" aria-pressed={view === 'tax-year'} onClick={() => setView('tax-year')}>
                  {taxYear}
                </button>
              </div>
            </header>
            <AccountTable rows={report.data.accounts} view={view} taxYear={taxYear} />
            <p className="hint">
              Expected interest accrues daily at each account's AER on its recorded balance, rounded to the penny at the
              end of each month or tax year. It starts from the first day an account has both a balance and a rate. A
              gap is highlighted when logged interest is more than 5% below expected: usually a missed rate change or
              interest that has not been logged.
            </p>
          </section>
          <section className="panel" aria-labelledby="accrued-heading" data-testid="interest-accrued-list">
            <h2 id="accrued-heading">Accrued, not yet paid</h2>
            {accrued.length === 0 ? (
              <p className="hint">Nothing building up in accounts that pay at maturity.</p>
            ) : (
              <ul className="plain">
                {accrued.map((row) => (
                  <li key={row.accountId}>
                    <strong>
                      {row.providerName} {row.name}
                    </strong>
                    <span className="hint">
                      {formatPence(row.accruedNotPaidPence ?? 0)} estimated since {row.accruedSince} · pays at{' '}
                      {row.interestPayment === 'maturity' ? 'maturity' : 'year end'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </motion.div>
  );
}

function AccountTable({ rows, view, taxYear }: { rows: readonly InterestAccountReport[]; view: View; taxYear: string }) {
  if (rows.length === 0) return <p className="hint">Add an account to see its interest.</p>;
  return (
    <div className="audit-table-wrap">
      <table className="interest-table" data-testid="interest-table">
        <thead>
          <tr>
            <th>Account</th>
            <th className="num">Logged</th>
            <th className="num">Expected</th>
            <th className="num">Difference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const figures = view === 'all' ? sinceTracking(row) : forTaxYear(row, taxYear);
            const shortfall =
              figures.expected != null && figures.expected > 0 && figures.actual < figures.expected * 0.95;
            return (
              <tr key={row.accountId} data-testid={`interest-row-${row.accountId}`} data-shortfall={shortfall}>
                <td>
                  <strong>
                    {row.providerName} {row.name}
                  </strong>
                  <span className="hint">
                    {TYPE_LABELS[row.type]}
                    {row.trackedFrom ? ` · tracked from ${row.trackedFrom}` : ' · needs a balance and a rate'}
                  </span>
                </td>
                <td className="num">{formatPence(figures.actual)}</td>
                <td className="num">{figures.expected == null ? '—' : formatPence(figures.expected)}</td>
                <td className={`num${shortfall ? ' warn' : ''}`}>
                  {figures.expected == null ? (
                    '—'
                  ) : (
                    <>
                      {shortfall ? <AlertTriangle size={13} aria-label="Below expected" /> : null}{' '}
                      {signed(figures.actual - figures.expected)}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function sinceTracking(row: InterestAccountReport) {
  return { actual: row.trackedActualPence, expected: row.expectedPence };
}

function forTaxYear(row: InterestAccountReport, taxYear: string) {
  const period = row.taxYears.find((year) => year.key === taxYear);
  return { actual: period?.actualPence ?? 0, expected: period ? period.expectedPence : null };
}

function recentMonths(report: InterestReport, today: string) {
  const byMonth = new Map(report.providerMonths.map((month) => [month.month, month.providers]));
  return lastTwelveMonths(today).map((month) => ({ month, providers: byMonth.get(month) ?? [] }));
}

function signed(pence: number): string {
  return pence > 0 ? `+${formatPence(pence)}` : formatPence(pence);
}

function loadInterest() {
  return request('/api/interest').then((body) => interestReportSchema.parse(body));
}
