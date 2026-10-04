import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IMPORT_BATCH_SIZE,
  categoriseByRules,
  categoryFromSource,
  checkDuplicates,
  columnMappingSchema,
  detectSource,
  formatPence,
  guessMapping,
  mapRows,
  parseCsv,
  type AccountOverviewRow,
  type ColumnMapping,
  type DuplicateCheck,
} from '@finance/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { FileUp, Save, Upload } from 'lucide-react';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';
import { ApiError } from '../sheet/api';
import { SPENDING_KEYS, loadCategories, loadPresets, loadRules, loadTransactions, savePreset, sendImport } from './api';

const FIELDS: { key: keyof ColumnMapping; label: string; required?: boolean }[] = [
  { key: 'date', label: 'Date', required: true },
  { key: 'amount', label: 'Amount (signed)' },
  { key: 'moneyIn', label: 'Money in' },
  { key: 'moneyOut', label: 'Money out' },
  { key: 'description', label: 'Description', required: true },
  { key: 'merchant', label: 'Merchant' },
  { key: 'category', label: 'Category' },
  { key: 'reference', label: 'Reference / ID' },
  { key: 'currency', label: 'Currency' },
];

type Source = 'monzo_csv' | 'emma_csv';

export function ImportWizard({ accounts, onDone }: { accounts: readonly AccountOverviewRow[]; onDone: (message: string) => void }) {
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: SPENDING_KEYS.categories, queryFn: loadCategories });
  const rules = useQuery({ queryKey: SPENDING_KEYS.rules, queryFn: loadRules });
  const presets = useQuery({ queryKey: SPENDING_KEYS.presets, queryFn: loadPresets });
  const [filename, setFilename] = useState<string | null>(null);
  const [table, setTable] = useState<string[][] | null>(null);
  const [source, setSource] = useState<Source>('monzo_csv');
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const currentAccounts = accounts.filter((row) => row.account.type === 'current_account');
  const [accountId, setAccountId] = useState(currentAccounts[0]?.account.id ?? accounts[0]?.account.id ?? '');
  const [forced, setForced] = useState<Set<number>>(new Set());
  const [presetName, setPresetName] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const mapped = useMemo(() => (table && mapping ? mapRows(table, mapping) : null), [table, mapping]);
  const dates = mapped?.rows.map((row) => row.postedOn).sort() ?? [];
  const existing = useQuery({
    queryKey: ['transactions', 'import-check', accountId, dates[0], dates.at(-1)],
    enabled: Boolean(accountId && dates.length),
    queryFn: () => loadTransactions({ account: accountId, from: dates[0]!, to: dates.at(-1)! }),
  });
  const checks: DuplicateCheck[] = useMemo(
    () => (mapped && existing.data ? checkDuplicates(mapped.rows, existing.data, accountId, source) : []),
    [mapped, existing.data, accountId, source],
  );
  const preview = (mapped?.rows ?? []).map((row, index) => {
    const categoryId =
      categoriseByRules(row, rules.data ?? []) ?? categoryFromSource(row.sourceCategory, categories.data ?? []);
    return { row, categoryId, check: checks[index] ?? 'new' };
  });
  const importable = preview.filter(
    (item, index) => item.check === 'new' || (item.check === 'possible_duplicate' && forced.has(index)),
  );

  const run = useMutation({
    mutationFn: async () => {
      let importId: string | null = null;
      let imported = 0;
      let duplicates = 0;
      for (let start = 0; start < importable.length; start += IMPORT_BATCH_SIZE) {
        const batch = importable.slice(start, start + IMPORT_BATCH_SIZE);
        const result = await sendImport({
          importId,
          accountId,
          source,
          filename: filename ?? 'import.csv',
          rowCount: mapped?.rows.length ?? 0,
          rows: batch.map((item) => ({
            postedOn: item.row.postedOn,
            amountPence: item.row.amountPence,
            description: item.row.description,
            merchant: item.row.merchant,
            categoryId: item.categoryId,
            externalRef: item.row.externalRef,
            force: item.check === 'possible_duplicate',
          })),
        });
        importId = result.importId;
        imported += result.imported;
        duplicates += result.duplicates;
      }
      return { imported, duplicates };
    },
    onSuccess: async ({ imported, duplicates }) => {
      await Promise.all(['transactions', 'bills'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
      onDone(`Imported ${imported} transactions${duplicates ? `, skipped ${duplicates} already imported` : ''}.`);
      setTable(null);
      setMapping(null);
      setFilename(null);
      setForced(new Set());
    },
    onError: (error) => setMessage(error instanceof ApiError ? error.message : 'The import failed. Nothing more was saved.'),
  });

  const preset = useMutation({
    mutationFn: () => savePreset({ name: presetName.trim(), source, mapping: columnMappingSchema.parse(mapping) }),
    onSuccess: async () => {
      setMessage(`Saved the "${presetName.trim()}" mapping.`);
      await queryClient.invalidateQueries({ queryKey: SPENDING_KEYS.presets });
    },
  });

  async function choose(file: File | undefined) {
    setMessage(null);
    if (!file) return;
    if (file.size > 10_000_000) return setMessage('That file is over 10 MB. Export a shorter date range.');
    const parsed = parseCsv(await file.text());
    if (parsed.length < 2) return setMessage('That file has no rows to import.');
    const headers = parsed[0]!;
    const detected = detectSource(headers);
    const matchingPreset = presets.data?.find((item) => Object.values(item.mapping).every((column) => column == null || headers.includes(column)));
    setFilename(file.name);
    setTable(parsed);
    setSource(matchingPreset?.source ?? detected ?? 'monzo_csv');
    setMapping(matchingPreset?.mapping ?? guessMapping(headers, detected));
    setForced(new Set());
    if (matchingPreset) setMessage(`Using your "${matchingPreset.name}" mapping.`);
    else if (!detected) setMessage('This file was not recognised as Monzo or Emma. Check the mapping below.');
  }

  if (accounts.length === 0)
    return <p className="hint">Add your current account on the Accounts page first, then import its transactions.</p>;

  return (
    <div className="import-wizard" data-testid="import-wizard">
      <label className="import-drop">
        <FileUp size={22} aria-hidden="true" />
        <span>
          <strong>{filename ?? 'Choose a CSV export'}</strong>
          <span className="hint">Monzo or Emma. Parsed on this device; only the rows you confirm are sent.</span>
        </span>
        <input type="file" accept=".csv,text/csv" data-testid="import-file" onChange={(event) => void choose(event.target.files?.[0])} />
      </label>
      {message ? (
        <p role="status" className="hint">
          {message}
        </p>
      ) : null}
      <AnimatePresence>
        {table && mapping ? (
          <motion.div className="import-steps" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <section className="panel" aria-labelledby="mapping-heading">
              <h2 id="mapping-heading">1. Check the columns</h2>
              <div className="form-pair">
                <label>
                  Exported from
                  <select value={source} data-testid="import-source" onChange={(event) => setSource(event.target.value as Source)}>
                    <option value="monzo_csv">Monzo</option>
                    <option value="emma_csv">Emma</option>
                  </select>
                </label>
                <label>
                  Import into
                  <select value={accountId} data-testid="import-account" onChange={(event) => setAccountId(event.target.value)}>
                    {accounts.map((row) => (
                      <option key={row.account.id} value={row.account.id}>
                        {row.provider.name} {row.account.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="mapping-grid">
                {FIELDS.map((field) => (
                  <label key={field.key}>
                    {field.label}
                    {field.required ? ' *' : ''}
                    <select
                      value={mapping[field.key] ?? ''}
                      data-testid={`map-${field.key}`}
                      onChange={(event) => setMapping({ ...mapping, [field.key]: event.target.value || null })}
                    >
                      <option value="">Not in this file</option>
                      {table[0]!.map((header) => (
                        <option key={header} value={header}>
                          {header}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <div className="form-actions">
                <input
                  aria-label="Preset name"
                  placeholder="Save mapping as…"
                  value={presetName}
                  onChange={(event) => setPresetName(event.target.value)}
                />
                <Button variant="outline" size="sm" disabled={!presetName.trim() || preset.isPending} onClick={() => preset.mutate()}>
                  <Save size={14} /> Save mapping
                </Button>
              </div>
            </section>
            <section className="panel" aria-labelledby="preview-heading" data-testid="import-preview">
              <h2 id="preview-heading">2. Review</h2>
              <p className="hint">
                {preview.length} rows read · {importable.length} to import ·{' '}
                {preview.filter((item) => item.check === 'same_reference').length} already imported ·{' '}
                {preview.filter((item) => item.check === 'possible_duplicate').length} possible duplicates ·{' '}
                {mapped?.errors.length ?? 0} errors
              </p>
              {mapped && mapped.errors.length > 0 ? (
                <ul className="import-errors" data-testid="import-errors">
                  {mapped.errors.slice(0, 20).map((error) => (
                    <li key={`${error.line}-${error.message}`}>
                      Line {error.line}: {error.message}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="audit-table-wrap">
                <table className="interest-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Description</th>
                      <th>Category</th>
                      <th className="num">Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.slice(0, 200).map((item, index) => (
                      <tr key={`${item.row.line}`} data-check={item.check}>
                        <td>{item.row.postedOn}</td>
                        <td>
                          <strong>{item.row.merchant ?? item.row.description}</strong>
                          {item.row.merchant ? <span className="hint">{item.row.description}</span> : null}
                        </td>
                        <td>{categories.data?.find((category) => category.id === item.categoryId)?.name ?? 'Uncategorised'}</td>
                        <td className="num">{formatPence(item.row.amountPence)}</td>
                        <td>
                          {item.check === 'new' ? (
                            'New'
                          ) : item.check === 'same_reference' ? (
                            <span className="hint">Already imported</span>
                          ) : (
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={forced.has(index)}
                                onChange={(event) =>
                                  setForced((current) => {
                                    const next = new Set(current);
                                    if (event.target.checked) next.add(index);
                                    else next.delete(index);
                                    return next;
                                  })
                                }
                              />
                              <span className="warn">Possible duplicate: import anyway</span>
                            </label>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.length > 200 ? <p className="hint">Showing the first 200 rows.</p> : null}
              <div className="form-actions">
                <AnimatedButton
                  data-testid="import-confirm"
                  disabled={run.isPending || importable.length === 0 || !accountId || existing.isPending}
                  onClick={() => {
                    setMessage(null);
                    run.mutate();
                  }}
                >
                  <Upload size={16} /> {run.isPending ? 'Importing…' : `Import ${importable.length} transactions`}
                </AnimatedButton>
                <Button variant="ghost" onClick={() => setTable(null)}>
                  Cancel
                </Button>
              </div>
            </section>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
