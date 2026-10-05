import { useState } from 'react';
import {
  buildBillInstalments,
  changeBillAmounts,
  formatPence,
  parsePercentToBps,
  type BillAmountChange,
} from '@finance/shared';
import { AnimatedButton } from '../components/animate-ui/button';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { StarBorder } from '../components/react-bits/star-border';
import { UnitField } from '../components/ui/UnitField';
import { DateField } from '../components/date-field/DateField';
import { PayDisclosure } from '../income/PayDisclosure';
import { amount } from './bill-form-values';

export function BillAmountTools({
  values,
  onApply,
  allowSplit = false,
}: {
  values: () => (number | null)[];
  onApply: (values: (number | null)[]) => void;
  allowSplit?: boolean;
}) {
  const [method, setMethod] = useState<BillAmountChange['method']>('set');
  const [value, setValue] = useState(''),
    [error, setError] = useState('');
  let result: (number | null)[] = [],
    problem = '';
  try {
    if (!value.trim()) throw Error('Enter the adjustment value.');
    const parsed = method.endsWith('percent') ? parsePercentToBps(value) : amount(value);
    if (parsed == null) throw Error('Enter a valid adjustment value.');
    result = changeBillAmounts(values(), { method, value: parsed });
  } catch (e) {
    problem = e instanceof Error ? e.message : 'Check the amounts.';
  }
  return (
    <PayDisclosure label="Adjust amounts">
      <label>
        Adjustment method
        <select
          aria-label="Adjustment method"
          value={method}
          onChange={(e) => {
            setMethod(e.target.value as typeof method);
            setError('');
          }}
        >
          <option value="set">Set an exact amount</option>
          <option value="increase_amount">Increase by an amount</option>
          <option value="decrease_amount">Reduce by an amount</option>
          <option value="increase_percent">Increase by a percentage</option>
          <option value="decrease_percent">Reduce by a percentage</option>
          {allowSplit && <option value="split_total">Split a total equally</option>}
        </select>
      </label>
      <label>
        Adjustment value
        <UnitField
          unit={method.endsWith('percent') ? '%' : '£'}
          value={value}
          onChange={setValue}
        />
      </label>
      {!!result.length && (
        <StarBorder>
          <div className="bill-preview" role="status">
            <strong>Preview · {result.length} amount(s)</strong>
            {result.slice(0, 3).map((p, i) => (
              <span key={i}>
                {i + 1}: <MoneyTicker pence={p} />
              </span>
            ))}
            <span className="hint">
              Unknown values stay unknown for increases and reductions. Splitting a total assigns
              spare pennies to the first instalments.
            </span>
          </div>
        </StarBorder>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <AnimatedButton
        variant="outline"
        onClick={() => {
          if (problem) {
            setError(problem);
            return;
          }
          onApply(result);
          setValue('');
          setError('');
        }}
      >
        Apply to draft amounts
      </AnimatedButton>
      <p className="hint">
        Preview and apply to the draft, then save to confirm. Individual instalments remain manually
        editable.
      </p>
    </PayDisclosure>
  );
}

export function BillInstalmentBuilder({
  anchorOn,
  price,
  onApply,
}: {
  anchorOn: string;
  price: string;
  onApply: (dates: { dueOn: string; amountPence: number | null }[]) => void;
}) {
  const [start, setStart] = useState(anchorOn),
    [count, setCount] = useState('12');
  const [frequency, setFrequency] = useState<'days' | 'weeks' | 'months' | 'years'>('months');
  const [interval, setInterval] = useState('1'),
    [first, setFirst] = useState(price);
  const [method, setMethod] = useState<
    'unchanged' | 'increase_amount' | 'decrease_amount' | 'increase_percent' | 'decrease_percent'
  >('unchanged');
  const [step, setStep] = useState(''),
    [error, setError] = useState('');
  let entries: ReturnType<typeof buildBillInstalments> = [],
    problem = '';
  try {
    const value = method.endsWith('percent') ? parsePercentToBps(step) : amount(step);
    if (method !== 'unchanged' && value == null)
      throw Error('Enter a valid change per instalment.');
    entries = buildBillInstalments({
      anchorOn: start,
      frequency,
      interval: Number(interval),
      count: Number(count),
      amountPence: amount(first),
      step: method === 'unchanged' ? null : { method, value: value! },
    });
  } catch (e) {
    problem = e instanceof Error ? e.message : 'Check the plan.';
  }
  return (
    <PayDisclosure label="Build an instalment plan">
      <label>
        First instalment date
        <DateField value={start} onChange={(e) => setStart(e.target.value)} />
      </label>
      <label>
        Number of instalments
        <input
          type="number"
          min="1"
          max="120"
          value={count}
          onChange={(e) => setCount(e.target.value)}
        />
      </label>
      <label>
        Instalment interval
        <input
          type="number"
          min="1"
          max="120"
          value={interval}
          onChange={(e) => setInterval(e.target.value)}
        />
      </label>
      <label>
        Instalment frequency
        <select
          aria-label="Instalment frequency"
          value={frequency}
          onChange={(e) => setFrequency(e.target.value as typeof frequency)}
        >
          <option value="days">Days</option>
          <option value="weeks">Weeks</option>
          <option value="months">Months</option>
          <option value="years">Years</option>
        </select>
      </label>
      <label>
        First instalment amount
        <UnitField unit="£" value={first} onChange={setFirst} />
      </label>
      <label>
        Change per instalment
        <select
          aria-label="Change per instalment"
          value={method}
          onChange={(e) => setMethod(e.target.value as typeof method)}
        >
          <option value="unchanged">Keep the same amount</option>
          <option value="increase_amount">Increase by an amount each time</option>
          <option value="decrease_amount">Reduce by an amount each time</option>
          <option value="increase_percent">Increase by a percentage each time</option>
          <option value="decrease_percent">Reduce by a percentage each time</option>
        </select>
      </label>
      {method !== 'unchanged' && (
        <label>
          Change each time
          <UnitField
            unit={method.endsWith('percent') ? '%' : '£'}
            value={step}
            onChange={setStep}
          />
        </label>
      )}
      {!!entries.length && (
        <div className="bill-preview" role="status">
          <strong>Plan preview · {entries.length} instalments</strong>
          {entries.slice(0, 3).map((e) => (
            <span key={e.dueOn}>
              {e.dueOn} · {e.amountPence == null ? 'Unknown' : formatPence(e.amountPence)}
            </span>
          ))}
          <span>
            Final: {entries.at(-1)!.dueOn} ·{' '}
            {entries.at(-1)!.amountPence == null
              ? 'Unknown'
              : formatPence(entries.at(-1)!.amountPence!)}
          </span>
        </div>
      )}
      <p className="hint">
        Each change uses the previous instalment, rounded to the nearest penny. Building replaces
        the draft list. Review or manually edit any date or amount before saving.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <AnimatedButton
        variant="outline"
        onClick={() => {
          if (problem) {
            setError(problem);
            return;
          }
          onApply(entries);
          setError('');
        }}
      >
        Use this instalment plan
      </AnimatedButton>
    </PayDisclosure>
  );
}
