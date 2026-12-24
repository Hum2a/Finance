import { auditListSchema, restoreRequestSchema, type AuditEvent } from '@finance/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { Download, ShieldCheck } from 'lucide-react';
import { Button } from '../components/ui/button';
import { ApiError, request } from '../sheet/api';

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

export function AuditPage() {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void load()
      .then((rows) => {
        if (!cancelled) setEvents(rows);
      })
      .catch((reason: unknown) => {
        if (!cancelled)
          setError(reason instanceof Error ? reason.message : 'Could not load the audit log');
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
      setEvents(await load());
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
                  <td colSpan={4}>No events yet.</td>
                </tr>
              ) : (
                events.map((row) => (
                  <tr key={row.id}>
                    <td>{when(row.createdAt)}</td>
                    <td>{LABELS[row.action]}</td>
                    <td>{[row.entity, row.entityId].filter(Boolean).join(' ')}</td>
                    <td>{row.detail ? JSON.stringify(row.detail) : ''}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

async function load(): Promise<AuditEvent[]> {
  return auditListSchema.parse(await request('/api/audit')).events;
}

function when(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}
