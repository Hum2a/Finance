import { describe, expect, it } from 'vitest';
import { poundsField, stripUnit } from './unit-field';

describe('stripUnit', () => {
  it('removes a typed or pasted pound or percent sign and leaves the number', () => {
    expect(stripUnit('£250.00')).toBe('250.00');
    expect(stripUnit('£1,250.50')).toBe('1,250.50');
    expect(stripUnit('5.25%')).toBe('5.25');
    expect(stripUnit('£5.25%')).toBe('5.25');
    expect(stripUnit('-£1.00')).toBe('-1.00');
    expect(stripUnit('250.00')).toBe('250.00');
  });
});

describe('poundsField', () => {
  it('formats saved pence without the currency sign', () => {
    expect(poundsField(25000)).toBe('250.00');
    expect(poundsField(125050)).toBe('1,250.50');
    expect(poundsField(-100)).toBe('-1.00');
  });
});
