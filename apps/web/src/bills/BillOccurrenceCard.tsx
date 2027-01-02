import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CreditCard,
  Landmark,
  ChevronDown,
  History,
  Pencil,
  Clock3,
  RefreshCw,
  ReceiptText,
} from 'lucide-react';
import { calendarDaysBetween, formatPence, type Bill, type BillOccurrence } from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { useReducedMotion } from '../hooks/use-reduced-motion';

export const billStatusLabel = (s: string) =>
  ({
    needs_confirmation: 'Needs confirmation',
    no_charge: 'No charge',
    partial: 'Partially paid',
    unpaid: 'Confirmed unpaid',
    due: 'Due today',
    upcoming: 'Upcoming',
    paid: 'Paid',
    waived: 'Waived',
    skipped: 'Skipped',
    failed: 'Failed',
  }[s] ?? s.replaceAll('_', ' '));
export const billDateLabel = (date: string) =>
  new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));

export function BillOccurrenceCard({
  bill,
  row,
  today,
  sourceName,
  categoryName,
  busy,
  onPay,
  onEdit,
  onHistory,
  onSnooze,
}: {
  bill: Bill;
  row: BillOccurrence;
  today: string;
  sourceName: string;
  categoryName?: string | undefined;
  busy: boolean;
  onPay: () => void;
  onEdit: () => void;
  onHistory: () => void;
  onSnooze: () => void;
}) {
  const [more, setMore] = useState(false),
    reduced = useReducedMotion();
  const days = calendarDaysBetween(today, row.dueOn);
  const timing =
    days === 0
      ? 'Today'
      : days === 1
      ? 'Tomorrow'
      : days < 0
      ? `${Math.abs(days)} days ago`
      : `In ${days} days`;
  const SourceIcon = row.config.source?.kind === 'card' ? CreditCard : Landmark;
  const Icon = bill.type === 'subscription' ? RefreshCw : ReceiptText;
  return (
    <motion.li
      className={`bill-row bill-collection status-${row.status}`}
      data-testid="bill-occurrence"
      data-due={row.dueOn}
      layout={!reduced}
      initial={{ opacity: 0, y: reduced ? 0 : 5 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.2 }}
    >
      <div className="bill-collection-top">
        <span className="bill-avatar" aria-hidden="true">
          <Icon size={22} />
        </span>
        <div className="bill-identity">
          <h3>{bill.name}</h3>
          <div className="bill-meta">
            <span>
              <SourceIcon size={14} aria-hidden="true" />
              {sourceName}
            </span>
            {categoryName && <span>{categoryName}</span>}
          </div>
        </div>
        <div className="bill-collection-money">
          <span>{row.config.variable ? 'Estimated collection' : 'Collection amount'}</span>
          <strong className="bill-money">
            {row.amountPence == null
              ? row.config.minPence != null && row.config.maxPence != null
                ? `${formatPence(row.config.minPence)}–${formatPence(row.config.maxPence)}`
                : 'Amount unknown'
              : formatPence(row.amountPence)}
          </strong>
        </div>
      </div>
      <div className="bill-collection-details">
        <time dateTime={row.dueOn}>
          <CalendarMark />
          {billDateLabel(row.dueOn)}
        </time>
        <span className="bill-timing">{timing}</span>
        <span className={`bill-status is-${row.status}`}>{billStatusLabel(row.status)}</span>
        {row.config.essential && <span className="bill-essential">Essential</span>}
      </div>
      {row.paidPence > 0 && (
        <p className="bill-receipt-note">
          Confirmed {formatPence(row.paidPence)}
          {row.remainingPence != null && row.remainingPence > 0
            ? ` · ${formatPence(row.remainingPence)} remaining`
            : ''}
        </p>
      )}
      <div className="bill-collection-actions">
        <AnimatedButton
          disabled={busy}
          variant={row.status === 'paid' ? 'outline' : 'default'}
          onClick={onPay}
        >
          {row.status === 'paid' ? 'Receipt / refund' : 'Record payment'}
        </AnimatedButton>
        <AnimatedButton variant="ghost" onClick={onHistory}>
          <History size={15} />
          History
        </AnimatedButton>
        <AnimatedButton
          variant="ghost"
          aria-expanded={more}
          aria-controls={`actions-${row.id}`}
          onClick={() => setMore(!more)}
        >
          More
          <ChevronDown className={more ? 'bill-chevron is-open' : 'bill-chevron'} size={15} />
        </AnimatedButton>
      </div>
      <AnimatePresence initial={false}>
        {more && (
          <motion.div
            id={`actions-${row.id}`}
            className="bill-more-actions"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.18 }}
          >
            <AnimatedButton variant="ghost" onClick={onEdit}>
              <Pencil size={15} />
              Edit occurrence
            </AnimatedButton>
            <AnimatedButton variant="ghost" disabled={busy} onClick={onSnooze}>
              <Clock3 size={15} />
              Snooze 7 days
            </AnimatedButton>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}
function CalendarMark() {
  return <span className="bill-date-dot" aria-hidden="true" />;
}
