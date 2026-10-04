import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  formatPence,
  lastCompletedTaxYear,
  londonDate,
  reportTaxYearFromPath,
  reportTaxYearPath,
  taxYearReportSchema,
  type TaxYearReport,
} from '@finance/shared';
import { Download, FileBarChart, Printer } from 'lucide-react';
import { motion } from 'motion/react';
import { AnimatedButton } from '../components/animate-ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { Button, buttonVariants } from '../components/ui/button';
import { request } from '../sheet/api';
import './reports.css';

const types = {
  cash: 'Cash ISA',
  stocks_shares: 'Stocks & shares ISA',
  lifetime: 'Lifetime ISA',
  innovative_finance: 'Innovative finance ISA',
};
const money = (pence: number | null) =>
  pence == null ? 'Nothing recorded' : formatPence(pence);
const date = (value: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/London',
  }).format(new Date(`${value}T12:00:00Z`));
function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section className="panel report-section">
      <h2>{title}</h2>
      {note && <p className="report-muted">{note}</p>}
      {children}
    </section>
  );
}
function Table({
  headings,
  children,
}: {
  headings: string[];
  children: ReactNode;
}) {
  return (
    <div
      className="report-table-scroll"
      tabIndex={0}
      role="region"
      aria-label={headings.join(', ')}
    >
      <table>
        <thead>
          <tr>
            {headings.map((h) => (
              <th scope="col" key={h}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
function Account({
  row,
}: {
  row: { account: string; provider: string | null; archived: boolean };
}) {
  return (
    <>
      <strong>{row.account}</strong>
      <small>
        {row.provider ?? 'Provider not recorded'}
        {row.archived ? ' · Archived' : ''}
      </small>
    </>
  );
}
function Interest({ data }: { data: TaxYearReport['taxableInterest'] }) {
  if (!data.rows.length) return <p>Nothing recorded</p>;
  return (
    <>
      <Table headings={['Account & provider', 'Payments', 'Interest received']}>
        {data.rows.map((r) => (
          <tr key={r.accountId}>
            <th scope="row">
              <Account row={r} />
            </th>
            <td>{r.payments}</td>
            <td>{money(r.interestPence)}</td>
          </tr>
        ))}
      </Table>
      <p className="report-total">
        Total <strong>{money(data.totalPence)}</strong>
      </p>
    </>
  );
}
export function ReportsPage() {
  const { taxYear } = useParams(),
    navigate = useNavigate();
  let year: string | null = null;
  try {
    year = taxYear ? reportTaxYearFromPath(taxYear) : null;
  } catch {
    /* Invalid routes do not request financial data. */
  }
  const query = useQuery({
    queryKey: ['tax-year-report', year],
    enabled: !!year,
    queryFn: async () =>
      taxYearReportSchema.parse(
        await request(`/api/reports/${reportTaxYearPath(year!)}`)
      ),
    retry: false,
  });
  const defaultPath = `/reports/${reportTaxYearPath(
    lastCompletedTaxYear(londonDate())
  )}`;
  if (!taxYear) return <Navigate to={defaultPath} replace />;
  if (!year)
    return (
      <section className="panel report-page">
        <h1>Tax year not recognised</h1>
        <p>Choose a year such as 2025/26.</p>
        <Link to={defaultPath}>Open the latest completed tax year</Link>
      </section>
    );
  if (query.isPending)
    return (
      <div className="report-page" aria-busy="true">
        <h1>Tax-year report {year}</h1>
        <p role="status">Gathering your recorded figures…</p>
        {[1, 2, 3].map((i) => (
          <div className="panel report-skeleton" key={i} />
        ))}
      </div>
    );
  if (query.isError)
    return (
      <section className="panel report-page">
        <h1>Tax-year report {year}</h1>
        <p role="alert">{query.error.message}</p>
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </section>
    );
  const r = query.data,
    psa = r.psa?.summary,
    freelance = r.freelance,
    salary = r.salary;
  return (
    <motion.div
      className="report-page"
      data-testid="tax-year-report"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <header className="report-header">
        <div>
          <p className="eyebrow">
            <FileBarChart size={16} /> Your annual record
          </p>
          <h1>Tax-year report {r.taxYear}</h1>
          <p>
            {date(r.from)} – {date(r.to)} · Generated {date(r.generatedOn)}
          </p>
          {!r.complete && (
            <p className="report-status">
              Year in progress · recorded through {date(r.recordedThrough)}
            </p>
          )}
        </div>
        <div className="report-actions">
          <label>
            Tax year
            <select
              value={r.taxYear}
              onChange={(e) =>
                navigate(`/reports/${reportTaxYearPath(e.target.value)}`)
              }
            >
              {r.years.map((y) => (
                <option value={y} key={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <AnimatedButton onClick={() => window.print()} variant="outline">
            <Printer size={16} /> Print / save PDF
          </AnimatedButton>
          <a
            className={buttonVariants({ variant: 'default' })}
            href={`/api/reports/${reportTaxYearPath(year)}.csv`}
            download
          >
            <Download size={16} /> Download CSV
          </a>
        </div>
      </header>
      <StarBorder className="report-hero">
        <p>Recorded taxable savings interest</p>
        {r.taxableInterest.rows.length ? (
          <strong>
            <span className="report-screen-money">
              <MoneyTicker pence={r.taxableInterest.totalPence} />
            </span>
            <span className="report-print-money">
              {money(r.taxableInterest.totalPence)}
            </span>
          </strong>
        ) : (
          <strong>Nothing recorded</strong>
        )}
        <p>
          Interest paid or credited to non-ISA savings accounts. Check these
          recorded figures against your provider statements when filing.
        </p>
      </StarBorder>
      <Section
        title="Non-ISA interest received"
        note="For the savings section of your Self Assessment return."
      >
        <Interest data={r.taxableInterest} />
      </Section>
      {r.isaInterest && (
        <Section
          title="ISA interest received"
          note="For your records. ISA interest is not taxable."
        >
          <Interest data={r.isaInterest} />
        </Section>
      )}
      {r.isaSubscriptions && (
        <Section
          title="ISA subscriptions"
          note="Net subscriptions after flexible-ISA treatment. Formal transfers and government bonuses do not use allowance."
        >
          {!r.isaSubscriptions.rows.length ? (
            <p>Nothing recorded</p>
          ) : (
            <>
              <Table
                headings={['Account & provider', 'ISA type', 'Subscriptions']}
              >
                {r.isaSubscriptions.rows.map((a) => (
                  <tr key={a.accountId}>
                    <th scope="row">
                      <Account row={a} />
                    </th>
                    <td>{types[a.isaType]}</td>
                    <td>{money(a.subscriptionsPence)}</td>
                  </tr>
                ))}
              </Table>
              <div className="report-metrics">
                {r.isaSubscriptions.byType.map((b) => (
                  <div key={b.isaType}>
                    <span>{types[b.isaType]} total</span>
                    <strong>{money(b.subscriptionsPence)}</strong>
                  </div>
                ))}
              </div>
              {r.isaSubscriptions.limits ? (
                <>
                  <div className="report-limits">
                    {(
                      [
                        ['Overall', r.isaSubscriptions.limits.overall],
                        ['Lifetime ISA', r.isaSubscriptions.limits.lifetime],
                        ['Cash ISA', r.isaSubscriptions.limits.cash],
                      ] as const
                    ).map(([label, value]) => {
                      const b = value;
                      return (
                        b && (
                          <div key={String(label)}>
                            <span>
                              {String(label)} · {money(b.usedPence)} of{' '}
                              {money(b.limitPence)}
                            </span>
                            <progress
                              max={b.limitPence}
                              value={Math.min(b.usedPence, b.limitPence)}
                              aria-label={`${label} allowance used`}
                            />
                            <small>{money(b.remainingPence)} remaining</small>
                          </div>
                        )
                      );
                    })}
                  </div>
                  {r.isaSubscriptions.limits.assumed && (
                    <p>
                      Limits not yet confirmed. Latest known limits are used.
                    </p>
                  )}
                  {r.isaSubscriptions.limits.cashLimitAssumesUnder65 && (
                    <p>
                      Date of birth is not recorded; the cash ISA limit assumes
                      you are under 65.
                    </p>
                  )}
                </>
              ) : (
                <p>Limits are not configured for this year.</p>
              )}
            </>
          )}
        </Section>
      )}
      {r.lifetimeIsa && (
        <Section
          title="Lifetime ISA contributions & bonus"
          note="Bonuses credited follow the payment date. Entitlement and pending amounts relate to this year's contributions, as at the report cut-off."
        >
          {!r.lifetimeIsa.rows.length ? (
            <p>Nothing recorded</p>
          ) : (
            <Table
              headings={[
                'Account & provider',
                'Contributions',
                'Bonus credited in year',
                'Bonus due',
                'Received for contributions',
                'Pending',
              ]}
            >
              {r.lifetimeIsa.rows.map((a) => (
                <tr key={a.accountId}>
                  <th scope="row">
                    <Account row={a} />
                  </th>
                  {[
                    a.contributionsPence,
                    a.bonusCreditedPence,
                    a.bonusDuePence,
                    a.bonusReceivedForContributionsPence,
                    a.bonusPendingPence,
                  ].map((n, i) => (
                    <td key={i}>{money(n)}</td>
                  ))}
                </tr>
              ))}
            </Table>
          )}
        </Section>
      )}
      {r.psa && (
        <Section
          title="Personal Savings Allowance"
          note={r.psa.note ?? undefined}
        >
          {!r.psa.hasInterest ? (
            <p>Nothing recorded</p>
          ) : psa ? (
            <div className="report-metrics">
              <div>
                <span>Interest received</span>
                <strong>{money(psa.usedPence)}</strong>
              </div>
              <div>
                <span>PSA · {psa.taxBand} rate</span>
                <strong>{money(psa.allowancePence)}</strong>
              </div>
              {psa.otherIncomePence != null && (
                <>
                  <div>
                    <span>Starting-rate relief available</span>
                    <strong>{money(psa.startingRateAvailablePence)}</strong>
                  </div>
                  <div>
                    <span>Unused personal allowance available</span>
                    <strong>
                      {money(psa.personalAllowanceAvailablePence)}
                    </strong>
                  </div>
                </>
              )}
              <div>
                <span>Interest above recorded relief</span>
                <strong>{money(psa.projectedExcessPence)}</strong>
              </div>
              {psa.rulesAssumed && (
                <p>Rules not yet confirmed; latest known rules are used.</p>
              )}
            </div>
          ) : (
            <Link className="report-no-print" to="/settings">
              Set your tax band in Settings
            </Link>
          )}
        </Section>
      )}
      {salary && (
        <Section
          title="Employment salary"
          note={salary.basis === 'records' ? `Recorded gross received across payrolls. Monthly equivalent is an average, not a forecast.${salary.incomplete ? ' Payslip details are incomplete; figures are known subtotals only.' : ''}` : 'Yearly gross for this tax year. Monthly is twelve equal months. PAYE is income tax already taken from pay.'}
        >
          <div className="report-metrics">
            {[
              ['Yearly gross', salary.grossPence],
              ['Monthly equivalent', salary.monthlyPence],
              ['PAYE already deducted', salary.payePence],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <span>{label}</span>
                <strong>{money(value as number | null)}</strong>
              </div>
            ))}
          </div>
        </Section>
      )}
      {freelance && (
        <Section
          title="Freelance income & tax paid"
          note="Cash basis: income when paid, expenses when spent. Tax payment totals below describe different periods."
        >
          {!freelance.hasRecords ? (
            <p>Nothing recorded</p>
          ) : (
            <>
              <div className="report-metrics">
                {[
                  ['Income received', freelance.incomePence],
                  ['Allowable expenses', freelance.expensesPence],
                  ['Profit', freelance.profitPence],
                  [
                    'Tax paid during this year',
                    freelance.taxPaidDuringYearPence,
                  ],
                  [
                    `Paid towards ${r.taxYear} liability (through ${date(
                      r.generatedOn
                    )})`,
                    freelance.taxPaidForLiabilityYearPence,
                  ],
                ].map(([label, value]) => (
                  <div key={String(label)}>
                    <span>{label}</span>
                    <strong>{money(value as number)}</strong>
                  </div>
                ))}
              </div>
              {freelance.paymentsDuringYear.length > 0 && (
                <Table
                  headings={[
                    'Paid on',
                    'Liability tax year',
                    'Payment type',
                    'Amount',
                  ]}
                >
                  {freelance.paymentsDuringYear.map((p) => (
                    <tr key={p.id}>
                      <td>{date(p.paidOn)}</td>
                      <td>{p.taxYear}</td>
                      <td>{p.kind.replaceAll('_', ' ')}</td>
                      <td>{money(p.amountPence)}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </>
          )}
        </Section>
      )}
      <Section
        title="Opening & closing balances"
        note={`Latest statement on or before ${date(r.openingOn)} and ${date(
          r.to
        )}. These are carried-forward recorded balances, not calculated valuations.`}
      >
        {!r.balances.length ? (
          <p>Nothing recorded</p>
        ) : (
          <Table
            headings={[
              'Account & provider',
              'Opening balance',
              'Closing balance',
              'Net change',
            ]}
          >
            {r.balances.map((a) => (
              <tr key={a.accountId}>
                <th scope="row">
                  <Account row={a} />
                  {a.openedDuringYear && (
                    <small>Opened {date(a.openedOn)}</small>
                  )}
                </th>
                <td>
                  {r.generatedOn <= r.openingOn
                    ? 'Opening date has not passed'
                    : a.openedDuringYear
                    ? 'Opened during year'
                    : money(a.openingPence)}
                  {a.openingRecordedOn && (
                    <small>Statement {date(a.openingRecordedOn)}</small>
                  )}
                </td>
                <td>
                  {r.complete ? money(a.closingPence) : 'Year has not ended'}
                  {a.closingRecordedOn && (
                    <small>Statement {date(a.closingRecordedOn)}</small>
                  )}
                </td>
                <td>
                  {a.changePence == null
                    ? 'Cannot calculate'
                    : money(a.changePence)}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <Section title="About this report">
        <ul>
          {r.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
        <p className="report-muted">
          CSV amounts are integer pence. Keep a copy with your provider
          statements and invoice records.
        </p>
      </Section>
    </motion.div>
  );
}
