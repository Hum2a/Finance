import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReceiptText } from 'lucide-react';
import {
  isaTaxYears,
  londonDate,
  notificationSettingsResponseSchema,
  parsePoundsToPence,
  ukTaxYear,
  type TaxBand,
} from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { UnitField } from '../components/ui/UnitField';
import { loadOverview, request } from '../sheet/api';
import { penceToPoundsInput } from '../sheet/account-form';

export function TaxSettings() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['notification-settings'],
    retry: false,
    queryFn: async () =>
      notificationSettingsResponseSchema.parse(await request('/api/settings')),
  });
  const overview = useQuery({
    queryKey: ['overview'],
    queryFn: () => loadOverview(),
  });
  const [year, setYear] = useState(ukTaxYear(londonDate()));
  const [band, setBand] = useState<TaxBand | null>(null);
  const [income, setIncome] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const save = useMutation({
    mutationFn: async (patch: {
      taxBandByYear: Record<string, TaxBand>;
      otherIncomePenceByYear: Record<string, number | null>;
    }) =>
      notificationSettingsResponseSchema.parse(
        await request('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify(patch),
        })
      ),
    onSuccess: (data) => {
      client.setQueryData(['notification-settings'], data);
      void client.invalidateQueries({ queryKey: ['psa'] });
      setStatus('Savings tax settings saved.');
    },
  });
  const value =
    income ??
    penceToPoundsInput(query.data?.otherIncomePenceByYear[year] ?? null);
  function submit(event: FormEvent) {
    event.preventDefault();
    setStatus('');
    const pence = value.trim() ? parsePoundsToPence(value) : null;
    if (value.trim() && (pence == null || pence < 0 || pence > 2_147_483_647)) {
      setStatus('Enter a non-negative income amount, like 40000.');
      return;
    }
    save.mutate({
      taxBandByYear: {
        [year]: band ?? query.data?.taxBandByYear[year] ?? 'basic',
      },
      otherIncomePenceByYear: { [year]: pence },
    });
  }
  return (
    <section
      className="settings-panel"
      aria-labelledby="tax-settings-heading"
      data-testid="tax-settings"
    >
      <h2 id="tax-settings-heading">
        <ReceiptText size={18} aria-hidden="true" /> Savings tax
      </h2>
      <p className="hint">
        Set your band separately for each tax year. Include savings interest
        when deciding your band.
      </p>
      {query.isError ? (
        <p className="form-error" role="alert">
          Could not load tax settings.
        </p>
      ) : !query.data ? (
        <div className="activity-skeleton" />
      ) : (
        <form className="activity-form" onSubmit={submit}>
          <div className="form-pair">
            <label>
              Tax year
              <select
                aria-label="Savings tax year"
                value={year}
                onChange={(event) => {
                  setYear(event.target.value);
                  setBand(null);
                  setIncome(null);
                  setStatus('');
                  save.reset();
                }}
              >
                {isaTaxYears(
                  (overview.data?.accounts ?? []).map(
                    (row) => row.account.openedOn
                  ),
                  londonDate()
                ).map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tax band
              <select
                aria-label="Savings tax band"
                value={band ?? query.data.taxBandByYear[year] ?? 'basic'}
                onChange={(event) => {
                  setBand(event.target.value as TaxBand);
                  setStatus('');
                }}
              >
                <option value="basic">Basic rate · £1,000 PSA</option>
                <option value="higher">Higher rate · £500 PSA</option>
                <option value="additional">Additional rate · £0 PSA</option>
              </select>
            </label>
          </div>
          <label>
            Other annual taxable income{' '}
            <span className="hint">optional</span>
            <UnitField
              unit="£"
              aria-label="Other annual taxable income £"
              value={value}
              onChange={(next) => {
                setIncome(next);
                setStatus('');
              }}
              placeholder="Leave blank if unknown"
            />
          </label>
          <p className="hint">
            Non-savings income after deductible expenses. Used to estimate the
            starting-rate band and personal allowance taper. Logged freelance
            profit from Income & tax takes precedence over this manual figure.
            Unknown income gives no extra relief.
          </p>
          <AnimatedButton type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save savings tax settings'}
          </AnimatedButton>
          {status && (
            <p role="status" className="settings-status">
              {status}
            </p>
          )}
          {save.error && (
            <p role="alert" className="form-error">
              {save.error instanceof Error
                ? save.error.message
                : 'Could not save tax settings.'}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
