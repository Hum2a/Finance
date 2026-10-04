import {
  activityBulkSchema,
  activityWarnings,
  paydayDefaults,
  parsePoundsToPence,
  ukTaxYear,
  type ActivityResponse,
} from '@finance/shared';
import { useRef, useState, type FormEvent } from 'react';
import { DateField } from '../components/date-field/DateField';
import { UnitField } from '../components/ui/UnitField';
import { poundsField } from '../components/ui/unit-field';
import { Dialog } from '../components/ui/dialog';
import { Button } from '../components/ui/button';
import { AnimatedButton } from '../components/animate-ui/button';
import { BankLogo } from '../components/bank-logo';
import { saveEntries } from './api';

export function PaydayForm({
  data,
  onClose,
  onSaved,
}: {
  data: ActivityResponse;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const accounts = data.accounts.filter(
    (account) =>
      account.type === 'regular_saver' && account.status === 'active' && !account.archivedAt
  );
  const ids = useRef(new Map(accounts.map((account) => [account.id, crypto.randomUUID()])));
  const [rows, setRows] = useState(
    accounts.map((account) => {
      const draft = paydayDefaults(account, data.asOf);
      return {
        accountId: account.id,
        selected: true,
        amount: draft.amountPence == null ? '' : poundsField(draft.amountPence),
        date: draft.contributedOn,
        planned: draft.isPlanned,
      };
    })
  );
  const [note, setNote] = useState('Payday deposit');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const change = (index: number, patch: Partial<(typeof rows)[number]>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const inputs = rows
    .filter((row) => row.selected)
    .map((row) => ({
      id: ids.current.get(row.accountId)!,
      entry: {
        accountId: row.accountId,
        kind: 'deposit' as const,
        amountPence: parsePoundsToPence(row.amount),
        contributedOn: row.date,
        taxYear: row.date ? ukTaxYear(row.date) : '',
        isPlanned: row.planned,
        affectsBalance: true,
        isaTreatment: accounts.find((account) => account.id === row.accountId)?.isIsa
          ? ('subscription' as const)
          : ('none' as const),
        isIsaSubscription: !!accounts.find((account) => account.id === row.accountId)?.isIsa,
        note: note.trim() || null,
        transferId: null,
      },
    }));
  const parsed = activityBulkSchema.safeParse({ entries: inputs });
  const warnings = parsed.success
    ? parsed.data.entries.flatMap(({ entry }) =>
        activityWarnings(
          accounts.find((account) => account.id === entry.accountId)!,
          entry,
          data.asOf
        ).map(
          (warning) =>
            `${accounts.find((account) => account.id === entry.accountId)!.name}: ${warning}`
        )
      )
    : [];
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ??
          'Select at least one account and check its amount and date.'
      );
      return;
    }
    if (warnings.length) {
      setError(warnings[0]!);
      return;
    }
    setPending(true);
    try {
      await saveEntries(parsed.data.entries);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save payday deposits.');
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Payday deposits"
      description="Review every account, amount and date. All selected deposits save together."
      drawer
      testId="payday-form"
    >
      <form className="activity-form" onSubmit={submit}>
        <p className="hint">
          Amounts use each saver’s monthly limit; dates use its deposit day. Future dates stay
          planned. Check that these are new deposits before saving.
        </p>
        <div className="payday-grid">
          {rows.map((row, index) => {
            const account = accounts.find((item) => item.id === row.accountId)!;
            const bank = data.providers.find((provider) => provider.id === account.providerId);
            return (
              <fieldset className="payday-row" key={row.accountId} disabled={pending}>
                <legend>
                  <BankLogo name={bank?.name ?? 'Provider'} />
                  {bank?.name} · {account.name}
                </legend>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={row.selected}
                    onChange={(event) => change(index, { selected: event.target.checked })}
                  />
                  Include {account.name}
                </label>
                <div className="form-pair">
                  <label>
                    Amount for {account.name}
                    <UnitField
                      unit="£"
                      value={row.amount}
                      disabled={!row.selected}
                      onChange={(amount) => change(index, { amount })}
                      placeholder="250.00"
                      required={row.selected}
                    />
                  </label>
                  <label>
                    Date for {account.name}
                    <DateField
                      min={account.openedOn}
                      value={row.date}
                      disabled={!row.selected}
                      onChange={(event) =>
                        change(index, {
                          date: event.target.value,
                          planned: event.target.value > data.asOf ? true : row.planned,
                        })
                      }
                      required={row.selected}
                    />
                  </label>
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={row.planned}
                    disabled={!row.selected}
                    onChange={(event) => change(index, { planned: event.target.checked })}
                  />
                  Plan {account.name}
                </label>
                <p className="hint">
                  {row.date ? `Tax year ${ukTaxYear(row.date)}` : 'Choose a date'}
                  {account.isIsa ? ' · New ISA subscription' : ''}
                </p>
                {data.entries.some(
                  (entry) =>
                    !entry.isPlanned &&
                    entry.accountId === row.accountId &&
                    entry.kind === 'deposit' &&
                    entry.contributedOn.slice(0, 7) === row.date.slice(0, 7)
                ) && (
                  <p className="entry-warning">
                    This saver already has a deposit recorded this month.
                  </p>
                )}
              </fieldset>
            );
          })}
        </div>
        <label>
          Payday note
          <textarea
            value={note}
            maxLength={2000}
            onChange={(event) => setNote(event.target.value)}
            rows={2}
          />
        </label>
        {warnings.map((warning) => (
          <p className="entry-warning" role="status" key={warning}>
            {warning}
          </p>
        ))}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <AnimatedButton type="submit" disabled={pending || !rows.some((row) => row.selected)}>
            {pending ? 'Saving…' : `Save ${rows.filter((row) => row.selected).length} deposits`}
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}
