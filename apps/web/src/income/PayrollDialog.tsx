import { useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { calendarDateSchema, estimateTakeHome, payrollTaxCodeSchema, salaryCalendarMonthGross, salaryEstimateSchema, ukTaxYear, monthlySalaryPence, parsePercentToBps, parsePoundsToPence, payrollBulkInputSchema, payrollPaymentInputSchema, payrollSourceInputSchema, quickContractInputSchema, type IncomeResponse, type PayrollPayment, type PayrollSource, type SalaryEstimate } from '@finance/shared';
import { Dialog } from '../components/ui/dialog';
import { UnitField } from '../components/ui/UnitField';
import { DateField, MonthField } from '../components/date-field/DateField';
import { AnimatedButton } from '../components/animate-ui/button';
import { request } from '../sheet/api';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import type { SuggestedPay } from './PayrollWorkspace';
import { inputPounds, monthLabel } from './payroll-format';
import { TaxCodePicker } from './TaxCodePicker';
import { TakeHomePreview } from './TakeHomePreview';
import { PayDisclosure } from './PayDisclosure';

export type PayrollEditor =
  | { kind: 'source'; source?: PayrollSource }
  | { kind: 'batch'; source: PayrollSource; suggestions: SuggestedPay[] }
  | { kind: 'payment'; source: PayrollSource; payment?: PayrollPayment }
  | { kind: 'contract' };
type Draft = { selected: boolean; paidOn: string; periodMonth: string; net: string; gross: string; paye: string; taxCode: string | null; amountsEstimated: boolean; notes: string; partial: boolean };
const parseAmount = (value: string) => {
  if (!value.trim()) return null;
  const result = parsePoundsToPence(value.trim());
  if (result == null || result < 0) throw new Error('Enter a positive amount or zero, with up to two decimal places. Leave unknown details blank.');
  return result;
};
function salaryDraft(source: PayrollSource | undefined, paidOn: string) {
  if (!source?.salaryEstimate) return null;
  const estimate = estimateTakeHome(source.salaryEstimate, ukTaxYear(paidOn), source.usualTaxCode);
  return { net: inputPounds(estimate.netPence), gross: inputPounds(estimate.taxableGrossPence), paye: inputPounds(estimate.netPence == null ? null : estimate.payePence), amountsEstimated: true };
}

export function PayrollDialog({ editor, data, onClose, onSaved }: { editor: PayrollEditor; data: IncomeResponse; onClose: () => void; onSaved: () => Promise<void> }) {
  const source = 'source' in editor ? editor.source : undefined;
  const payment = editor.kind === 'payment' ? editor.payment : undefined;
  const last = data.payrollPayments.filter((p) => p.sourceId === source?.id).sort((a, b) => b.paidOn.localeCompare(a.paidOn))[0];
  const usual = { net: inputPounds(source?.usualNetPence ?? last?.netPence), gross: inputPounds(source?.usualGrossPence ?? last?.grossPence), paye: inputPounds(source?.usualPayePence ?? last?.payePence), amountsEstimated: source?.usualGrossPence == null && source?.usualPayePence == null && !!last?.amountsEstimated };
  const [drafts, setDrafts] = useState<Draft[]>(() => editor.kind === 'batch' ? editor.suggestions.map((s) => ({ selected: true, paidOn: s.paidOn, periodMonth: s.periodMonth, partial: s.partial, ...(s.partial ? { net: '', gross: '', paye: '', amountsEstimated: false } : salaryDraft(source, s.paidOn) ?? usual), taxCode: source?.usualTaxCode ?? null, notes: '' })) : [{ selected: true, paidOn: payment?.paidOn ?? data.asOf, periodMonth: payment?.periodMonth ?? '', ...(payment ? { net: inputPounds(payment.netPence), gross: inputPounds(payment.grossPence), paye: inputPounds(payment.payePence), amountsEstimated: payment.amountsEstimated } : salaryDraft(source, data.asOf) ?? usual), taxCode: payment ? payment.taxCode : source?.usualTaxCode ?? null, notes: payment?.notes ?? '', partial: false }]);
  const [showDetails, setShowDetails] = useState(!!payment || editor.kind === 'batch' && drafts.some((d) => !!d.gross || !!d.paye));
  const [name, setName] = useState(source?.name ?? '');
  const [kind, setKind] = useState(source?.kind ?? 'job');
  const [start, setStart] = useState(source?.startedOn ?? data.asOf), [end, setEnd] = useState(source?.endedOn ?? '');
  const [schedule, setSchedule] = useState(source?.schedule ?? 'monthly'), [payDay, setPayDay] = useState(source?.payDay ?? 31);
  const [net, setNet] = useState(inputPounds(source?.usualNetPence)), [gross, setGross] = useState(inputPounds(source?.usualGrossPence)), [paye, setPaye] = useState(inputPounds(source?.usualPayePence));
  const [grossPeriod, setGrossPeriod] = useState<'monthly' | 'annual'>('monthly');
  const [usualTaxCode, setUsualTaxCode] = useState(source?.usualTaxCode ?? null);
  const [salaryMode, setSalaryMode] = useState<'annual' | 'manual'>(source ? source.salaryEstimate ? 'annual' : 'manual' : 'annual');
  const [annualGross, setAnnualGross] = useState(inputPounds(source?.salaryEstimate?.annualGrossPence));
  const [estimateSettings, setEstimateSettings] = useState<SalaryEstimate>(() => source?.salaryEstimate ?? salaryEstimateSchema.parse({ annualGrossPence: 1 }));
  const [pensionPercent, setPensionPercent] = useState(inputPounds(estimateSettings.pensionBps));
  const [otherDeductions, setOtherDeductions] = useState(inputPounds(estimateSettings.otherMonthlyPence));
  const pensionBps = parsePercentToBps(pensionPercent.trim());
  const estimateInput = salaryEstimateSchema.safeParse({ ...estimateSettings, annualGrossPence: parsePoundsToPence(annualGross.trim()), pensionBps, otherMonthlyPence: parsePoundsToPence(otherDeductions.trim()) });
  const estimate = salaryMode === 'annual' && estimateInput.success && (usualTaxCode == null || payrollTaxCodeSchema.safeParse(usualTaxCode).success) ? estimateTakeHome(estimateInput.data, ukTaxYear(data.asOf), usualTaxCode) : null;
  const changeEstimateSettings = (patch: Partial<SalaryEstimate>) => setEstimateSettings((value) => ({ ...value, ...patch }));
  function applyEstimate(index: number) {
    const row = drafts[index]!;
    if (!source?.salaryEstimate || !calendarDateSchema.safeParse(row.paidOn).success) return;
    if (ukTaxYear(row.paidOn) < '2024/25' || row.taxCode != null && !payrollTaxCodeSchema.safeParse(row.taxCode).success) { setError('Choose a valid tax code and a receipt date in 2024/25 or later to estimate pay.'); return; }
    const grossOverride = row.partial && row.periodMonth ? salaryCalendarMonthGross(source.salaryEstimate.annualGrossPence, row.periodMonth, source.startedOn, source.endedOn) : undefined;
    const result = estimateTakeHome(source.salaryEstimate, ukTaxYear(row.paidOn), row.taxCode, grossOverride);
    patchDraft(index, { net: inputPounds(result.netPence), gross: inputPounds(result.taxableGrossPence), paye: inputPounds(result.netPence == null ? null : result.payePence), amountsEstimated: true });
  }
  function changeGrossPeriod(next: 'monthly' | 'annual') {
    const amount = parsePoundsToPence(gross.trim());
    if (next !== grossPeriod && amount != null && amount >= 0) setGross(inputPounds(next === 'annual' ? amount * 12 : monthlySalaryPence(amount)));
    setGrossPeriod(next);
  }
  const [clientId, setClientId] = useState(data.clients.find((c) => !c.archivedAt)?.id ?? 'new');
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [requestId] = useState(() => crypto.randomUUID());
  const reduced = useReducedMotion();
  const patchDraft = (index: number, patch: Partial<Draft>) => setDrafts((rows) => rows.map((r, i) => i === index ? { ...r, ...patch } : r));
  const title = editor.kind === 'source' ? (source ? 'Edit role or payroll' : 'Add role or payroll') : editor.kind === 'contract' ? 'Record contract pay' : editor.kind === 'batch' ? `Review pay from ${source!.name}` : payment ? 'Edit received payment' : 'Record payroll payment';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setError('');
    try {
      if (editor.kind === 'source') {
        const parsedGross = parseAmount(gross);
        if (salaryMode === 'annual' && !estimateInput.success) throw new Error('Enter a positive annual salary and valid pension percentage and deductions.');
        const body = payrollSourceInputSchema.parse({ name, kind, startedOn: start, endedOn: end || null, schedule, payDay, usualNetPence: parseAmount(net), usualGrossPence: parsedGross == null ? null : grossPeriod === 'annual' ? monthlySalaryPence(parsedGross) : parsedGross, usualPayePence: parseAmount(paye), usualTaxCode, salaryEstimate: salaryMode === 'annual' && estimateInput.success ? estimateInput.data : null });
        await request(source ? `/api/payroll/sources/${encodeURIComponent(source.id)}` : '/api/payroll/sources', { method: source ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      } else if (editor.kind === 'contract') {
        const row = drafts[0]!;
        const body = quickContractInputSchema.parse({ requestId, clientId: clientId === 'new' ? null : clientId, clientName: clientId === 'new' ? name : null, paidOn: row.paidOn, amountPence: parseAmount(row.net), notes: row.notes.trim() || null });
        await request('/api/income/contract-payment', { method: 'POST', body: JSON.stringify(body) });
      } else {
        const payments = drafts.filter((r) => r.selected).map((r) => payrollPaymentInputSchema.parse({ sourceId: source!.id, paidOn: r.paidOn, periodMonth: r.periodMonth || null, netPence: parseAmount(r.net), grossPence: parseAmount(r.gross), payePence: parseAmount(r.paye), taxCode: r.taxCode, amountsEstimated: r.amountsEstimated, notes: r.notes.trim() || null }));
        if (payment) await request(`/api/payroll/payments/${encodeURIComponent(payment.id)}`, { method: 'PATCH', body: JSON.stringify(payments[0]) });
        else await request('/api/payroll/payments/bulk', { method: 'POST', body: JSON.stringify(payrollBulkInputSchema.parse({ requestId, payments })) });
      }
      await onSaved(); onClose();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setPending(false); }
  }
  async function remove() {
    if (!source) return;
    setPending(true); setError('');
    try {
      await request(payment ? `/api/payroll/payments/${encodeURIComponent(payment.id)}` : source.archivedAt ? `/api/payroll/sources/${encodeURIComponent(source.id)}/restore` : `/api/payroll/sources/${encodeURIComponent(source.id)}`, { method: !payment && source.archivedAt ? 'POST' : 'DELETE' });
      await onSaved(); onClose();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setPending(false); }
  }
  return <Dialog open title={title} description={editor.kind === 'contract' ? 'Self-employed work paid directly. Work paid through PAYE belongs under a role or payroll.' : 'Keep actual payments separate from expected pay. You can fill in payslip details later.'} onClose={onClose} testId="payroll-dialog" className="payroll-dialog">
    <form className="income-form payroll-form" onSubmit={(event) => void submit(event)}>
      <fieldset disabled={pending}>
      {editor.kind === 'source' ? <>
        <label>Role or payroll name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Employer, second payroll, or agency" required autoFocus /></label>
        <label>Paid through<select value={kind} onChange={(e) => setKind(e.target.value as 'job' | 'payroll_contract')}><option value="job">Employment payroll (PAYE)</option><option value="payroll_contract">Contract / agency payroll (PAYE)</option></select></label>
        <label>Started on<DateField value={start} onChange={(e) => setStart(e.target.value)} required /></label>
        <label>Payment pattern<select value={schedule} onChange={(e) => setSchedule(e.target.value as 'monthly' | 'ad_hoc')}><option value="monthly">Monthly</option><option value="ad_hoc">Irregular / one-off</option></select></label>
        <TaxCodePicker label="Default tax code" value={usualTaxCode} onChange={setUsualTaxCode} />
        <p className="hint">Used as a starting point for new payments. Earlier payments keep their own codes.</p>
        <label>Salary input<select value={salaryMode} onChange={(event) => setSalaryMode(event.target.value as 'annual' | 'manual')}><option value="annual">Annual salary — calculate take-home</option><option value="manual">Monthly amounts from my payslip</option></select></label>
        <AnimatePresence initial={false}>{salaryMode === 'annual' && <motion.div className="payroll-disclosure" initial={{ opacity: 0, height: reduced ? 'auto' : 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: reduced ? 'auto' : 0 }} transition={{ duration: reduced ? 0 : 0.2 }}>
          <label>Annual salary<UnitField unit="£" value={annualGross} onChange={setAnnualGross} placeholder="Your yearly contract salary" /></label>
          <label>Tax region (when code has no regional prefix)<select value={estimateSettings.region} onChange={(event) => changeEstimateSettings({ region: event.target.value as SalaryEstimate['region'] })}><option value="rest_uk">England, Wales or Northern Ireland</option><option value="scotland">Scotland</option></select></label>
          <PayDisclosure label="Pension, student loans & other deductions">
            <label>Employee pension contribution<UnitField unit="%" value={pensionPercent} onChange={setPensionPercent} /></label>
            <label>Pension calculation<select value={estimateSettings.pensionBasis} onChange={(event) => changeEstimateSettings({ pensionBasis: event.target.value as SalaryEstimate['pensionBasis'] })}><option value="full_salary">Percentage of full salary</option><option value="qualifying_earnings">Percentage of qualifying earnings</option></select></label>
            <label>Pension method<select value={estimateSettings.pensionMethod} onChange={(event) => changeEstimateSettings({ pensionMethod: event.target.value as SalaryEstimate['pensionMethod'] })}><option value="salary_sacrifice">Salary sacrifice (before tax and NI)</option><option value="net_pay">Net pay arrangement (before tax)</option><option value="relief_at_source">Relief at source (provider adds tax relief)</option></select></label>
            <label>National Insurance category<select value={estimateSettings.niCategory} onChange={(event) => changeEstimateSettings({ niCategory: event.target.value as SalaryEstimate['niCategory'] })}><option value="A">A — standard employee</option><option value="B">B — reduced rate</option><option value="C">C — no employee NI</option><option value="J">J — approved NI deferment</option></select></label>
            <label>Student loan<select value={estimateSettings.studentLoan} onChange={(event) => changeEstimateSettings({ studentLoan: event.target.value as SalaryEstimate['studentLoan'] })}><option value="none">No student loan</option>{[1, 2, 4, 5].map((plan) => <option key={plan} value={`plan_${plan}`}>Plan {plan}</option>)}</select></label>
            <label className="check payroll-check"><input type="checkbox" checked={estimateSettings.postgraduateLoan} onChange={(event) => changeEstimateSettings({ postgraduateLoan: event.target.checked })} /><span aria-hidden="true"><Check size={14} /></span>Postgraduate loan as well</label>
            <label>Other monthly deductions<UnitField unit="£" value={otherDeductions} onChange={setOtherDeductions} /></label>
            <p className="hint">Other deductions are taken after tax. Pension defaults to zero until you enter your contribution.</p>
          </PayDisclosure>
          {estimate && <TakeHomePreview estimate={estimate} />}
        </motion.div>}</AnimatePresence>
        <AnimatePresence initial={false}>{schedule === 'monthly' && <motion.div className="payroll-disclosure" initial={{ opacity: 0, height: reduced ? 'auto' : 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: reduced ? 'auto' : 0 }} transition={{ duration: reduced ? 0 : 0.18 }}>
          <label>Usual payday<select value={payDay} onChange={(e) => setPayDay(Number(e.target.value))}>{Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i === 30 ? 'Last day of the month' : `Day ${i + 1}`}</option>)}</select></label>
          {salaryMode === 'manual' && <label>Usual monthly take-home<UnitField unit="£" value={net} onChange={setNet} placeholder="Amount that reaches your bank" /></label>}
          <p className="hint">Suggestions start with your role and stop at its end. The first partial month is left blank for your actual pay. Nothing is recorded automatically.</p>
        </motion.div>}</AnimatePresence>
        <AnimatedButton type="button" variant="ghost" aria-expanded={showDetails} onClick={() => setShowDetails((v) => !v)}>{showDetails ? 'Hide extra details' : 'Add payslip defaults & end date'}</AnimatedButton>
        <AnimatePresence initial={false}>{showDetails && <motion.div className="payroll-disclosure" initial={{ opacity: 0, height: reduced ? 'auto' : 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: reduced ? 'auto' : 0 }} transition={{ duration: reduced ? 0 : 0.18 }}>
          {salaryMode === 'manual' && <><label>Gross amount period<select value={grossPeriod} onChange={(e) => changeGrossPeriod(e.target.value as 'monthly' | 'annual')}><option value="monthly">Monthly gross</option><option value="annual">Annual contract salary (suggestions only)</option></select></label>
          <label>Usual gross pay<UnitField unit="£" value={gross} onChange={setGross} placeholder="Optional" /></label>
          <label>Usual monthly PAYE<UnitField unit="£" value={paye} onChange={setPaye} placeholder="Optional; zero if none" /></label></>}
          <label>Ended on<DateField value={end} onChange={(e) => setEnd(e.target.value)} min={start} /></label>
        </motion.div>}</AnimatePresence>
      </> : <>
        {editor.kind === 'contract' && <><label>Client<select value={clientId} onChange={(e) => setClientId(e.target.value)}><option value="new">New client</option>{data.clients.filter((c) => !c.archivedAt).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>{clientId === 'new' && <label>Client name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>}<p className="hint">This creates a paid income record without making you prepare an invoice first. It remains editable in Invoices. For PAYE contract work, add a payroll role instead.</p></>}
        {editor.kind === 'batch' && <p className="hint">Tick only months you received. Adjust each amount and receipt date; scheduled dates are suggestions. All selected payments save together.</p>}
        {editor.kind !== 'contract' && <AnimatedButton type="button" variant="ghost" aria-expanded={showDetails} onClick={() => setShowDetails((v) => !v)}>{showDetails ? 'Hide payslip details' : 'Add gross pay & PAYE'}</AnimatedButton>}
        {drafts.map((row, index) => <section className="payroll-draft" key={index} data-testid={`payroll-draft-${index}`}>
          {editor.kind === 'batch' && <label className="check payroll-check"><input type="checkbox" checked={row.selected} onChange={(e) => patchDraft(index, { selected: e.target.checked })} /><span aria-hidden="true"><Check size={14} /></span>{monthLabel(row.periodMonth)}</label>}
          <fieldset disabled={!row.selected}>
            {row.partial && <p className="income-warning">This is a partial month for this role. Enter the actual amount received; your employer’s proration may differ.</p>}
            {source?.salaryEstimate && editor.kind !== 'contract' && <AnimatedButton variant="outline" onClick={() => applyEstimate(index)} disabled={!calendarDateSchema.safeParse(row.paidOn).success}>{row.partial ? 'Estimate partial month (calendar days)' : 'Use salary estimate'}</AnimatedButton>}
            <label>Received on<DateField value={row.paidOn} onChange={(e) => patchDraft(index, { paidOn: e.target.value })} min={source?.startedOn} max={data.asOf} required /></label>
            <label>{editor.kind === 'contract' ? 'Amount received' : 'Take-home received'}<UnitField unit="£" value={row.net} onChange={(v) => patchDraft(index, { net: v })} placeholder="Actual bank payment" /></label>
            {editor.kind !== 'contract' && <>
              <TaxCodePicker label="Tax code on this payment" value={row.taxCode} onChange={(taxCode) => patchDraft(index, { taxCode })} />
              {(source?.salaryEstimate || row.amountsEstimated) && <><label className="check payroll-check"><input type="checkbox" checked={!row.amountsEstimated} onChange={(event) => patchDraft(index, { amountsEstimated: !event.target.checked })} /><span aria-hidden="true"><Check size={14} /></span>These amounts match my payslip</label><p className="hint">{row.amountsEstimated ? 'Estimated amounts remain labelled until you confirm the payslip. Estimated gross and PAYE stay out of tax totals and reports.' : 'Confirmed payslip amounts are included in tax totals.'}</p></>}
              {editor.kind !== 'batch' && <label>Pay month (optional)<MonthField value={row.periodMonth} onChange={(e) => patchDraft(index, { periodMonth: e.target.value })} /><span className="hint">Leave blank for a bonus or irregular payment. One regular payment per role and month prevents duplicates.</span></label>}
              <AnimatePresence initial={false}>{showDetails && <motion.div className="payroll-disclosure" initial={{ opacity: 0, height: reduced ? 'auto' : 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: reduced ? 'auto' : 0 }} transition={{ duration: reduced ? 0 : 0.18 }}>
                <label>Gross pay<UnitField unit="£" value={row.gross} onChange={(v) => patchDraft(index, { gross: v })} placeholder="From this payslip" /></label>
                <label>PAYE income tax<UnitField unit="£" value={row.paye} onChange={(v) => patchDraft(index, { paye: v })} placeholder="Unknown" /></label>
                <AnimatedButton type="button" variant="ghost" onClick={() => patchDraft(index, { paye: '0.00' })}>No PAYE deducted</AnimatedButton>
              </motion.div>}</AnimatePresence>
            </>}
            <label>Note (optional)<input value={row.notes} onChange={(e) => patchDraft(index, { notes: e.target.value })} placeholder="Bonus, payslip reference, or other context" /></label>
          </fieldset>
        </section>)}
        {editor.kind !== 'contract' && <p className="hint">Check the tax code against each payslip, especially for earlier months. Codes are recorded for reference; gross pay and actual PAYE drive the tax estimate. Take-home pay is kept separately; missing details are flagged, never guessed. National Insurance, pension and other deductions are not PAYE income tax.</p>}
      </>}
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="income-actions"><AnimatedButton type="submit" disabled={pending || editor.kind === 'batch' && !drafts.some((r) => r.selected)}>{pending ? 'Saving…' : editor.kind === 'source' ? 'Save income source' : editor.kind === 'batch' ? `Save ${drafts.filter((r) => r.selected).length} payments` : 'Save payment'}</AnimatedButton><AnimatedButton type="button" variant="ghost" disabled={pending} onClick={onClose}>Cancel</AnimatedButton></div>
      {source && (editor.kind === 'source' || payment) && <div className="payroll-remove">{confirmDelete || source.archivedAt && !payment ? <><p className="hint">{payment ? 'Delete this payment and update your income totals?' : source.archivedAt ? 'Restore this role so you can record new payments?' : 'Archive this role? Received payments remain in your totals and history.'}</p><AnimatedButton type="button" variant="outline" disabled={pending} onClick={() => void remove()}>{source.archivedAt && !payment ? 'Restore role' : 'Confirm'}</AnimatedButton></> : <AnimatedButton type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>{payment ? 'Delete payment' : 'Archive role'}</AnimatedButton>}</div>}
    </form>
  </Dialog>;
}

function errorMessage(cause: unknown) {
  if (cause && typeof cause === 'object' && 'issues' in cause && Array.isArray(cause.issues)) return String(cause.issues[0]?.message ?? 'Check the payment details.');
  return cause instanceof Error ? cause.message : 'Could not save. Your entries are still here.';
}
