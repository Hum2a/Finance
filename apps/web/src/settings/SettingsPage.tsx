import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CalendarDays, Check, Mail, Settings } from 'lucide-react';
import { motion } from 'motion/react';
import {
  notificationSettingsResponseSchema,
  notificationTestResponseSchema,
  type NotificationSettings,
} from '@finance/shared';
import { request } from '../sheet/api';
import { Button } from '../components/ui/button';
import { AnimatedButton } from '../components/animate-ui/button';
import { StarBorder } from '../components/react-bits/star-border';
import { NumberTicker } from '../components/magic-ui/number-ticker';
import { RateSettings } from './RateSettings';
import { ForecastSettings } from './ForecastSettings';
import { ProviderLicences } from './ProviderLicences';
import { PasskeySettings } from './PasskeySettings';
import { PushSettings } from './PushSettings';
import { IsaSettings } from './IsaSettings';
import { TaxSettings } from './TaxSettings';
import { TokenSettings } from './TokenSettings';

const options: {
  key: keyof NotificationSettings;
  title: string;
  description: string;
}[] = [
  {
    key: 'regularSaverDeposit',
    title: 'Regular saver deposits',
    description:
      'On your deposit day, or after the three-day grace period if it was missed. One reminder per account each month.',
  },
  {
    key: 'maturity',
    title: 'Account maturity',
    description:
      '14 days before, 3 days before and on the day your account matures.',
  },
  {
    key: 'bonusRate',
    title: 'Bonus rates ending',
    description: '30 days and 7 days before the current bonus rate ends.',
  },
  {
    key: 'staleBalance',
    title: 'Balances needing an update',
    description:
      'When a statement balance is missing or at least 30 days old. At most once a week per account.',
  },
  {
    key: 'isaAllowance',
    title: 'ISA allowance',
    description:
      'Daily from 1 March to 5 April while your overall allowance remains, with the amount and time left.',
  },
  {
    key: 'fscsLimit',
    title: 'Deposit protection limit',
    description:
      'Once, the first time cash with one banking licence goes over the FSCS limit.',
  },
  {
    key: 'psaAllowance', title: 'Taxable savings interest',
    description: 'Once per tax year when projected interest reaches 80% and then exceeds your tax-free savings allowances.',
  },
  { key: 'taxDeadlines', title: 'Tax payment & filing dates', description: '30 days and 7 days before Self Assessment payments, online filing and applicable MTD updates.' },
  { key: 'invoiceOverdue', title: 'Overdue invoices', description: 'Once when a sent invoice is at least 14 days overdue.' },
  { key: 'taxPotShortfall', title: 'Tax pot shortfall', description: 'At most once a week while your chosen tax pot is short of estimated bills due within 12 months.' },
  {
    key: 'weeklyDigest',
    title: 'Sunday savings digest',
    description:
      'Your savings, weekly change, logged interest, next 30 days and ISA allowance in one email.',
  },
  { key: 'lisaBonus', title: 'Lifetime ISA bonuses', description: 'When an earned bonus remains unrecorded more than 60 days after its contribution.' },
  { key: 'lisaAllowance', title: 'Lifetime ISA contribution room', description: 'Once each tax year from February, while eligible contribution room remains.' },
];
const queryKey = ['notification-settings'];
async function loadSettings() {
  return notificationSettingsResponseSchema.parse(
    await request('/api/settings')
  );
}

