import { describe, expect, it } from 'vitest';
import { formatBps, formatPence, parsePercentToBps, parsePoundsToPence } from './money';

describe('parsePoundsToPence', () => {
  it('accepts grouped, plain, and pound-signed amounts', () => {
    expect(parsePoundsToPence('1,250.5')).toBe(125050);
    expect(parsePoundsToPence('£10')).toBe(1000);
    expect(parsePoundsToPence('-3.20')).toBe(-320);
    expect(parsePoundsToPence('1,234.56')).toBe(123_456);
    expect(parsePoundsToPence('1234.56')).toBe(123_456);
    expect(parsePoundsToPence('£1234')).toBe(123_400);
    expect(parsePoundsToPence('£1,234.5')).toBe(123_450);
  });

  it('keeps a leading minus and rejects sub-pence fractions', () => {
    expect(parsePoundsToPence('-10.50')).toBe(-1_050);
    expect(parsePoundsToPence('1.234')).toBeNull();
    expect(parsePoundsToPence('')).toBeNull();
    expect(parsePoundsToPence('abc')).toBeNull();
  });
});

describe('parsePercentToBps', () => {
  it('turns a percent into basis points', () => {
    expect(parsePercentToBps('5.25')).toBe(525);
    expect(parsePercentToBps('5.25%')).toBe(525);
    expect(parsePercentToBps('5')).toBe(500);
    expect(parsePercentToBps('5.255')).toBeNull();
  });
});

describe('formatters', () => {
  it('prints pence as pounds and basis points as a percent', () => {
    expect(formatPence(123_456)).toBe('£1,234.56');
    expect(formatPence(-1_050)).toBe('-£10.50');
    expect(formatPence(0)).toBe('£0.00');
    expect(formatBps(525)).toBe('5.25%');
  });
});
