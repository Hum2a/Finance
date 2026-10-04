import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  clientInputSchema,
  expenseInputSchema,
  EXPENSE_CATEGORIES,
  formatPence,
  invoiceInputSchema,
  invoicePaidSchema,
  parsePoundsToPence,
  taxPaymentInputSchema,
  type IncomeResponse,
} from '@finance/shared';
import { DateField } from '../components/date-field/DateField';
import { UnitField } from '../components/ui/UnitField';
import { Dialog } from '../components/ui/dialog';
import { Button } from '../components/ui/button';
import { AnimatedButton } from '../components/animate-ui/button';
import { request } from '../sheet/api';

export type IncomeEditor = {
  kind: 'client' | 'invoice' | 'expense' | 'paid' | 'payment';
  id?: string;
};
export function IncomeDialog({
  editor,
  data,
  onClose,
  onSaved,
}: {
  editor: IncomeEditor;
  data: IncomeResponse;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const invoice = data.invoices.find((r) => r.id === editor.id);
  const expense = data.expenses.find((r) => r.id === editor.id);
  const client = data.clients.find((r) => r.id === editor.id);
  const titles = {
    client: editor.id ? 'Edit client' : 'Add client',
    invoice: editor.id ? 'Edit invoice' : 'Add invoice',
    expense: editor.id ? 'Edit expense' : 'Add expense',
    paid: 'Mark invoice paid',
    payment: 'Record tax payment',
  };
  const [status, setStatus] = useState(invoice?.status ?? 'sent');
  const save = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: unknown }) =>
      request(path, {
        method:
          editor.id && !['paid', 'payment'].includes(editor.kind)
            ? 'PATCH'
            : 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const fields = new FormData(event.currentTarget),
      value = (key: string) => String(fields.get(key) ?? '');
    const pounds = () => {
      const result = parsePoundsToPence(value('amount'));
      if (result == null || result <= 0)
        throw new Error(
          'Enter a positive amount in pounds, with up to two decimal places.'
        );
      return result;
    };
    const note = value('notes').trim() || null;
    try {
      let path: string, body: unknown;
      if (editor.kind === 'client') {
        path = '/api/clients';
        body = clientInputSchema.parse({ name: value('name'), notes: note });
      } else if (editor.kind === 'invoice') {
        path = '/api/invoices';
        body = invoiceInputSchema.parse({
          clientId: value('clientId'),
          number: value('number'),
          issuedOn: value('issuedOn'),
          dueOn: value('dueOn'),
          paidOn: status === 'paid' ? value('paidOn') : null,
          amountPence: pounds(),
          status,
          notes: note,
        });
      } else if (editor.kind === 'expense') {
        path = '/api/business-expenses';
        body = expenseInputSchema.parse({
          spentOn: value('spentOn'),
          amountPence: pounds(),
          category: value('category'),
          description: value('description'),
        });
      } else if (editor.kind === 'payment') {
        path = '/api/tax-payments';
        body = taxPaymentInputSchema.parse({
          taxYear: value('taxYear'),
          kind: value('paymentKind'),
          paidOn: value('paidOn'),
          amountPence: pounds(),
        });
      } else {
        path = `/api/invoices/${encodeURIComponent(editor.id!)}/paid`;
        body = invoicePaidSchema.parse({ paidOn: value('paidOn') });
      }
      if (editor.id && !['paid', 'payment'].includes(editor.kind))
        path += `/${encodeURIComponent(editor.id)}`;
      await save.mutateAsync({ path, body });
    } catch (failure) {
      setError(
        failure && typeof failure === 'object' && 'issues' in failure
          ? String(
              (failure as { issues: { message: string }[] }).issues[0]?.message
            )
          : failure instanceof Error
          ? failure.message
          : 'Could not save.'
      );
    }
  }
  // Exact decimal string for editing; conversion back to pence is shared string parsing.
  const pounds = (pence: number | undefined) =>
    pence == null
      ? ''
      : `${Math.trunc(pence / 100)}.${String(pence % 100).padStart(2, '0')}`;
  return (
    <Dialog
      open
      onClose={onClose}
      title={titles[editor.kind]}
      description={
        editor.kind === 'paid'
          ? `Invoice ${invoice?.number}: ${formatPence(
              invoice?.amountPence ?? 0
            )}. Income enters the tax year containing this payment date.`
          : 'Cash basis · amounts in pounds · calendar dates in Europe/London.'
      }
      testId="income-dialog"
    >
      <form className="income-form" onSubmit={submit}>
        {editor.kind === 'client' && (
          <>
            <label>
              Client name
              <input
                name="name"
                required
                maxLength={200}
                defaultValue={client?.name}
              />
            </label>
            <label>
              Notes
              <textarea
                name="notes"
                maxLength={4000}
                defaultValue={client?.notes ?? ''}
              />
            </label>
          </>
        )}
        {editor.kind === 'invoice' && (
          <>
            <label>
              Client
              <select
                name="clientId"
                required
                defaultValue={invoice?.clientId ?? ''}
              >
                <option value="" disabled>
                  Select a client
                </option>
                {data.clients
                  .filter((c) => !c.archivedAt || c.id === invoice?.clientId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Invoice number
              <input
                name="number"
                required
                maxLength={200}
                defaultValue={invoice?.number ?? ''}
                placeholder="INV-001"
              />
            </label>
            <div className="income-form-grid">
              <label>
                Issued on
                <DateField
                  name="issuedOn"
                  required
                  defaultValue={invoice?.issuedOn ?? data.asOf}
                />
              </label>
              <label>
                Due on
                <DateField
                  name="dueOn"
                  required
                  defaultValue={invoice?.dueOn ?? data.asOf}
                />
              </label>
            </div>
            <label>
              Status
              <select
                name="status"
                value={status}
                onChange={(e) => setStatus(e.target.value as typeof status)}
              >
                {['draft', 'sent', 'paid', 'void'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {editor.kind === 'expense' && (
          <>
            <label>
              Description
              <input
                name="description"
                required
                maxLength={200}
                defaultValue={expense?.description}
              />
            </label>
            <label>
              Category
              <select
                name="category"
                defaultValue={expense?.category ?? 'office'}
              >
                {Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Spent on
              <DateField
                name="spentOn"
                required
                max={data.asOf}
                defaultValue={expense?.spentOn ?? data.asOf}
              />
            </label>
            <p className="hint">
              Record only the allowable business share. Check GOV.UK if a cost
              includes personal use.
            </p>
          </>
        )}
        {editor.kind === 'payment' && (
          <>
            <label>
              Liability tax year
              <input
                name="taxYear"
                required
                pattern="20[0-9]{2}/[0-9]{2}"
                defaultValue={data.summary.taxYear}
              />
            </label>
            <label>
              Payment kind
              <select name="paymentKind">
                <option value="payment_on_account_1">
                  First payment on account
                </option>
                <option value="payment_on_account_2">
                  Second payment on account
                </option>
                <option value="balancing">Balancing payment</option>
                <option value="other">Other / HMRC credit</option>
              </select>
            </label>
            <p className="hint">
              Choose the tax year this payment settles, which may differ from
              the year you paid it.
            </p>
          </>
        )}
        {(editor.kind === 'paid' ||
          editor.kind === 'payment' ||
          (editor.kind === 'invoice' && status === 'paid')) && (
          <label>
            Paid on
            <DateField
              name="paidOn"
              required
              max={data.asOf}
              defaultValue={invoice?.paidOn ?? data.asOf}
            />
          </label>
        )}
        {['invoice', 'expense', 'payment'].includes(editor.kind) && (
          <label>
            Amount
            <UnitField
              unit="£"
              name="amount"
              required
              autoComplete="off"
              placeholder="1,250.00"
              defaultValue={pounds(
                editor.kind === 'invoice'
                  ? invoice?.amountPence
                  : expense?.amountPence
              )}
            />
          </label>
        )}
        {editor.kind === 'invoice' && (
          <label>
            Notes
            <textarea
              name="notes"
              maxLength={4000}
              defaultValue={invoice?.notes ?? ''}
            />
          </label>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="income-actions">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <AnimatedButton type="submit" disabled={save.isPending}>
            {save.isPending
              ? 'Saving…'
              : editor.kind === 'paid'
              ? 'Confirm payment'
              : 'Save'}
          </AnimatedButton>
        </div>
      </form>
    </Dialog>
  );
}