export function SettingsPage() {
  const client = useQueryClient();
  const query = useQuery({ queryKey, queryFn: loadSettings, retry: false });
  const [status, setStatus] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (patch: Partial<NotificationSettings>) =>
      notificationSettingsResponseSchema.parse(
        await request('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify(patch),
        })
      ),
    onSuccess: (data) => {
      client.setQueryData(queryKey, data);
      setStatus('Email preference saved.');
    },
  });
  const test = useMutation({
    mutationFn: async () =>
      notificationTestResponseSchema.parse(
        await request('/api/notifications/test', { method: 'POST', body: '{}' })
      ),
    onSuccess: () => setStatus('Test digest sent. Check your inbox.'),
  });
  const busy = save.isPending || test.isPending;
  const failure = save.error ?? test.error;
  const enabled = query.data
    ? Object.values(query.data.settings).filter(Boolean).length
    : 0;
  return (
    <div className="sheet settings-page" data-testid="settings">
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">YOUR WORKSPACE, YOUR WAY</p>
          <h1>
            Settings<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">
            A little nudge when it matters. Choose what reaches your inbox.
          </p>
        </div>
        <Settings className="heading-icon" size={28} />
      </header>
      {query.isPending && (
        <div
          className="settings-loading"
          role="status"
          aria-label="Loading email preferences"
        >
          <div className="activity-skeleton" />
          <div className="activity-skeleton" />
          <div className="activity-skeleton" />
        </div>
      )}
      {query.isError && (
        <div className="settings-error" role="alert">
          <p>Could not load email preferences.</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {query.data && (
        <motion.div
          className="settings-content"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <IsaSettings dateOfBirth={query.data.dateOfBirth} />
          <StarBorder className="settings-overview">
            <div className="settings-overview-icon">
              <Bell size={24} />
            </div>
            <div>
              <p className="eyebrow">EMAIL REMINDERS</p>
              <h2>
                <NumberTicker value={enabled} /> of {options.length} updates enabled
              </h2>
              <p>
                Preferences for <strong>{query.data.email}</strong>. Scheduled
                daily 07:00 and Sunday emails are currently disabled in
                production, so only manual test digests send email.
              </p>
            </div>
            <span className="chip">
              <CalendarDays size={14} /> Europe/London
            </span>
          </StarBorder>
          <section
            className="settings-panel"
            aria-labelledby="email-settings-heading"
          >
            <h2 id="email-settings-heading">Keep me in the loop</h2>
            <p className="hint">
              Preferences save as you change them. Planned deposits remain
              planned until you mark them as paid.
            </p>
            <div className="settings-options">
              {options.map((option) => (
                <div className="settings-option" key={option.key}>
                  <div>
                    <label
                      id={`label-${option.key}`}
                      htmlFor={`setting-${option.key}`}
                    >
                      {option.title}
                    </label>
                    <p id={`description-${option.key}`}>{option.description}</p>
                  </div>
                  <button
                    id={`setting-${option.key}`}
                    type="button"
                    className="settings-switch"
                    role="switch"
                    aria-checked={query.data.settings[option.key]}
                    aria-labelledby={`label-${option.key}`}
                    aria-describedby={`description-${option.key}`}
                    disabled={busy}
                    onClick={() => {
                      setStatus(null);
                      save.reset();
                      test.reset();
                      save.mutate({
                        [option.key]: !query.data.settings[option.key],
                      });
                    }}
                  >
                    <motion.span
                      animate={{ x: query.data.settings[option.key] ? 20 : 0 }}
                      transition={{
                        type: 'spring',
                        stiffness: 500,
                        damping: 35,
                      }}
                    />
                    <span className="sr-only">
                      {query.data.settings[option.key] ? 'On' : 'Off'}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </section>
          <section className="settings-test">
            <div>
              <Mail size={22} />
              <div>
                <h2>Preview your Sunday email</h2>
                <p className="hint">
                  Send a digest using your current data. This works even when
                  the weekly digest is switched off.
                </p>
              </div>
            </div>
            <AnimatedButton
              disabled={busy}
              onClick={() => {
                setStatus(null);
                save.reset();
                test.reset();
                test.mutate();
              }}
            >
              <Mail size={16} />
              {test.isPending ? 'Sending…' : 'Send test digest now'}
            </AnimatedButton>
          </section>
          {status && (
            <p className="settings-status" role="status">
              <Check size={17} />
              {status}
            </p>
          )}
          {failure && (
            <p className="form-error" role="alert">
              {failure instanceof Error
                ? failure.message
                : 'Could not save. Try again.'}
            </p>
          )}
        </motion.div>
      )}
      {/* Reference rates (prompt 08) load independently of the email preferences above. */}
      <div className="settings-body">
        <RateSettings />
        <ForecastSettings />
        <ProviderLicences />
        <TaxSettings />
        <PushSettings />
        <PasskeySettings />
        <TokenSettings />
      </div>
    </div>
  );
}
