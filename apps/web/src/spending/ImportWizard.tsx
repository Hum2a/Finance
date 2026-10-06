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
  importAccountOptions,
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
import { NumberTicker } from '../components/magic-ui/number-ticker';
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
  { key: 'counterparty', label: 'Counterparty (description fallback)' },
  { key: 'details', label: 'Additional details (description fallback)' },
  { key: 'account', label: 'Account in export' },
  { key: 'bank', label: 'Bank in export' },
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
  const [sourceAccount, setSourceAccount] = useState('');
  const [includeExcluded, setIncludeExcluded] = useState(false);

  const sourceAccounts = useMemo(() => table && mapping ? importAccountOptions(table, mapping) : [], [table, mapping]);
  const selectedSourceAccount = sourceAccounts.length === 1 ? sourceAccounts[0]!.key : sourceAccounts.some((item) => item.key === sourceAccount) ? sourceAccount : '';
  const needsSourceAccount = sourceAccounts.length > 1 && !selectedSourceAccount;
  const mapped = useMemo(() => (table && mapping ? mapRows(table, mapping, {
    ...(sourceAccounts.length ? { sourceAccount: selectedSourceAccount } : {}),
    skipExcluded: source === 'emma_csv' && !includeExcluded,
  }) : null), [table, mapping, sourceAccounts.length, selectedSourceAccount, source, includeExcluded]);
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
    (item) => item.check === 'new' || (item.check === 'possible_duplicate' && forced.has(item.row.line)),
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
    setTable(null);
    setMapping(null);
    setFilename(null);
    if (/\.xlsx?$/i.test(file.name)) return setMessage('Save the Emma spreadsheet as CSV (UTF-8) in Excel, then choose that CSV file.');
    if (file.size > 10_000_000) return setMessage('That file is over 10 MB. Export a shorter date range.');
    let parsed: string[][];
    try {
      const text = await file.text();
      if (text.startsWith('PK\u0003\u0004')) return setMessage('This is an Excel workbook. Save it as CSV (UTF-8) first.');
      parsed = parseCsv(text);
    } catch (error) {
      return setMessage(error instanceof Error ? error.message : 'That file could not be read. Choose a CSV (UTF-8) export.');
    }
    if (parsed.length < 2) return setMessage('That file has no rows to import.');
    const headers = parsed[0]!;
    const detected = detectSource(headers);
    const matchingPreset = presets.data?.find((item) => (!detected || item.source === detected) && Object.values(item.mapping).every((column) => column == null || headers.includes(column)));
    const guessed = guessMapping(headers, detected);
    const nextMapping = matchingPreset ? { ...matchingPreset.mapping,
      counterparty: matchingPreset.mapping.counterparty ?? guessed.counterparty,
      details: matchingPreset.mapping.details ?? guessed.details,
      account: matchingPreset.mapping.account ?? guessed.account,
      bank: matchingPreset.mapping.bank ?? guessed.bank,
    } : guessed;
    setFilename(file.name);
    setTable(parsed);
    setSource(matchingPreset?.source ?? detected ?? 'monzo_csv');
    setMapping(nextMapping);
    setForced(new Set());
    setSourceAccount('');
    setIncludeExcluded(false);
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
          <span className="hint">Monzo or Emma CSV. For an Excel export, save as CSV (UTF-8) first. Only the rows you confirm are sent.</span>
        </span>
        <input disabled={run.isPending} type="file" accept=".csv,text/csv" data-testid="import-file" onChange={(event) => void choose(event.target.files?.[0])} />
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
                  <select disabled={run.isPending} value={source} data-testid="import-source" onChange={(event) => { setSource(event.target.value as Source); setForced(new Set()); }}>
                    <option value="monzo_csv">Monzo</option>
                    <option value="emma_csv">Emma</option>
                  </select>
                </label>
                <label>
                  Import into
                  <select disabled={run.isPending} value={accountId} data-testid="import-account" onChange={(event) => { setAccountId(event.target.value); setForced(new Set()); }}>
                    {accounts.map((row) => (
                      <option key={row.account.id} value={row.account.id}>
                        {row.provider.name} {row.account.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {sourceAccounts.length > 0 ? (
                <label>
                  Account from this file
                  <select disabled={run.isPending} value={selectedSourceAccount} onChange={(event) => { setSourceAccount(event.target.value); setForced(new Set()); }}>
                    {sourceAccounts.length > 1 ? <option value="">Choose an account to import</option> : null}
                    {sourceAccounts.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                  </select>
                  <span className="hint">Only this account’s rows will go into the destination above. Repeat for each account. This adds spending history; it does not update account balances or card debt.</span>
                </label>
              ) : null}
              {source === 'emma_csv' ? (
                <label className="check">
                  <input disabled={run.isPending} type="checkbox" checked={includeExcluded} onChange={(event) => { setIncludeExcluded(event.target.checked); setForced(new Set()); }} />
                  Include rows Emma categorised as Excluded
                </label>
              ) : null}
              <div className="mapping-grid">
                {FIELDS.map((field) => (
                  <label key={field.key}>
                    {field.label}
                    {field.required ? ' *' : ''}
                    <select
                      disabled={run.isPending}
                      value={mapping[field.key] ?? ''}
                      data-testid={`map-${field.key}`}
                      onChange={(event) => { setMapping({ ...mapping, [field.key]: event.target.value || null }); setForced(new Set()); }}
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
                <NumberTicker value={preview.length} /> rows read · <NumberTicker value={importable.length} /> to import ·{' '}
                {preview.filter((item) => item.check === 'same_reference').length} already imported ·{' '}
                {preview.filter((item) => item.check === 'possible_duplicate').length} possible duplicates ·{' '}
                {mapped?.errors.length ?? 0} errors
              </p>
              {needsSourceAccount ? <p role="status" className="hint">Choose an account from the file to see its preview.</p> : (
                <p className="hint">{mapped?.skipped.accounts ?? 0} rows from other accounts skipped · {mapped?.skipped.excluded ?? 0} Emma Excluded rows skipped</p>
              )}
              {existing.isError || categories.isError || rules.isError ? <p role="alert">Could not check existing transactions or categories. Try again before importing. <Button variant="outline" size="sm" onClick={() => { void existing.refetch(); void categories.refetch(); void rules.refetch(); }}>Retry</Button></p> : null}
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
                    {preview.slice(0, 200).map((item) => (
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
                                checked={forced.has(item.row.line)}
                                disabled={run.isPending}
                                onChange={(event) =>
                                  setForced((current) => {
                                    const next = new Set(current);
                                    if (event.target.checked) next.add(item.row.line);
                                    else next.delete(item.row.line);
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
                  disabled={run.isPending || importable.length === 0 || !accountId || needsSourceAccount || existing.isPending || existing.isError || categories.isPending || categories.isError || rules.isPending || rules.isError}
                  onClick={() => {
                    setMessage(null);
                    run.mutate();
                  }}
                >
                  <Upload size={16} /> {run.isPending ? 'Importing…' : `Import ${importable.length} transactions`}
                </AnimatedButton>
                <Button variant="ghost" disabled={run.isPending} onClick={() => setTable(null)}>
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
