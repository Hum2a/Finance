import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Banknote, BriefcaseBusiness, Check, Plus, Search } from 'lucide-react';
import { estimateTakeHome, formatPence, payrollSuggestions, payrollYearTotals, ukTaxYear, type IncomeResponse, type PayrollPayment, type PayrollSource } from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { request } from '../sheet/api';
import { PayrollDialog, type PayrollEditor } from './PayrollDialog';
import { monthLabel } from './payroll-format';
import './payroll.css';

export function PayrollWorkspace({ data, onSaved, onEditInvoice }: { data: IncomeResponse; onSaved: () => Promise<void>; onEditInvoice: (id: string) => void }) {
  const [editor, setEditor] = useState<PayrollEditor | null>(null);
  const [sourceFilter, setSourceFilter] = useState('all'), [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const reduced = useReducedMotion();
  const year = data.summary.taxYear;
  const totals = payrollYearTotals(data.payrollPayments, data.asOf)[year];
  const mode = data.preferences.salaryRecordModeByYear[year] ?? (data.preferences.salaryGrossPenceByYear[year] != null ? 'annual' : 'records');
  const rows = useMemo(() => {
    const payroll = data.payrollPayments.filter((r) => r.paidOn <= data.asOf && ukTaxYear(r.paidOn) === year).map((payment) => ({
      id: payment.id, paidOn: payment.paidOn, sourceId: payment.sourceId, name: data.payrollSources.find((s) => s.id === payment.sourceId)?.name ?? 'Previous role',
      amount: payment.netPence, gross: payment.grossPence, incomplete: payment.amountsEstimated || payment.grossPence == null || payment.payePence == null,
      description: payment.periodMonth ? monthLabel(payment.periodMonth) : 'Extra / irregular pay', payment, invoice: false,
    }));
    const contracts = data.invoices.filter((r) => r.status === 'paid' && r.paidOn! <= data.asOf && ukTaxYear(r.paidOn!) === year).map((r) => ({
      id: r.id, paidOn: r.paidOn!, sourceId: 'contracts', name: data.clients.find((c) => c.id === r.clientId)?.name ?? 'Previous client', amount: r.amountPence,
      gross: null, incomplete: false, description: 'Self-employed contract', payment: null, invoice: true,
    }));
    return [...payroll, ...contracts].filter((r) => (sourceFilter === 'all' || sourceFilter === r.sourceId) && `${r.name} ${r.description} ${r.paidOn} ${r.payment?.taxCode ?? ''}`.toLowerCase().includes(search.toLowerCase())).sort((a, b) => b.paidOn.localeCompare(a.paidOn) || a.id.localeCompare(b.id));
  }, [data, year, search, sourceFilter]);
  async function changeMode(next: 'records' | 'annual') {
    setBusy(true); setError('');
    try { await request('/api/settings', { method: 'PATCH', body: JSON.stringify({ salaryRecordModeByYear: { [year]: next } }) }); await onSaved(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update totals.'); }
    finally { setBusy(false); }
  }
  const contractReceived = data.invoices.filter((r) => r.status === 'paid' && r.paidOn! <= data.asOf && ukTaxYear(r.paidOn!) === year).reduce((sum, r) => sum + r.amountPence, 0);
  return <section className="panel payroll-workspace" aria-labelledby="payroll-title" data-testid="payroll-workspace">
    <div className="income-section-head"><div><p className="eyebrow">Your income, together</p><h2 id="payroll-title"><Banknote size={20} /> Jobs, payroll & contracts</h2><p className="hint">Add each source once. Record only payments that have arrived.</p></div><div className="income-actions"><AnimatedButton onClick={() => setEditor({ kind: 'source' })}><Plus size={16} /> Add role or payroll</AnimatedButton><AnimatedButton variant="outline" onClick={() => setEditor({ kind: 'contract' })}>Record contract pay</AnimatedButton></div></div>
    <div className="payroll-totals"><div><span>Payroll take-home recorded · {year}</span><strong><MoneyTicker pence={totals?.netPence ?? 0} /></strong>{!!totals?.missingNet && <span className="hint">{totals.missingNet} payment(s) need a take-home amount.</span>}</div><div><span>Self-employed payments received</span><strong><MoneyTicker pence={contractReceived} /></strong></div></div>
    {!!totals?.estimatedCount && <p className="income-warning" role="status">Recorded take-home includes {totals.estimatedCount} payment(s) with estimated amounts. Confirm each payslip to include its gross and PAYE in tax totals.</p>}
    <div className="payroll-basis"><div><strong>{mode === 'records' ? 'Tax estimate uses received payroll payments' : 'Tax estimate uses your saved yearly salary total'}</strong><p className="hint">{mode === 'records' ? 'Gross pay and PAYE are added across roles by payment date. Future pay is excluded.' : 'Payment records are still kept below. They are not added on top of the yearly total.'}</p></div><div className="income-actions"><AnimatedButton variant={mode === 'records' ? 'default' : 'outline'} aria-pressed={mode === 'records'} disabled={busy} onClick={() => void changeMode('records')}>Use payments</AnimatedButton>{data.preferences.salaryGrossPenceByYear[year] != null && <AnimatedButton variant={mode === 'annual' ? 'default' : 'outline'} aria-pressed={mode === 'annual'} disabled={busy} onClick={() => void changeMode('annual')}>Use yearly total</AnimatedButton>}</div></div>
    {error && <p role="alert">{error}</p>}
    {data.summary.salaryIncomplete && <p className="income-warning" role="status">{totals?.incomplete ? 'Some payments need gross pay or PAYE details.' : 'Previous-year payroll has missing payslip details. Review that tax year’s payments.'} Your tax estimate and tax pot include known amounts only. You can add the missing details later.</p>}
    {data.payrollSources.length === 0 && <StarBorder><div className="payroll-empty"><BriefcaseBusiness size={25} /><div><strong>One place for every payday</strong><p className="hint">A main job, a second payroll, or a short role paid through PAYE. For self-employed work, use Record contract pay.</p></div></div></StarBorder>}
    <div className="payroll-sources">
      <AnimatePresence initial={false}>
        {data.payrollSources.filter((s) => showArchived || !s.archivedAt).map((source) => {
          const suggestions = payrollSuggestions(source, data.payrollPayments, year, data.asOf);
          const due = suggestions.filter((p) => !p.upcoming), next = suggestions.find((p) => p.upcoming);
          const count = data.payrollPayments.filter((p) => p.sourceId === source.id && ukTaxYear(p.paidOn) === year).length;
          const salary = source.salaryEstimate ? estimateTakeHome(source.salaryEstimate, year, source.usualTaxCode) : null;
          return <motion.article className="payroll-source" key={source.id} data-testid={`payroll-source-${source.id}`} initial={{ opacity: 0, y: reduced ? 0 : 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduced ? 0 : -5 }} transition={{ duration: reduced ? 0 : 0.18 }}>
            <div className="income-section-head"><div><h3>{source.name}{source.archivedAt ? ' · archived' : ''}</h3><p className="hint">{source.kind === 'payroll_contract' ? 'Contract through payroll' : 'Employment'} · Started {source.startedOn}{source.endedOn ? ` · Ended ${source.endedOn}` : ''}</p></div><AnimatedButton variant="ghost" onClick={() => setEditor({ kind: 'source', source })}>Edit role</AnimatedButton></div>
            <div className="payroll-source-meta"><span>{source.schedule === 'monthly' ? `${salary ? `${salary.netPence == null ? 'Take-home unknown' : formatPence(salary.netPence)} estimated take-home` : source.usualNetPence == null ? 'Amount varies' : `${formatPence(source.usualNetPence)} usual take-home`} · ${source.payDay === 31 ? 'Month end' : `Day ${source.payDay}`}` : 'Irregular payments'}</span><span><Check size={14} /> {count} payment{count === 1 ? '' : 's'} recorded</span></div>
            {source.salaryEstimate && <p className="hint">Annual salary: {formatPence(source.salaryEstimate.annualGrossPence)} · Estimate for {year}{salary?.assumed ? ` (assumed ${salary.rulesYear} rates)` : ''}</p>}
            {next && <p className="hint">Next expected {next.paidOn}. This is a suggestion, not received income.</p>}
            {source.usualTaxCode && <p className="hint">Default tax code: {source.usualTaxCode}</p>}
            <div className="income-actions">{due.length > 0 && <AnimatedButton onClick={() => setEditor({ kind: 'batch', source, suggestions: due })}>Review {due.length} missing month{due.length === 1 ? '' : 's'}</AnimatedButton>}{!source.archivedAt && <AnimatedButton variant="outline" onClick={() => setEditor({ kind: 'payment', source })}>Record payment</AnimatedButton>}</div>
          </motion.article>;
        })}
      </AnimatePresence>
    </div>
    {data.payrollSources.some((s) => s.archivedAt) && <AnimatedButton variant="ghost" onClick={() => setShowArchived((value) => !value)}>{showArchived ? 'Hide archived roles' : 'Show archived roles'}</AnimatedButton>}
    <div className="income-section-head"><h3>Received payments</h3><span className="hint">{year} · Payroll & client work</span></div>
    <div className="payroll-filters"><label>Source<select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}><option value="all">All income</option>{data.payrollSources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}<option value="contracts">Self-employed contracts</option></select></label><label><span><Search size={14} /> Find a payment</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Role, client or month" /></label></div>
    {rows.length === 0 ? <p className="hint">No received payments match this view. Review missing months or record a payment when it arrives.</p> : <ul className="income-records payroll-history">{rows.map((r) => <li key={r.id} data-testid={`payroll-history-${r.id}`}><div><strong>{r.name}</strong><p className="hint">{r.description} · Received {r.paidOn}{r.payment && ` · Tax code: ${r.payment.taxCode ?? 'not recorded'}`}</p>{r.incomplete && <span className="payroll-needs-details">{r.payment?.amountsEstimated ? 'Estimated amounts · confirm payslip' : 'Add payslip details'}</span>}</div><div className="income-record-controls"><strong>{r.amount == null ? (r.gross == null ? 'Amount unknown' : `${formatPence(r.gross)} gross`) : formatPence(r.amount)}</strong><AnimatedButton variant="ghost" onClick={() => r.invoice ? onEditInvoice(r.id) : setEditor({ kind: 'payment', source: data.payrollSources.find((s) => s.id === r.sourceId)!, payment: r.payment! })}>Edit payment</AnimatedButton></div></li>)}</ul>}
    <p className="hint">Income records do not credit a tracked account automatically. Record savings movements or bank statements in Payments.</p>
    {editor && <PayrollDialog key={`${editor.kind}:${'payment' in editor ? editor.payment?.id : ''}:${'source' in editor ? editor.source?.id : ''}`} editor={editor} data={data} onClose={() => setEditor(null)} onSaved={onSaved} />}
  </section>;
}

export type SuggestedPay = ReturnType<typeof payrollSuggestions>[number];
export type { PayrollPayment, PayrollSource };
