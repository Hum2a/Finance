import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { Gift, House, ShieldCheck } from 'lucide-react';
import { formatPence, LIFETIME_ISA_RULES, parsePoundsToPence, summariseLifetimeIsa, withdrawalCharge } from '@finance/shared';
import { loadActivity } from '../activity/api';
import { Button } from '../components/ui/button';
import { UnitField } from '../components/ui/UnitField';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';

export function LifetimeIsaDetail({ accountId }: { accountId: string }) {
  const query = useQuery({ queryKey: ['activity'], queryFn: loadActivity, retry: false });
  const [amount, setAmount] = useState('');
  const pence = parsePoundsToPence(amount);
  const calculation = pence != null && pence >= 0 ? withdrawalCharge(pence) : null;
  if (query.isPending) return <div className="lisa-detail skeleton" aria-label="Loading Lifetime ISA details" />;
  if (query.isError) return <div className="lisa-detail" role="alert">Could not load Lifetime ISA details. <Button type="button" variant="outline" onClick={() => void query.refetch()}>Retry</Button></div>;
  const summary = summariseLifetimeIsa(query.data, accountId);
  const year = summary.current;
  return <motion.section className="lisa-detail" data-testid="lisa-detail" aria-labelledby="lisa-detail-heading" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <StarBorder className="lisa-detail-border"><h3 id="lisa-detail-heading"><Gift size={18} aria-hidden="true" /> Lifetime ISA bonus</h3></StarBorder>
      <p className="hint">{year.taxYear} · provider claims the bonus from HMRC</p>
      <div className="lisa-figures">
        <div><span>Bonus received</span><strong><MoneyTicker pence={year.bonusReceivedPence} /></strong></div>
        <div><span>Bonus pending</span><strong data-testid="lisa-bonus-pending"><MoneyTicker pence={year.bonusPendingPence} /></strong></div>
        <div><span>Contributions this year</span><strong>{formatPence(year.contributionsPence)}</strong></div>
        <div><span>Contribution room across LISAs</span><strong>{formatPence(summary.canContribute === false ? 0 : year.remainingContributionRoomPence)}</strong></div>
      </div>
      <p className="hint">Remaining room can earn up to {formatPence(summary.canContribute === false ? 0 : year.remainingBonusRoomPence)} bonus. Pending means earned but not logged as received; planned bonuses stay out of balances. Received bonuses offset the oldest contributions in the selected contribution year.</p>
      {summary.totalBonusPendingPence > year.bonusPendingPence && <p className="entry-warning">Earlier-year bonus pending: {formatPence(summary.totalBonusPendingPence - year.bonusPendingPence)}.</p>}
      <dl className="lisa-lifetime">
        <div><dt>Lifetime contributions logged</dt><dd>{formatPence(summary.totalContributionsPence)}</dd></div>
        <div><dt>Lifetime bonus received</dt><dd>{formatPence(summary.totalBonusPence)}</dd></div>
        {summary.stopsOn && <div><dt>Contributions stop at 50</dt><dd>{summary.stopsOn} ({summary.stopsTaxYear})</dd></div>}
        {summary.futureBonusPotentialPence != null && <div><dt>Further bonus potential until 50</dt><dd>{formatPence(summary.futureBonusPotentialPence)}</dd></div>}
      </dl>
      {summary.byTaxYear.length > 1 && <details className="lisa-history"><summary>Bonus history by tax year</summary>
        {summary.byTaxYear.slice().reverse().map((y) => <div key={y.taxYear}><strong>{y.taxYear}</strong><span>{formatPence(y.contributionsPence)} contributed · {formatPence(y.bonusReceivedPence)} received · {formatPence(y.bonusPendingPence)} pending</span></div>)}
      </details>}
      {summary.canContribute === false ? <p className="entry-warning">You cannot make new eligible contributions at this age. Bonuses earned before 50 can still arrive afterwards.</p> :
        summary.canContribute == null ? <p className="hint"><Link to="/settings">Add your date of birth</Link> to confirm age eligibility and estimate remaining bonus potential.</p> :
          <p className="hint">Future potential assumes the current annual limit continues and you use every remaining year's room, including any part-year before your 50th birthday. It is shared across your LISAs.</p>}
      <div className="lisa-home"><House size={18} aria-hidden="true" /><div>
        <strong>{summary.firstHomeDateAssumed ? 'Estimated first-home date' : 'Eligible for first-home withdrawal from'} {summary.firstHomeEligibleOn}</strong>
        <p className="hint">{summary.firstHomeDateAssumed ? 'Based on the opening date; HMRC starts the 12 months at the first payment. Log that payment to confirm. ' : 'Based on the first contribution you have logged. Confirm earlier history with your provider. '}
          First-time UK home, up to {formatPence(LIFETIME_ISA_RULES.firstHomePriceLimitPence)}, bought with a mortgage through a conveyancer. Other qualifying conditions also apply.</p>
      </div></div>
      <fieldset className="lisa-calculator">
        <legend><ShieldCheck size={18} aria-hidden="true" /> Unauthorised withdrawal calculator</legend>
        <label>Amount to withdraw<UnitField unit="£" value={amount} placeholder="10,000.00" onChange={setAmount} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} /></label>
        {amount && !calculation && <p className="form-error">Enter a non-negative amount in pounds.</p>}
        {calculation && <div className="lisa-figures" aria-live="polite">
          <div><span>25% charge</span><strong>{formatPence(calculation.chargePence)}</strong></div>
          <div><span>You receive</span><strong>{formatPence(calculation.netReceivedPence)}</strong></div>
          <div><span>Your own money lost</span><strong>{formatPence(calculation.ownContributionLostPence)}</strong></div>
        </div>}
        <p className="hint">Own-money loss assumes all withdrawn funds received the full bonus, with no investment growth or interest. The 25% charge applies to the whole amount, including growth. Qualifying first-home purchases, age 60+ and terminal illness can be charge-free. Figures round to the nearest penny, halves up.</p>
      </fieldset>
      <Link to={`/activity?account=${encodeURIComponent(accountId)}`}>Review contributions and bonuses</Link>
    </motion.section>;
}
