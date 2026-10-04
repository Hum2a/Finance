import { formatPence, type estimateTakeHome } from '@finance/shared';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { PayDisclosure } from './PayDisclosure';

export function TakeHomePreview({ estimate }: { estimate: ReturnType<typeof estimateTakeHome> }) {
  const deductions: [string, number | null][] = [['Contract gross', estimate.grossPence], ['Gross for tax', estimate.taxableGrossPence], ['Income Tax', estimate.payePence], ['Employee National Insurance', estimate.niPence], ['Your pension', estimate.pensionPence], ['Student loan', estimate.studentLoanPence], ['Postgraduate loan', estimate.postgraduatePence], ['Other deductions', estimate.otherPence]];
  return <StarBorder><div className="take-home-preview" data-testid="take-home-preview">
    <div><span className="eyebrow">Estimated monthly take-home · {estimate.taxYear}</span><strong className="take-home-amount"><MoneyTicker pence={estimate.netPence} /></strong></div>
    <dl className="take-home-breakdown">
      {deductions.map(([label, amount]) => <div key={label}><dt>{label}</dt><dd>{amount == null ? 'Unknown' : formatPence(amount)}</dd></div>)}
    </dl>
    <PayDisclosure label="How this estimate works"><ul>{estimate.warnings.map((warning) => <li key={warning}>{warning}</li>)}<li>NI and loan thresholds apply to this payroll separately. Pension, loan and other deductions use your selected settings.</li></ul><a href={estimate.sourceUrl} target="_blank" rel="noreferrer">HMRC rates used for {estimate.rulesYear}</a></PayDisclosure>
    <p className="hint">Estimates, not tax advice. Nothing is recorded as received until you save a payment.</p>
  </div></StarBorder>;
}
