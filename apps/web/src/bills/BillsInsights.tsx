import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BarChart3, PieChart, Sparkles, CreditCard } from 'lucide-react';
import {
  addCalendarDays,
  addCalendarMonths,
  billInsights,
  billSummary,
  formatPence,
  type BillOccurrence,
  type Bill,
} from '@finance/shared';
import { MoneyTicker, NumberTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { AnimatedButton } from '../components/animate-ui/button';
import type { BillOptions } from './BillForm';

export function BillsInsights({
  rows,
  forecast,
  month,
  bills,
  options,
  onCategory,
  onSource,
  onBill,
}: {
  rows: BillOccurrence[];
  forecast: BillOccurrence[];
  month: string;
  bills: Bill[];
  options: BillOptions;
  onCategory: (id: string) => void;
  onSource: (id: string) => void;
  onBill: (bill: Bill) => void;
}) {
  const reduced = useReducedMotion(),
    stats = billInsights(rows);
  const [showData, setShowData] = useState(false);
  const months = Array.from({ length: 6 }, (_, i) => {
    const from = addCalendarMonths(`${month}-01`, i),
      to = addCalendarDays(addCalendarMonths(from, 1), -1);
    return {
      month: from.slice(0, 7),
      ...billSummary(forecast.filter((r) => r.dueOn >= from && r.dueOn <= to)),
    };
  });
  const max = Math.max(1, ...months.map((m) => m.expectedPence));
  const essential = stats.byImportance.find((g) => g.id === 'essential');
  const label = (m: string) =>
    new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(`${m}-01T12:00:00Z`)
    );
  const breakdown = (
    title: string,
    groups: typeof stats.byCategory,
    name: (id: string) => string,
    select: (id: string) => void
  ) => (
    <section className="panel bill-breakdown">
      <h2>
        <PieChart size={18} />
        {title}
      </h2>
      {groups.length ? (
        <ul>
          {groups.map((g) => (
            <li key={g.id}>
              <button type="button" onClick={() => select(g.id)}>
                <span>{name(g.id)}</span>
                <strong>
                  {formatPence(g.expectedPence)}
                  {g.expectedUnknownCount > 0 ? ' + unknown' : ''}
                </strong>
                <span className="bill-breakdown-track" aria-hidden="true">
                  <motion.span
                    initial={false}
                    animate={{
                      width: `${
                        stats.expectedPence
                          ? Math.round((g.expectedPence / stats.expectedPence) * 100)
                          : 0
                      }%`,
                    }}
                    transition={{ duration: reduced ? 0 : 0.2 }}
                  />
                </span>
                <small>
                  {g.count} collection(s) · {formatPence(g.paidPence)} confirmed
                </small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">No collections match these filters in {label(month)}.</p>
      )}
    </section>
  );
  return (
    <div className="bill-insights" data-testid="bill-insights">
      <StarBorder className="bill-insight-hero">
        <div>
          <span className="bill-insight-kicker">
            <Sparkles size={16} />
            Your bills at a glance · {label(month)}
          </span>
          <h2>
            <NumberTicker value={stats.collectionCount} /> collections.{' '}
            <NumberTicker value={stats.settledCount} /> settled.
          </h2>
          <p>
            {formatPence(essential?.expectedPence ?? 0)} known essential commitments
            {essential?.expectedUnknownCount ? ' plus unknown amounts' : ''}.{' '}
            {stats.estimatedCount > 0
              ? `${stats.estimatedCount} variable collection(s) are estimates.`
              : 'Based on your saved schedules and confirmed receipts.'}
          </p>
        </div>
        <div className="bill-net-paid">
          <span>Net allocated receipts</span>
          <strong>
            <MoneyTicker pence={stats.netPaidPence} />
          </strong>
          <small>Payments less refunds & reimbursements</small>
        </div>
      </StarBorder>
      <section className="panel bill-outlook">
        <div className="bill-heading">
          <h2>
            <BarChart3 size={19} />
            Six-month outlook
          </h2>
          <span className="bill-chart-legend">
            <i />
            Known expected collections
          </span>
        </div>
        <p className="hint">
          Schedules can change. Unknown invoices add to these totals; variable amounts are
          estimates. All current filters apply.
        </p>
        <div className="bill-outlook-bars" aria-hidden="true">
          {months.map((m) => (
            <div key={m.month}>
              <strong>{formatPence(m.expectedPence)}</strong>
              <span className="bill-outlook-track">
                <motion.span
                  initial={false}
                  animate={{ height: `${Math.round((m.expectedPence / max) * 100)}%` }}
                  transition={{ duration: reduced ? 0 : 0.25 }}
                />
              </span>
              <span>{label(m.month)}</span>
              {m.expectedUnknownCount > 0 && <small>+ {m.expectedUnknownCount} unknown</small>}
            </div>
          ))}
        </div>
        <div className="bill-chart-data">
          <AnimatedButton
            variant="ghost"
            aria-expanded={showData}
            aria-controls="bill-chart-table"
            onClick={() => setShowData(!showData)}
          >
            Exact chart figures
          </AnimatedButton>
          <AnimatePresence initial={false}>
            {showData && (
              <motion.div
                id="bill-chart-table"
                className="bill-chart-table"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: reduced ? 0 : 0.2 }}
              >
                <table>
                  <caption>Scheduled collection months, rather than bank receipt dates</caption>
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Known expected</th>
                      <th>Unknown invoices</th>
                      <th>Confirmed receipts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {months.map((m) => (
                      <tr key={m.month}>
                        <th>{label(m.month)}</th>
                        <td>{formatPence(m.expectedPence)}</td>
                        <td>{m.expectedUnknownCount}</td>
                        <td>{formatPence(m.paidPence)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>
      <div className="bill-insights-grid">
        {breakdown(
          'By category',
          stats.byCategory,
          (id) => options.categories.find((c) => c.id === id)?.name ?? 'Uncategorised',
          onCategory
        )}
        {breakdown(
          'By payment source',
          stats.bySource,
          (id) =>
            options.sources.find((s) => s.value === id)?.name ??
            (id === 'unassigned' ? 'Unassigned source' : 'Previous / unavailable source'),
          onSource
        )}
      </div>
      <div className="bill-insights-grid">
        <section className="panel bill-costliest">
          <h2>
            <CreditCard size={18} />
            Largest commitments this month
          </h2>
          <ol>
            {stats.byBill.slice(0, 5).map((g) => {
              const bill = bills.find((b) => b.id === g.id);
              return (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (bill) onBill(bill);
                    }}
                  >
                    <span>
                      {bill?.name ?? 'Previous bill'}
                      <small>{g.count} collection(s)</small>
                    </span>
                    <strong>
                      {formatPence(g.expectedPence)}
                      {g.expectedUnknownCount ? ' + unknown' : ''}
                    </strong>
                  </button>
                </li>
              );
            })}
          </ol>
          {!stats.byBill.length && (
            <p className="hint">Add or show bills to see your largest commitments.</p>
          )}
        </section>
        <section className="panel bill-receipt-breakdown">
          <h2>Receipt breakdown</h2>
          <dl>
            <div>
              <dt>Confirmed payments</dt>
              <dd>{formatPence(stats.paidPence)}</dd>
            </div>
            <div>
              <dt>Refunds received</dt>
              <dd>{formatPence(stats.refundsPence)}</dd>
            </div>
            <div>
              <dt>Shared-cost reimbursements</dt>
              <dd>{formatPence(stats.reimbursementsPence)}</dd>
            </div>
            <div>
              <dt>Net allocated receipts</dt>
              <dd>{formatPence(stats.netPaidPence)}</dd>
            </div>
          </dl>
          <p className="hint">
            Receipts are attributed to their bill's collection month. These are linked bill amounts,
            not your full bank/card spending. Refunds never silently reopen settlement.
          </p>
        </section>
      </div>
    </div>
  );
}
