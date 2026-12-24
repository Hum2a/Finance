import { AUDIT_ACTIONS, auditListSchema, restoreRequestSchema, type AuditEvent } from '@finance/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { Button } from '../components/ui/button';
import { ApiError, request } from '../sheet/api';

const PAGE_SIZE = 50;

const LABELS: Record<AuditEvent['action'], string> = {
  login: 'Login',
  otp_requested: 'OTP requested',
  bulk_update: 'Bulk update',
  delete: 'Delete',
  restore: 'Restore',
  notification_sent: 'Notification sent',
  rollover: 'Rollover',
  passkey_added: 'Passkey added',
  passkey_removed: 'Passkey removed',
  api_token_created: 'API token created',
  api_token_updated: 'API token updated',
  api_token_revoked: 'API token revoked',
  api_token_revealed: 'API token copied',
  api_token_rotated: 'API token rotated',
};

function formatDetail(detail: Record<string, unknown> | null): string {
  if (!detail) return '';
  const entries = Object.entries(detail).filter(([, v]) => v !== null && v !== undefined);
  if (entries.length === 0) return '';
  return entries.map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ');
}

export function AuditPage() {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [total, setTotal] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [actionFilter, setActionFilter] = useState<string>('');
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setEvents(null);
    setError(null);
    void load(0, actionFilter)
      .then((res) => {
        if (!cancelled) {
          setEvents(res.events);
          setTotal(res.total ?? res.events.length);
          setHasMore(Boolean(res.hasMore));
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled)
          setError(reason instanceof Error ? reason.message : 'Could not load the audit log');
      });
    return () => {
      cancelled = true;
    };
  }, [actionFilter]);

  async function loadMore() {
    if (!events || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await load(events.length, actionFilter);
      setEvents([...events, ...res.events]);
      setTotal(res.total ?? events.length + res.events.length);
      setHasMore(Boolean(res.hasMore));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load more events');
    } finally {
      setLoadingMore(false);
    }
  }

  async function restore(event: FormEvent) {
    event.preventDefault();
    setStatus(null);
    if (!confirm || !file) {
      setStatus('Choose a backup and confirm the replace.');
      return;
    }
    try {
      const parsed = restoreRequestSchema.safeParse({
        confirm: true,
        backup: JSON.parse(await file.text()) as unknown,
      });
      if (!parsed.success) {
        setStatus('That file is not a valid backup.');
        return;
      }
      const result = (await request('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify(parsed.data),
      })) as { accounts: number };
      setStatus(`Restored ${result.accounts} accounts.`);
      const res = await load(0, actionFilter);
      setEvents(res.events);
      setTotal(res.total ?? res.events.length);
      setHasMore(Boolean(res.hasMore));
    } catch (reason) {
      setStatus(reason instanceof ApiError ? reason.message : 'Restore failed.');
    }
  }

  return (
    <div className="sheet" data-testid="audit">
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">A RECORD YOU CAN RELY ON</p>
          <h1>
            Audit & backups<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">
            Your changes, recorded. Your savings data, always yours.
          </p>
        </div>
        <ShieldCheck size={28} className="heading-icon" />
      </header>
      <div className="audit-body">
        <div className="audit-actions">
          <Button variant="outline" asChild>
            <a href="/api/export/csv" data-testid="export-csv">
              <Download />
              Export CSV
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href="/api/backup" data-testid="export-json">
              <Download />
              Download backup
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href="/api/export/transactions.csv" data-testid="export-transactions-csv">
              <Download />
              Export transactions
            </a>
          </Button>
        </div>
        <form className="audit-restore" onSubmit={restore}>
          <label>
            Restore backup
            <input
              type="file"
              accept="application/json"
              data-testid="restore-file"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={confirm}
              data-testid="restore-confirm"
              onChange={(event) => setConfirm(event.target.checked)}
            />
            Replace all savings data
          </label>
          <button type="submit" data-testid="restore-submit">
            Restore
          </button>
          {status ? <p>{status}</p> : null}
        </form>
        <div className="audit-filters" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            Filter by action
            <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} aria-label="Filter audit events by action">
              <option value="">All actions</option>
              {AUDIT_ACTIONS.map((a) => (
                <option key={a} value={a}>{LABELS[a]}</option>
              ))}
            </select>
          </label>
          {events !== null ? <span className="hint">Showing {events.length} of {total}</span> : null}
        </div>
        {error ? <p className="form-error">{error}</p> : null}
        <div className="audit-table-wrap">
          <table className="audit" data-testid="audit-log">
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                <th>Subject</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {events == null ? (
                <tr>
                  <td colSpan={4}>Loading…</td>
                </tr>
              ) : events.length === 0 ? (
                <tr>
                  <td colSpan={4}>No events match.</td>
                </tr>
              ) : (
                events.map((row) => (
                  <tr key={row.id}>
                    <td>{when(row.createdAt)}</td>
                    <td>{LABELS[row.action]}</td>
                    <td>{[row.entity, row.entityId].filter(Boolean).join(' ')}</td>
                    <td>{formatDetail(row.detail)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {hasMore ? (
          <div style={{ marginTop: '0.75rem' }}>
            <Button variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>
              {loadingMore ? 'Loading…' : 'Load more'}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

async function load(offset = 0, action = '') {
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (action) params.set('action', action);
  return auditListSchema.parse(await request(`/api/audit?${params.toString()}`));
}

function when(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}
