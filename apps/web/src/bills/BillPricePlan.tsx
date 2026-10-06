import { useState } from 'react';
import {
  addCalendarDays,
  addCalendarMonths,
  billConfigSchema,
  type BillConfig,
} from '@finance/shared';
import { DateField } from '../components/date-field/DateField';
import { UnitField } from '../components/ui/UnitField';
import { AnimatedButton } from '../components/animate-ui/button';
import { PayDisclosure } from '../income/PayDisclosure';
import { amount, pounds } from './bill-form-values';

export function BillPricePlan({
  config,
  onChange,
  onValidityChange,
}: {
  config: BillConfig;
  onChange: (patch: Partial<BillConfig>) => void;
  onValidityChange: (valid: boolean) => void;
}) {
  const [stages, setStages] = useState(
    config.priceStages.map((s) => ({ ...s, price: pounds(s.amountPence) }))
  );
  const [freeDays, setFreeDays] = useState('0'),
    [introMonths, setIntroMonths] = useState('3');
  const [intro, setIntro] = useState(''),
    [standard, setStandard] = useState(''),
    [error, setError] = useState('');
  const update = (next: typeof stages) => {
    setStages(next);
    try {
      const priceStages = next.map(({ price, ...s }) => ({
        ...s,
        amountPence: amount(price),
      }));
      billConfigSchema.parse({ anchorOn: config.anchorOn, priceStages });
      onChange({ priceStages });
      setError('');
      onValidityChange(true);
    } catch {
      setError(
        'Enter valid amounts and unique start dates, then apply the price changes.'
      );
      onValidityChange(false);
    }
  };
  return (
    <PayDisclosure label="Introductory prices & future changes">
      <p className="hint">
        Set prices once. The preview uses the new price for collections on or
        after its start date; payments are still confirmed separately.
      </p>
      <PayDisclosure label="Quick setup: trial → offer → standard price">
        <label>
          Free trial length (days)
          <input
            type="number"
            min="0"
            max="730"
            value={freeDays}
            onChange={(e) => setFreeDays(e.target.value)}
          />
        </label>
        <label>
          Introductory period (months)
          <input
            type="number"
            min="0"
            max="120"
            value={introMonths}
            onChange={(e) => setIntroMonths(e.target.value)}
          />
        </label>
        <label>
          Introductory price
          <UnitField unit="£" value={intro} onChange={setIntro} />
        </label>
        <label>
          Standard price
          <UnitField unit="£" value={standard} onChange={setStandard} />
        </label>
        <AnimatedButton
          variant="outline"
          onClick={() => {
            try {
              const days = Number(freeDays),
                months = Number(introMonths);
              if (
                !Number.isInteger(days) ||
                days < 0 ||
                days > 730 ||
                !Number.isInteger(months) ||
                months < 0 ||
                months > 120
              )
                throw Error('Choose valid trial days and offer months.');
              const first = amount(intro),
                normal = amount(standard);
              if (normal == null || (months && first == null))
                throw Error('Enter the offer and standard prices.');
              const paidOn = addCalendarDays(config.anchorOn, days);
              const next = [
                ...(months && days
                  ? [
                      {
                        startsOn: paidOn,
                        amountPence: first,
                        label: 'Introductory offer',
                        price: intro,
                      },
                    ]
                  : []),
                {
                  startsOn: addCalendarMonths(paidOn, months),
                  amountPence: normal,
                  label: 'Standard price',
                  price: standard,
                },
              ];
              const patch = {
                amountPence: days ? 0 : months ? first : normal,
                trialEndsOn: days ? addCalendarDays(paidOn, -1) : null,
                priceStages: next.map(({ price: _p, ...s }) => s),
              };
              billConfigSchema.parse({ ...config, ...patch });
              setStages(next);
              onChange(patch);
              setError('');
              onValidityChange(true);
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Check the offer.');
            }
          }}
        >
          Use this price plan
        </AnimatedButton>
        <p className="hint">
          This keeps the collection schedule you entered. Review the next dates
          below against the provider's terms.
        </p>
      </PayDisclosure>
      {stages.map((s, i) => (
        <div className="bill-qol-fields" key={i}>
          <label>
            Price change {i + 1} starts
            <DateField
              value={s.startsOn}
              onChange={(e) =>
                update(
                  stages.map((v, n) =>
                    n === i ? { ...v, startsOn: e.target.value } : v
                  )
                )
              }
            />
          </label>
          <label>
            Price change {i + 1} amount
            <UnitField
              unit="£"
              value={s.price}
              onChange={(price) =>
                update(stages.map((v, n) => (n === i ? { ...v, price } : v)))
              }
            />
          </label>
          <label>
            Price change {i + 1} label
            <input
              maxLength={80}
              value={s.label}
              onChange={(e) =>
                update(
                  stages.map((v, n) =>
                    n === i ? { ...v, label: e.target.value } : v
                  )
                )
              }
            />
          </label>
          <AnimatedButton
            variant="ghost"
            onClick={() => update(stages.filter((_, n) => n !== i))}
          >
            Remove price change {i + 1}
          </AnimatedButton>
        </div>
      ))}
      <AnimatedButton
        variant="outline"
        disabled={stages.length >= 24}
        onClick={() =>
          update([
            ...stages,
            {
              startsOn: addCalendarMonths(
                stages.at(-1)?.startsOn || config.anchorOn,
                1
              ),
              amountPence: config.amountPence,
              price: pounds(config.amountPence),
              label: '',
            },
          ])
        }
      >
        Add price change
      </AnimatedButton>
      <label className="bills-check">
        <input
          type="checkbox"
          checked={config.care.priceReminder}
          onChange={(e) =>
            onChange({
              care: { ...config.care, priceReminder: e.target.checked },
            })
          }
        />
        Remind me before price changes
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {error && (
        <AnimatedButton variant="outline" onClick={() => update(stages)}>
          Apply price changes
        </AnimatedButton>
      )}
    </PayDisclosure>
  );
}
