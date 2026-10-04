import { useRef, useState, type FormEvent } from 'react';
import { formatPence, type ActivityResponse } from '@finance/shared';
import { Dialog } from '../components/ui/dialog';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';
import { previewImport } from './csv';
import { saveEntries } from './api';
export function ImportForm({
  data,
  accountId,
  onClose,
  onSaved,
}: {
  data: ActivityResponse;
  accountId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [account, setAccount] = useState(accountId);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof previewImport> | null>(null);
  const [include, setInclude] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const ids = useRef<string[]>([]);
  function review() {
    try {
      const selected = data.accounts.find((item) => item.id === account);
      if (!selected) throw new Error('Choose an account first.');
      setPreview(previewImport(text, selected, data));
      ids.current = Array.from({ length: 200 }, () => crypto.randomUUID());
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read the CSV.');
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!preview || preview.some((row) => row.error)) return;
    const entries = preview.flatMap((row, index) =>
      row.entry && (include || !row.duplicate)
        ? [{ id: ids.current[index]!, entry: row.entry }]
        : []
    );
    if (!entries.length) {
      setError('There are no new payments to import.');
      return;
    }
    setPending(true);
    try {
      await saveEntries(entries);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import failed.');
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Import payment history"
      description="Preview and check every row before adding it. All rows save together."
      drawer
      testId="import-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <label>
          Import into account
          <select
            value={account}
            onChange={(event) => {
              setAccount(event.target.value);
              setPreview(null);
            }}
            required
          >
            <option value="">Choose an account</option>
            {data.accounts
              .filter((item) => !item.archivedAt)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              if (file.size > 1_000_000) {
                setError('Choose a CSV smaller than 1 MB.');
                return;
              }
              setText(await file.text());
              setPreview(null);
            }}
          />
        </label>
        <label>
          Or paste CSV
          <textarea
            rows={7}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setPreview(null);
            }}
            placeholder={'date,amount,type,note\n2026-09-01,250.00,deposit,September top-up'}
          />
        </label>
        <p className="hint">
          Dates use YYYY-MM-DD. Amounts are pounds. Types: deposit, withdrawal, interest, fee,
          adjustment, government_bonus (Lifetime ISA only). Bonuses can specify bonus_for_tax_year.
          Add optional isa_treatment: none, subscription, flexible_withdrawal,
          flexible_replacement. Linked transfers use the transfer form.
        </p>
        <Button type="button" variant="outline" onClick={review} disabled={pending}>
          Preview import
        </Button>
        {preview && (
          <>
            <div className="import-preview">
              <p>
                {preview.length} rows · {preview.filter((row) => row.duplicate).length} possible
                duplicates · {preview.filter((row) => row.error).length} errors
              </p>
              {preview.slice(0, 20).map((row) => (
                <p key={row.row} className={row.error ? 'form-error' : 'hint'}>
                  Row {row.row}:{' '}
                  {row.error ||
                    `${row.entry?.contributedOn} · ${formatPence(row.entry?.amountPence ?? 0)}${row.duplicate ? ' · duplicate' : ''}`}
                </p>
              ))}
            </div>
            {preview.some((row) => row.duplicate) && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={include}
                  onChange={(event) => setInclude(event.target.checked)}
                />
                Include matching payments as separate entries
              </label>
            )}
            <AnimatedButton type="submit" disabled={pending || preview.some((row) => !!row.error)}>
              {pending
                ? 'Importing…'
                : `Import ${preview.filter((row) => include || !row.duplicate).length} payments`}
            </AnimatedButton>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
