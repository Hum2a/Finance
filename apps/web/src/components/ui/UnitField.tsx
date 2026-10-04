import { useState, type InputHTMLAttributes } from 'react';
import { stripUnit } from './unit-field';
import './unit-field.css';

type Unit = '£' | '%';

type Props = {
  unit: Unit;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'type'>;

export function UnitField({
  unit,
  value,
  defaultValue,
  onChange,
  placeholder,
  inputMode = 'decimal',
  ...rest
}: Props) {
  const [uncontrolled, setUncontrolled] = useState(defaultValue == null ? undefined : stripUnit(defaultValue));
  const shown = value == null ? uncontrolled : stripUnit(value);

  return (
    <span className={unit === '£' ? 'unit-field unit-field-money' : 'unit-field unit-field-percent'}>
      {unit === '£' ? <span className="unit-field-adornment">£</span> : null}
      <input
        {...rest}
        inputMode={inputMode}
        value={shown ?? ''}
        placeholder={placeholder}
        onChange={(event) => {
          const next = stripUnit(event.target.value);
          if (value == null) setUncontrolled(next);
          onChange?.(next);
        }}
      />
      {unit === '%' ? <span className="unit-field-adornment">%</span> : null}
    </span>
  );
}
