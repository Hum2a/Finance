import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  adjacentTaxYear,
  annualSalaryPence,
  EXPENSE_CATEGORIES,
  formatPence,
  incomePreferencesSchema,
  londonDate,
  monthlySalaryPence,
  parsePoundsToPence,
  ukTaxYear,
  type IncomeResponse,
} from '@finance/shared';
import { motion } from 'motion/react';
import {
  BriefcaseBusiness,
  CalendarDays,
  FileText,
  Plus,
  ReceiptText,
  Users,
} from 'lucide-react';
import { AnimatedButton } from '../components/animate-ui/button';
import { AnimatedTabs, TabPanel } from '../components/animate-ui/tabs';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { UnitField } from '../components/ui/UnitField';
import { request } from '../sheet/api';
import { INCOME_KEY, loadIncome } from './api';
import { IncomeDialog, type IncomeEditor } from './IncomeDialog';
import { TaxPot } from './TaxPotCard';
import { PayrollWorkspace } from './PayrollWorkspace';
import './income.css';

const tabs = [
  { value: 'invoices', label: 'Invoices' },
  { value: 'expenses', label: 'Expenses' },
  { value: 'clients', label: 'Clients' },
  { value: 'payments', label: 'Tax payments' },
];
export function IncomePage() {
  const [year, setYear] = useState(ukTaxYear(londonDate()));
  const [tab, setTab] = useState('invoices'),
    [filter, setFilter] = useState('all'),
    [search, setSearch] = useState('');
  const [editor, setEditor] = useState<IncomeEditor | null>(null),
    [status, setStatus] = useState<string | null>(null);
  const [remove, setRemove] = useState<{ path: string; title: string } | null>(
    null
  );
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...INCOME_KEY, year],
    queryFn: () => loadIncome(year),
    retry: false,
  });
  async function refresh() {
    await Promise.all(
      ['income', 'psa', 'notification-settings', 'reports'].map((key) =>
        client.invalidateQueries({ queryKey: [key] })
      )
    );
    setStatus('Saved. Your estimate has been updated.');
  }
  const erase = useMutation({
    mutationFn: (path: string) => request(path, { method: 'DELETE' }),
    onSuccess: async () => {
      await refresh();
      setRemove(null);
    },
  });
  const years = Array.from(
    { length: Number(ukTaxYear(londonDate()).slice(0, 4)) - 2024 + 2 },
    (_, i) => adjacentTaxYear('2024/25', i)
  ).reverse();
  if (query.isPending)
    return (
      <div className="income-page" aria-busy="true">
        <h1>Income & tax</h1>
        <div className="income-summary-grid">
          {[1, 2, 3, 4].map((i) => (
            <div className="panel income-skeleton" key={i} />
          ))}
        </div>
        <p role="status">Loading your income…</p>
      </div>
    );
  if (query.isError)
    return (
      <section className="income-page panel">
        <h1>Income & tax</h1>
        <p role="alert">{query.error.message}</p>
        <Button onClick={() => void query.refetch()}>Retry</Button>
      </section>
    );
  const data = query.data,
    summary = data.summary;
  const clientName = (id: string) =>
    data.clients.find((c) => c.id === id)?.name ?? 'Archived client';
  const invoices = data.invoices
    .filter(
      (r) =>
        ukTaxYear(r.paidOn ?? r.issuedOn) === year &&
        (filter === 'all' ||
          (filter === 'overdue'
            ? r.status === 'sent' && r.dueOn < data.asOf
            : r.status === filter)) &&
        `${r.number} ${r.notes ?? ''} ${clientName(r.clientId)}`
          .toLowerCase()
          .includes(search.toLowerCase())
    )
    .sort(
      (a, b) =>
        b.issuedOn.localeCompare(a.issuedOn) || a.number.localeCompare(b.number)
    );
  const expenses = data.expenses
    .filter((r) => ukTaxYear(r.spentOn) === year)
    .sort((a, b) => b.spentOn.localeCompare(a.spentOn));
  const payments = data.taxPayments
    .filter((r) => r.taxYear === year)
    .sort((a, b) => b.paidOn.localeCompare(a.paidOn));
  const deadlines = summary.deadlines.filter(
    (d) => d.dueOn >= data.asOf || d.outstandingPence > 0
  );
  return (
    <motion.div
      className="income-page"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      data-testid="income-page"
    >
      <header className="income-header">
        <div>
          <p className="eyebrow">
            <BriefcaseBusiness size={16} /> Your work & income
          </p>
          <h1>Income & tax</h1>
          <p className="hint">
            Know what you’ve earned. Keep the tax money ready.
          </p>
        </div>
        <label>
          Tax year
          <select
            aria-label="Income tax year"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          >
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
      </header>
      <p className="income-estimate-note">
        Estimates, not tax advice · cash basis · England, Wales & Northern
        Ireland{summary.rulesAssumed ? ' · future rates assumed' : ''}.
      </p>
      {status && (
        <div className="income-toast" role="status">
          {status}
          <Button
            variant="ghost"
            aria-label="Dismiss saved message"
            onClick={() => setStatus(null)}
          >
            ×
          </Button>
        </div>
      )}
      <PayrollWorkspace data={data} onSaved={refresh} onEditInvoice={(id) => setEditor({ kind: 'invoice', id })} />
      <div className="income-summary-grid" aria-label="Tax year summary">
        {[
          ['Self-employed income', summary.incomePence],
          ['Allowable expenses', summary.expensesPence],
          ['Profit', summary.profitPence],
          ['Employment salary', summary.salaryGrossPence ?? 0],
          ['Estimated liability', summary.totalPence],
        ].map(([label, amount]) => (
          <section className="panel income-stat" key={String(label)}>
            <span className="hint">{label}</span>
            <strong
              data-testid={
                label === 'Profit'
                  ? 'income-profit'
                  : label === 'Employment salary'
                  ? 'income-salary'
                  : label === 'Estimated liability'
                  ? 'income-liability'
                  : undefined
              }
            >
              {label === 'Employment salary' && summary.salaryIncomplete && summary.salaryGrossPence == null ? 'Gross pay unknown' : <MoneyTicker pence={Number(amount)} />}
            </strong>
          </section>
        ))}
      </div>
      <div className="income-tax-grid">
        <section className="panel income-breakdown">
          <div className="income-section-head">
            <h2>
              <FileText size={19} /> {year} estimate
            </h2>
            <Button
              variant="ghost"
              onClick={() => setEditor({ kind: 'payment' })}
            >
              Record tax payment
            </Button>
          </div>
          <dl>
            {[
              ['Employment salary', summary.salaryGrossPence ?? 0],
              ['PAYE already deducted', summary.salaryPayePence ?? 0],
              ['Income tax', summary.incomeTaxPence],
              ['Class 4 NI', summary.class4Pence],
              ['Savings income tax', summary.savingsTaxPence],
              ['Total estimated tax & NI', summary.totalPence],
              ['Already paid to HMRC', summary.alreadyPaidPence],
              ['Still due', summary.stillDuePence],
            ].map(([label, amount]) => (
              <div key={String(label)}>
                <dt>{label}</dt>
                <dd>{summary.salaryIncomplete && (label === 'Employment salary' && summary.salaryGrossPence == null || label === 'PAYE already deducted' && summary.salaryPayePence == null) ? 'Not yet recorded' : formatPence(Number(amount))}</dd>
              </div>
            ))}
          </dl>
          <p className="hint">
            Personal allowance {formatPence(summary.personalAllowancePence)}.
            Posted taxable savings interest{' '}
            {formatPence(summary.savingsInterestPence)}. Class 2 is no longer
            compulsory.
          </p>
          {summary.creditPence > 0 && (
            <p className="income-positive">
              {formatPence(summary.creditPence)} paid above this estimate.
              Confirm any credit with HMRC.
            </p>
          )}
          {!summary.previousLiabilityKnown && (
            <p className="income-warning">
              Previous year’s bill is unknown. Add it below to calculate
              payments on account reliably.
            </p>
          )}
        </section>
        <TaxPot summary={summary} />
      </div>
      <section className="panel income-ledger">
        <AnimatedTabs
          value={tab}
          onChange={setTab}
          items={tabs}
          label="Business records"
        >
          <TabPanel value="invoices">
            <div className="income-section-head">
              <h2>Invoices</h2>
              <AnimatedButton
                onClick={() =>
                  setEditor({
                    kind: data.clients.some((c) => !c.archivedAt)
                      ? 'invoice'
                      : 'client',
                  })
                }
              >
                <Plus size={16} />{' '}
                {data.clients.some((c) => !c.archivedAt)
                  ? 'Add invoice'
                  : 'Add your first client'}
              </AnimatedButton>
            </div>
            <div className="income-filters">
              <label>
                Status
                <select
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  {['all', 'draft', 'sent', 'paid', 'void', 'overdue'].map(
                    (s) => (
                      <option key={s}>{s}</option>
                    )
                  )}
                </select>
              </label>
              <label>
                Search
                <input
                  placeholder="Invoice, client or note"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            </div>
            <p className="hint">
              Paid invoices belong to their payment tax year; unpaid invoices
              use their issue tax year. To find old unpaid invoices, select
              their issue year.
            </p>
            {invoices.length === 0 ? (
              <Empty
                icon="invoice"
                text="No invoices match this view. Add a client, then record your first invoice."
              />
            ) : (
              <ul className="income-records">
                {invoices.map((r) => (
                  <li key={r.id} data-testid={`invoice-${r.id}`}>
                    <div className="income-record-title">
                      <strong>
                        {r.number} · {clientName(r.clientId)}
                      </strong>
                      <span
                        className={`income-status income-status-${r.status}`}
                      >
                        {r.status === 'sent' && r.dueOn < data.asOf
                          ? 'overdue'
                          : r.status}
                      </span>
                      <p className="hint">
                        Issued {r.issuedOn} ·{' '}
                        {r.paidOn ? `Paid ${r.paidOn}` : `Due ${r.dueOn}`}
                      </p>
                      {r.notes && <p className="hint">{r.notes}</p>}
                    </div>
                    <div className="income-record-controls">
                      <strong>{formatPence(r.amountPence)}</strong>
                      <div className="income-actions">
                        {r.status === 'sent' && (
                          <Button
                            onClick={() =>
                              setEditor({ kind: 'paid', id: r.id })
                            }
                          >
                            Mark as paid
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          onClick={() =>
                            setEditor({ kind: 'invoice', id: r.id })
                          }
                        >
                          Edit
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </TabPanel>
          <TabPanel value="expenses">
            <div className="income-section-head">
              <h2>Allowable expenses</h2>
              <AnimatedButton onClick={() => setEditor({ kind: 'expense' })}>
                <Plus size={16} /> Add expense
              </AnimatedButton>
            </div>
            {expenses.length === 0 ? (
              <Empty
                icon="expense"
                text="Record business costs to keep your profit estimate accurate."
              />
            ) : (
              <ul className="income-records">
                {expenses.map((r) => (
                  <li key={r.id}>
                    <div>
                      <strong>{r.description}</strong>
                      <p className="hint">
                        {r.spentOn} · {EXPENSE_CATEGORIES[r.category]}
                      </p>
                    </div>
                    <div className="income-record-controls">
                      <strong>{formatPence(r.amountPence)}</strong>
                      <div className="income-actions">
                        <Button
                          variant="ghost"
                          onClick={() =>
                            setEditor({ kind: 'expense', id: r.id })
                          }
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            setRemove({
                              path: `/api/business-expenses/${r.id}`,
                              title: 'Delete this expense?',
                            })
                          }
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </TabPanel>
          <TabPanel value="clients">
            <div className="income-section-head">
              <h2>Clients</h2>
              <AnimatedButton onClick={() => setEditor({ kind: 'client' })}>
                <Plus size={16} /> Add client
              </AnimatedButton>
            </div>
            {data.clients.length === 0 ? (
              <Empty
                icon="client"
                text="Start with a client. Their invoices will stay together here."
              />
            ) : (
              <ul className="income-records">
                {data.clients.map((r) => (
                  <li key={r.id}>
                    <div>
                      <strong>
                        {r.name}
                        {r.archivedAt ? ' · archived' : ''}
                      </strong>
                      <p className="hint">{r.notes}</p>
                    </div>
                    <div className="income-actions">
                      <Button
                        variant="ghost"
                        onClick={() => setEditor({ kind: 'client', id: r.id })}
                      >
                        Edit
                      </Button>
                      {!r.archivedAt && (
                        <Button
                          variant="ghost"
                          onClick={() =>
                            setRemove({
                              path: `/api/clients/${r.id}`,
                              title: 'Archive this client?',
                            })
                          }
                        >
                          Archive
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </TabPanel>
          <TabPanel value="payments">
            <div className="income-section-head">
              <h2>Payments to HMRC</h2>
              <AnimatedButton onClick={() => setEditor({ kind: 'payment' })}>
                Record tax payment
              </AnimatedButton>
            </div>
            {payments.length === 0 ? (
              <Empty
                icon="invoice"
                text="Record payments against the tax year they settle. They reduce your outstanding estimate."
              />
            ) : (
              <ul className="income-records">
                {payments.map((r) => (
                  <li key={r.id}>
                    <div>
                      <strong>{r.kind.replaceAll('_', ' ')}</strong>
                      <p className="hint">
                        Paid {r.paidOn} · liability {r.taxYear}
                      </p>
                    </div>
                    <div className="income-record-controls">
                      <strong>{formatPence(r.amountPence)}</strong>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setRemove({
                            path: `/api/tax-payments/${r.id}`,
                            title: 'Delete this tax payment record?',
                          })
                        }
                      >
                        Delete record
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </TabPanel>
        </AnimatedTabs>
      </section>
      <div className="income-tax-grid">
        <section className="panel income-timeline">
          <h2>
            <CalendarDays size={19} /> Payment & filing dates
          </h2>
          <p className="hint">
            Dates use London time. Payment amounts are estimates; filing and MTD
            dates are reminders to check HMRC.
          </p>
          {deadlines.length === 0 ? (
            <p className="hint">
              Add income or an earlier HMRC bill to see payment dates.
            </p>
          ) : (
            <ol>
              {deadlines.map((d) => (
                <li key={d.key}>
                  <time dateTime={d.dueOn}>{d.dueOn}</time>
                  <div>
                    <strong>{d.title}</strong>
                    <p className="hint">
                      {d.kind === 'filing' || d.kind === 'mtd'
                        ? 'Submit through HMRC or compatible software'
                        : `${formatPence(d.outstandingPence)} outstanding${
                            d.paidPence
                              ? ` · ${formatPence(d.paidPence)} paid`
                              : ''
                          }`}
                      {d.estimated ? ' · estimated' : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <p className="hint">
            MTD{' '}
            {summary.mtdRequired
              ? `threshold exceeded using ${
                  summary.mtdBaseTaxYear
                } gross income (${formatPence(
                  summary.mtdQualifyingIncomePence ?? 0
                )}).`
              : summary.mtdQualifyingIncomePence == null
              ? `status unknown: enter ${summary.mtdBaseTaxYear} qualifying income below.`
              : `threshold not exceeded using ${summary.mtdBaseTaxYear} income. Check continuing obligations with HMRC.`}
          </p>
        </section>
        <IncomePreferences
          key={`${year}:${JSON.stringify(data.preferences)}`}
          data={data}
          onSaved={refresh}
        />
      </div>
      <details className="panel income-assumptions">
        <summary>How this estimate works</summary>
        <ul>
          {summary.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
        <a
          href="https://www.gov.uk/self-assessment-tax-returns"
          target="_blank"
          rel="noreferrer"
        >
          Check Self Assessment on GOV.UK
        </a>
      </details>
      {editor && (
        <IncomeDialog
          key={`${editor.kind}:${editor.id}`}
          editor={editor}
          data={data}
          onClose={() => setEditor(null)}
          onSaved={refresh}
        />
      )}
      {remove && (
        <Dialog
          open
          title={remove.title}
          description="This changes your business records and tax estimate. Invoice history remains when a client is archived."
          onClose={() => setRemove(null)}
        >
          <div className="income-actions">
            <Button variant="ghost" onClick={() => setRemove(null)}>
              Cancel
            </Button>
            <Button
              disabled={erase.isPending}
              onClick={() => erase.mutate(remove.path)}
            >
              {erase.isPending ? 'Saving…' : 'Confirm'}
            </Button>
          </div>
          {erase.isError && <p role="alert">{erase.error.message}</p>}
        </Dialog>
      )}
    </motion.div>
  );
}
function Empty({
  text,
  icon,
}: {
  text: string;
  icon: 'client' | 'invoice' | 'expense';
}) {
  const Icon =
    icon === 'client' ? Users : icon === 'expense' ? ReceiptText : FileText;
  return (
    <div className="income-empty">
      <Icon size={30} />
      <p>{text}</p>
    </div>
  );
}
function IncomePreferences({
  data,
  onSaved,
}: {
  data: IncomeResponse;
  onSaved: () => Promise<void>;
}) {
  const previous = adjacentTaxYear(data.summary.taxYear, -1),
    base = data.summary.mtdBaseTaxYear,
    year = data.summary.taxYear;
  const savedEntry = data.preferences.salaryEntryByYear[year] ?? 'annual';
  const [entry, setEntry] = useState<'monthly' | 'annual'>(
    savedEntry === 'monthly' ? 'monthly' : 'annual'
  );
  const [manualSalaryEdited, setManualSalaryEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pounds = (value: number | null | undefined) =>
    value == null
      ? ''
      : `${Math.trunc(value / 100)}.${String(Math.abs(value) % 100).padStart(2, '0')}`;
  const asEntered = (annual: number | null | undefined, mode: 'monthly' | 'annual') =>
    annual == null ? '' : pounds(mode === 'monthly' ? monthlySalaryPence(annual) : annual);
  const [grossText, setGrossText] = useState(() =>
    asEntered(data.preferences.salaryGrossPenceByYear[year], savedEntry === 'monthly' ? 'monthly' : 'annual')
  );
  const [payeText, setPayeText] = useState(() =>
    asEntered(data.preferences.salaryPayePenceByYear[year], savedEntry === 'monthly' ? 'monthly' : 'annual')
  );
  const save = useMutation({
    mutationFn: (body: unknown) =>
      request('/api/settings', { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: onSaved,
  });
  function chooseEntry(next: 'monthly' | 'annual') {
    if (next === entry) return;
    const convert = (text: string) => {
      const parsed = parsePoundsToPence(text.trim());
      if (parsed == null || parsed < 0) return text;
      const annual = annualSalaryPence(entry, parsed);
      return pounds(next === 'monthly' ? monthlySalaryPence(annual) : annual);
    };
    setGrossText(convert(grossText));
    setPayeText(convert(payeText));
    setEntry(next); setManualSalaryEdited(true);
  }
  const grossPence = parsePoundsToPence(grossText.trim());
  const payePence = parsePoundsToPence(payeText.trim());
  const yearlyGross =
    grossPence == null || grossPence < 0 ? null : annualSalaryPence(entry, grossPence);
  const yearlyPaye =
    payePence == null || payePence < 0 ? null : annualSalaryPence(entry, payePence);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const amount = (field: string) => {
      const text = String(form.get(field) ?? '').trim();
      if (!text) return null;
      const parsed = parsePoundsToPence(text);
      if (parsed == null || parsed < 0)
        throw new Error(
          'Enter a valid non-negative amount, or leave it blank if unknown.'
        );
      return parsed;
    };
    const salaryAmount = (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return null;
      const parsed = parsePoundsToPence(trimmed);
      if (parsed == null || parsed < 0)
        throw new Error(
          'Enter a valid non-negative amount, or leave it blank if unknown.'
        );
      return parsed;
    };
    try {
      const gross = salaryAmount(grossText);
      const paye = salaryAmount(payeText);
      const body = incomePreferencesSchema.parse({
        taxPotAccountId: form.get('account') || null,
        previousYearLiabilityPenceByYear: { [previous]: amount('previous') },
        taxCollectedAtSourcePenceByYear: {
          [previous]: amount('source'),
          [year]: amount('currentSource'),
        },
        mtdQualifyingIncomePenceByYear: { [base]: amount('qualifying') },
        salaryGrossPenceByYear: {
          [year]: gross == null ? null : annualSalaryPence(entry, gross),
        },
        salaryPayePenceByYear: {
          [year]: paye == null ? null : annualSalaryPence(entry, paye),
        },
        salaryEntryByYear: { [year]: gross == null ? null : entry },
        salaryRecordModeByYear: { [year]: manualSalaryEdited ? 'annual' : (data.preferences.salaryRecordModeByYear[year] ?? (data.preferences.salaryGrossPenceByYear[year] != null ? 'annual' : 'records')) },
      });
      await save.mutateAsync(body);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save.');
    }
  }
  return (
    <section className="panel income-preferences">
      <h2>Tax pot & earlier returns</h2>
      <form className="income-form" onSubmit={submit}>
        <details className="income-legacy-salary"><summary>Yearly salary total (alternative to payment records)</summary><div className="income-form">
        <fieldset className="income-period">
          <legend>Salary for {year}</legend>
          <Button
            type="button"
            variant={entry === 'monthly' ? 'default' : 'outline'}
            aria-pressed={entry === 'monthly'}
            onClick={() => chooseEntry('monthly')}
          >
            Monthly
          </Button>
          <Button
            type="button"
            variant={entry === 'annual' ? 'default' : 'outline'}
            aria-pressed={entry === 'annual'}
            onClick={() => chooseEntry('annual')}
          >
            Yearly
          </Button>
        </fieldset>
        <label>
          Gross pay
          <UnitField
            unit="£"
            name="salary"
            data-testid="salary-gross"
            value={grossText}
            onChange={(value) => { setGrossText(value); setManualSalaryEdited(true); }}
            placeholder={entry === 'monthly' ? 'Each month' : 'Whole tax year'}
          />
        </label>
        <label>
          PAYE already deducted
          <UnitField
            unit="£"
            name="paye"
            data-testid="salary-paye"
            value={payeText}
            onChange={(value) => { setPayeText(value); setManualSalaryEdited(true); }}
            placeholder={entry === 'monthly' ? 'Each month' : 'Whole tax year'}
          />
        </label>
        <p className="hint" data-testid="salary-equivalent">
          {entry === 'monthly'
            ? `Yearly equivalent ${yearlyGross == null ? '—' : formatPence(yearlyGross)}. PAYE ${yearlyPaye == null ? '—' : formatPence(yearlyPaye)}.`
            : `Monthly equivalent ${yearlyGross == null ? '—' : formatPence(monthlySalaryPence(yearlyGross))}. PAYE ${yearlyPaye == null ? '—' : formatPence(monthlySalaryPence(yearlyPaye))}.`}
        </p>
        <p className="hint">
          Monthly means twelve equal months of {year}. Leave gross pay blank
          when there is no employment income. Enter PAYE here only, not again
          under tax collected at source. Class 1 National Insurance is not part
          of the estimate.
        </p>
        <p className="hint">Saving a yearly salary here switches this tax year to yearly totals. Your received payments stay in history and are not counted twice.</p>
        </div></details>
        <label>
          Tax pot account
          <select
            name="account"
            defaultValue={data.preferences.taxPotAccountId ?? ''}
          >
            <option value="">Choose an account</option>
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {previous} HMRC liability
          <UnitField
            unit="£"
            name="previous"
            defaultValue={pounds(data.preferences.previousYearLiabilityPenceByYear[previous])}
            placeholder="Unknown"
          />
        </label>
        <p className="hint">
          Income tax plus Class 4, before payments on account and tax deducted
          at source. Enter 0 if there was no bill. Leave blank to use logged
          records when available.
        </p>
        <label>
          {previous} tax collected at source
          <UnitField
            unit="£"
            name="source"
            defaultValue={pounds(data.preferences.taxCollectedAtSourcePenceByYear[previous])}
            placeholder="0.00"
          />
        </label>
        <label>
          {data.summary.taxYear} tax collected at source
          <UnitField
            unit="£"
            name="currentSource"
            defaultValue={pounds(
              data.preferences.taxCollectedAtSourcePenceByYear[data.summary.taxYear]
            )}
            placeholder="0.00"
          />
        </label>
        <label>
          {base} MTD qualifying income
          <UnitField
            unit="£"
            name="qualifying"
            defaultValue={pounds(data.preferences.mtdQualifyingIncomePenceByYear[base])}
            placeholder="Gross self-employment + property income"
          />
        </label>
        <p className="hint">
          Use the total from your earlier HMRC return. This overrides incomplete
          invoice history for MTD deadlines.
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <AnimatedButton type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save tax preferences'}
        </AnimatedButton>
      </form>
    </section>
  );
}
