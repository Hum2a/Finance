import { useState, type FormEvent } from 'react';
import {
  billReminderSettingsSchema,
  type Bill,
  type BillConfig,
  type BillReminderSettings,
} from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { Dialog } from '../components/ui/dialog';
import { DateField } from '../components/date-field/DateField';
import { billWrite } from './api';

export function BillReminderFields({
  value,
  onChange,
}: {
  value: BillReminderSettings;
  onChange: (v: BillReminderSettings) => void;
}) {
  const change = (patch: Partial<BillReminderSettings>) => onChange({ ...value, ...patch });
  return (
    <>
      <label className="bills-check">
        <input
          type="checkbox"
          checked={value.cancellationEnabled}
          onChange={(e) => change({ cancellationEnabled: e.target.checked })}
        />
        Cancellation reminders enabled
      </label>
      <label>
        Cancellation reminder date
        <DateField
          value={value.cancellationOn ?? ''}
          onChange={(e) => change({ cancellationOn: e.target.value || null })}
        />
        <span className="hint">
          Leave blank to use cancel-by, renewal minus notice, or trial end, in that order.
        </span>
      </label>
      <label>
        Cancellation reminder lead time (days)
        <input
          type="number"
          min="0"
          max="730"
          value={value.cancellationLeadDays ?? ''}
          onChange={(e) =>
            change({ cancellationLeadDays: e.target.value === '' ? null : Number(e.target.value) })
          }
          placeholder="Use the bill's usual lead time"
        />
      </label>
      <label className="bills-check">
        <input
          type="checkbox"
          checked={value.trialEnabled}
          onChange={(e) => change({ trialEnabled: e.target.checked })}
        />
        Trial-end reminders enabled
      </label>
      <label className="bills-check">
        <input
          type="checkbox"
          checked={value.renewalEnabled}
          onChange={(e) => change({ renewalEnabled: e.target.checked })}
        />
        Renewal reminders enabled
      </label>
      <p className="hint">
        Reminders appear in Finance when you open it. Calendar export includes enabled deadlines and
        alarms. Overdue reminders stay available until dismissed. Cancel with your provider
        separately, then record provider confirmation.
      </p>
    </>
  );
}

export function BillReminderEditor({
  bill,
  config,
  onClose,
  onSaved,
}: {
  bill: Bill;
  config: BillConfig;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [value, setValue] = useState(config.reminders),
    [pending, setPending] = useState(false),
    [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError('');
    try {
      await billWrite(
        `/${bill.id}/reminders`,
        { version: bill.version, reminders: billReminderSettingsSchema.parse(value) },
        'PUT',
      );
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save reminders.');
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      title={`Reminders for ${bill.name}`}
      description="Reminder preferences apply immediately and keep your payment history."
      onClose={onClose}
      testId="bill-reminders"
      className="bill-dialog"
    >
      <form className="income-form bills-form" onSubmit={(e) => void submit(e)}>
        <fieldset disabled={pending}>
          <BillReminderFields value={value} onChange={setValue} />
        </fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="income-actions">
          <AnimatedButton type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save reminders'}
          </AnimatedButton>
          <AnimatedButton variant="ghost" disabled={pending} onClick={onClose}>
            Cancel
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}

export function BillReminderSnooze({
  today,
  disabled,
  onSave,
}: {
  today: string;
  disabled: boolean;
  onSave: (date: string) => void;
}) {
  const [date, setDate] = useState('');
  return (
    <div className="income-actions">
      <label>
        Snooze through
        <DateField
          min={today}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          disabled={disabled}
        />
      </label>
      <AnimatedButton
        variant="ghost"
        disabled={disabled || !date || date < today}
        onClick={() => onSave(date)}
      >
        Snooze until chosen date
      </AnimatedButton>
    </div>
  );
}
