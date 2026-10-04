import {
  ACTIVITY_LABELS,
  formatPence,
  type ActivityLedgerRow,
  type ActivityResponse,
  type Contribution,
} from '@finance/shared';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  Copy,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../components/ui/button';

export function ActivityLedger({
  groups,
  data,
  onEdit,
  onDelete,
  onRepeat,
  upcoming = false,
}: {
  groups: { date: string; rows: ActivityLedgerRow[] }[];
  data: ActivityResponse;
  onEdit: (entry: Contribution, paid?: boolean) => void;
  onDelete: (entry: Contribution) => void;
  onRepeat: (entry: Contribution) => void;
  upcoming?: boolean;
}) {
  const accountName = (id: string) => {
    const account = data.accounts.find((row) => row.id === id);
    const provider = data.providers.find((row) => row.id === account?.providerId);
    return `${provider?.name ?? 'Provider'} ${account?.name ?? 'Account'}`;
  };
  return (
    <div className="activity-date-groups" data-testid={upcoming ? 'upcoming-list' : 'payment-list'}>
      {groups.map((group) => (
        <section className="activity-date-group" key={group.date}>
          <h3 className="activity-date-heading">
            <time dateTime={group.date}>{displayDate(group.date)}</time>
            {upcoming && group.date < data.asOf && (
              <span className="status warn">Overdue plan</span>
            )}
          </h3>
          <div className="payment-list">
            {group.rows.map(({ id, entry, sent, received }) => {
              const transfer = !!entry.transferId;
              const title = transfer
                ? `${sent ? accountName(sent.accountId) : 'Missing source'} → ${received ? accountName(received.accountId) : 'Missing destination'}`
                : ACTIVITY_LABELS[entry.kind];
              const archived = [
                entry,
                ...(sent ? [sent] : []),
                ...(received ? [received] : []),
              ].some(
                (row) => data.accounts.find((account) => account.id === row.accountId)?.archivedAt
              );
              return (
                <article
                  key={id}
                  className={`payment-row ${entry.isPlanned ? 'payment-planned' : ''}`}
                  data-testid={transfer ? `transfer-${entry.transferId}` : `payment-${entry.id}`}
                >
                  <span className={`payment-icon ${entry.amountPence < 0 ? 'outgoing' : ''}`}>
                    {transfer ? (
                      <ArrowLeftRight size={17} />
                    ) : entry.amountPence > 0 ? (
                      <ArrowDownLeft size={17} />
                    ) : (
                      <ArrowUpRight size={17} />
                    )}
                  </span>
                  <div className="payment-main">
                    <strong>
                      {title}
                      {!transfer && (
                        <span className="payment-account"> · {accountName(entry.accountId)}</span>
                      )}
                    </strong>
                    <div className="payment-meta">
                      <time dateTime={entry.contributedOn}>{displayDate(entry.contributedOn)}</time>
                      <span>{entry.taxYear}</span>
                      {entry.kind === 'government_bonus' && entry.bonusForTaxYear && <span>Bonus for {entry.bonusForTaxYear}</span>}
                      {transfer && sent && received && (
                        <span>
                          Sent {sent.contributedOn} · received {received.contributedOn}
                        </span>
                      )}
                      {entry.isPlanned ? (
                        <span className="status">Planned</span>
                      ) : !entry.affectsBalance ? (
                        <span>History only</span>
                      ) : null}
                      {(received ?? entry).isaTreatment !== 'none' && (
                        <span>{(received ?? entry).isaTreatment.replaceAll('_', ' ')}</span>
                      )}
                    </div>
                    {entry.note && <p>{entry.note}</p>}
                  </div>
                  <strong
                    className={`payment-amount ${transfer ? '' : entry.amountPence < 0 ? 'down' : 'up'}`}
                  >
                    {transfer
                      ? formatPence(Math.abs(received?.amountPence ?? entry.amountPence))
                      : `${entry.amountPence > 0 ? '+' : ''}${formatPence(entry.amountPence)}`}
                  </strong>
                  <div className="payment-row-actions">
                    {entry.kind === 'card_payment' ? (
                      <Button variant="outline" asChild>
                        <Link to="/cards">Manage card</Link>
                      </Button>
                    ) : (
                      <>
                        {entry.isPlanned && (
                          <Button
                            variant="outline"
                            disabled={!!archived}
                            aria-label={`Mark as paid ${entry.transferId ?? entry.id}`}
                            onClick={() => onEdit(entry, true)}
                          >
                            <Check size={15} />
                            Mark as paid
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={!!archived}
                          aria-label={`Edit ${transfer ? 'transfer' : 'payment'} ${entry.transferId ?? entry.id}`}
                          onClick={() => onEdit(entry)}
                        >
                          <Pencil size={15} />
                        </Button>
                        {!transfer && (
                          <Button
                            variant="ghost"
                            size="icon"
                            disabled={!!archived}
                            aria-label={`Repeat payment ${entry.id}`}
                            onClick={() => onRepeat(entry)}
                          >
                            <Copy size={15} />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={!!archived}
                          aria-label={`Remove ${transfer ? 'transfer' : 'payment'} ${entry.transferId ?? entry.id}`}
                          onClick={() => onDelete(entry)}
                        >
                          <Trash2 size={15} />
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
function displayDate(date: string) {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Europe/London',
  }).format(new Date(`${date}T12:00:00Z`));
}
