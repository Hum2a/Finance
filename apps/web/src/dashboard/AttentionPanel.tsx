import { useQuery } from '@tanstack/react-query';
import { attentionResponseSchema } from '@finance/shared';
import { Link } from 'react-router-dom';
import { request } from '../sheet/api';

/** Unified attention centre (PRJ-2090): current reminders of every type,
 * bills awaiting confirmation and data-quality gaps (bill setup/duplicates,
 * card, payroll, planning), from /api/attention.
 * Renders nothing when there is nothing to act on. */
export function AttentionPanel() {
  const query = useQuery({
    queryKey: ['attention'],
    queryFn: async () =>
      attentionResponseSchema.parse(await request('/api/attention')),
  });
  if (query.isPending || query.isError) return null;
  const { items, counts } = query.data;
  if (items.length === 0) return null;
  const shown = items.slice(0, 8);
  return (
    <section className="panel" data-testid="attention-centre" aria-labelledby="attention-heading">
      <header className="panel-head">
        <div>
          <h2 id="attention-heading">Needs attention</h2>
          <p className="hint">
            {counts.total} item{counts.total === 1 ? '' : 's'}
            {counts.overdue > 0 ? `, ${counts.overdue} overdue` : ''}
            {counts.review > 0 ? `, ${counts.review} to review` : ''}.
          </p>
        </div>
      </header>
      <ul className="attention-list">
        {shown.map((item) => (
          <li key={item.key} data-urgency={item.urgency}>
            <Link to={item.path}>
              <strong>{item.title}</strong>
              <span className="hint"> {item.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
      {items.length > shown.length ? (
        <p className="hint">And {items.length - shown.length} more.</p>
      ) : null}
    </section>
  );
}
