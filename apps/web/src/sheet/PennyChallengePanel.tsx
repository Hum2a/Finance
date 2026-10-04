import { accountSchema, parsePoundsToPence, pennyChallengeConfigSchema, pennyChallengeEligible, pennyChallengeSummary, type SavingsAccount } from '@finance/shared';
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Coins, Sparkles } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatedButton } from '../components/animate-ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { DateField } from '../components/date-field/DateField';
import { UnitField } from '../components/ui/UnitField';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { request } from './api';
import './penny-challenge.css';
import { penceToPoundsInput } from './account-form';

export function PennyChallengePanel({ account, asOf, onSaved }: { account: SavingsAccount; asOf: string; onSaved: () => Promise<void> }) {
  const [saved, setSaved] = useState(account.pennyChallenge ?? null);
  const [enabled, setEnabled] = useState(saved?.enabled ?? false);
  const [startOn, setStartOn] = useState(saved?.startOn ?? account.openedOn);
  const [lengthDays, setLengthDays] = useState<364 | 365>(saved?.lengthDays ?? 365);
  const [increment, setIncrement] = useState(String(saved?.incrementPence ?? 1));
  const [openingBalance, setOpeningBalance] = useState(saved ? penceToPoundsInput(saved.openingBalancePence) : '0.00');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState('');
  const reduced = useReducedMotion();
  const queries = useQueryClient();
  if (!pennyChallengeEligible(account) && !saved) return null;
  const locked = !!saved?.processedThrough && saved.processedThrough >= saved.startOn;
  const config = pennyChallengeConfigSchema.safeParse({ enabled, startOn, lengthDays, incrementPence: Number(increment), openingBalancePence: parsePoundsToPence(openingBalance) });
  const preview = config.success ? pennyChallengeSummary(config.data, asOf) : null;

  async function save() {
    setSuccess('');
    if (!config.success) { setError('Choose valid dates, an increment from 1 to 100 pence, and an opening balance.'); return; }
    setPending(true); setError(null);
    try {
      const updated = accountSchema.parse(await request(`/api/accounts/${encodeURIComponent(account.id)}/penny-challenge`, {
        method: 'PUT', body: JSON.stringify(config.data),
      }));
      setSaved(updated.pennyChallenge ?? null);
      await queries.invalidateQueries();
      await onSaved();
      setSuccess(enabled ? (startOn > asOf ? 'Challenge saved. It will begin on its start date.' : 'Challenge saved and caught up to today.') : 'Challenge paused. Recorded deposits are retained.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save the challenge.'); }
    finally { setPending(false); }
  }

  return <section className="penny-challenge" aria-labelledby="penny-challenge-title" data-testid="penny-challenge-panel">
    <StarBorder><div className="penny-challenge-heading"><Coins aria-hidden="true" size={18} /><h3 id="penny-challenge-title">Daily 1p challenge</h3><Sparkles aria-hidden="true" size={16} /></div></StarBorder>
    <p className="hint">Day 1 saves 1p, day 2 saves 2p, and so on. Each time you open the app, it catches up missed days without a scheduled job.</p>
    <label className="check penny-challenge-toggle"><input type="checkbox" checked={enabled} disabled={pending} onChange={(event) => { setEnabled(event.target.checked); setSuccess(''); }} /><span className="penny-challenge-switch" aria-hidden="true"><span /></span>Automatically record challenge deposits</label>
    <AnimatePresence initial={false}>
      {(enabled || saved) && <motion.div className="penny-challenge-details" key="details" initial={{ opacity: 0, height: reduced ? 'auto' : 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: reduced ? 'auto' : 0 }} transition={{ duration: reduced ? 0 : 0.2 }}>
        <fieldset disabled={pending || locked}>
          <label>Challenge start<DateField value={startOn} onChange={(event) => setStartOn(event.target.value)} min={account.openedOn} /></label>
          <div className="penny-challenge-fields">
            <label>Challenge length<select value={lengthDays} onChange={(event) => setLengthDays(Number(event.target.value) as 364 | 365)}><option value={365}>365 days</option><option value={364}>364 days</option></select></label>
            <label>Daily increment (pence)<input inputMode="numeric" value={increment} onChange={(event) => setIncrement(event.target.value)} /></label>
          </div>
          <label>Balance before the challenge<UnitField unit="£" value={openingBalance} onChange={setOpeningBalance} /><span className="hint">Used only if this account has no statement balance. Start at £0 for an empty challenge pot; existing statements take priority.</span></label>
        </fieldset>
        {preview && <div className="penny-challenge-summary"><div><span>Full challenge deposits</span><strong><MoneyTicker pence={preview.targetPence} /></strong></div><div><span>Today’s scheduled deposit</span><strong><MoneyTicker pence={preview.todayPence} /></strong></div><p className="hint">Ends {preview.endOn}{preview.complete ? ' · Complete' : ` · Day ${preview.elapsedDays} of ${lengthDays}`}</p></div>}
        {saved?.processedThrough && <p className="hint">Last processed: {saved.processedThrough}. {saved.enabled ? 'Missed days catch up on your next visit.' : 'Resuming catches up since this date, except days covered by a newer statement.'}</p>}
        {locked && <p className="hint">The calculation is fixed once tracking starts. Pause it or use a new account for another challenge.</p>}
        <p className="hint penny-challenge-assumption">Calculated deposits assume your bank makes every daily payment. They are labelled in Payments and affect the tracked balance. This app does not move money or check Monzo; adjust missed payments there and enter bank statements to reconcile.</p>
      </motion.div>}
    </AnimatePresence>
    {error && <p className="form-error" role="alert">{error}</p>}
    {success && <p className="hint" role="status">{success}</p>}
    <AnimatedButton type="button" variant="outline" disabled={pending || (!enabled && !saved)} onClick={() => void save()} transition={{ duration: reduced ? 0 : 0.16 }}>
      {pending ? 'Updating challenge…' : enabled ? 'Save challenge' : 'Pause challenge'}
    </AnimatedButton>
  </section>;
}
