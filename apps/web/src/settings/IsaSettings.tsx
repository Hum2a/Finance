import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarDays } from 'lucide-react';
import {
  londonDate,
  notificationSettingsResponseSchema,
} from '@finance/shared';
import { request } from '../sheet/api';
import { DateField } from '../components/date-field/DateField';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';

export function IsaSettings({ dateOfBirth }: { dateOfBirth: string | null }) {
  const client = useQueryClient();
  const [birthDate, setBirthDate] = useState(dateOfBirth ?? '');
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async () =>
      notificationSettingsResponseSchema.parse(
        await request('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify({ dateOfBirth: birthDate || null }),
        })
      ),
    onSuccess: (data) => {
      client.setQueryData(['notification-settings'], data);
      void client.invalidateQueries({ queryKey: ['isa-allowance'] });
      void client.invalidateQueries({ queryKey: ['activity'] });
      setSaved(true);
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate();
  }
  return (
    <section
      className="settings-panel"
      aria-labelledby="isa-settings-heading"
      data-testid="isa-settings"
    >
      <h2 id="isa-settings-heading">
        <CalendarDays size={18} aria-hidden="true" /> Your ISA limits
      </h2>
      <p className="hint">
        From 2027/28, cash ISA subscriptions have a £12,000 limit unless you
        turn 65 by 5 April at the end of that tax year. Your £20,000 overall
        limit stays the same.
      </p>
      <form className="activity-form isa-settings-form" onSubmit={submit}>
        <label>
          Date of birth <span className="hint">(optional)</span>
          <DateField
            aria-label="Date of birth"
            value={birthDate}
            max={londonDate()}
            disabled={save.isPending}
            onChange={(event) => {
              setBirthDate(event.target.value);
              setSaved(false);
              save.reset();
            }}
          />
        </label>
        <p className="hint">
          Without a date of birth, the app assumes the lower cash limit applies.
          Used only to work out age-dependent ISA rules.
        </p>
        <div className="form-actions">
          <AnimatedButton type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save ISA settings'}
          </AnimatedButton>
          {birthDate && (
            <Button
              type="button"
              variant="ghost"
              disabled={save.isPending}
              onClick={() => {
                setBirthDate('');
                setSaved(false);
              }}
            >
              Clear date
            </Button>
          )}
        </div>
        {saved && (
          <p className="settings-status" role="status">
            ISA settings saved.
          </p>
        )}
        {save.error && (
          <p className="form-error" role="alert">
            {save.error instanceof Error
              ? save.error.message
              : 'Could not save your date of birth.'}
          </p>
        )}
      </form>
    </section>
  );
}
