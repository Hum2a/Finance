import { describe, expect, it } from 'vitest';
import {
  cpiLabel,
  formatSignedRate,
  formatSignedPercent,
  inflationFactor,
  latestCpi,
  parseOnsCpiJson,
  parseSignedPercent,
  realGrowthPence,
  realRateBps,
} from './real-returns';
import { referenceRateCreateSchema } from './rate-gap';

describe('realRateBps (Fisher)', () => {
  it('matches known values', () => {
    // (1.05 / 1.03) − 1 = 1.9417…% → 194 bps
    expect(realRateBps(500, 300)).toBe(194);
    // (1.04 / 1.02) − 1 = 1.9608…% → 196 bps
    expect(realRateBps(400, 200)).toBe(196);
    expect(realRateBps(300, 300)).toBe(0);
  });

  it('is negative when inflation beats the rate', () => {
    // (1.01 / 1.031) − 1 = −2.0369…% → −204 bps
    expect(realRateBps(100, 310)).toBe(-204);
    // Deflation lifts the real rate: (1.02 / 0.999) − 1 = 2.1021…%
    expect(realRateBps(200, -10)).toBe(210);
  });

  it('returns null when CPI or the rate is missing', () => {
    expect(realRateBps(500, null)).toBeNull();
    expect(realRateBps(null, 300)).toBeNull();
  });
});

describe('CPI data', () => {
  const rows = [
    { kind: 'cpi_annual', rateBps: 290, effectiveFrom: '2026-07-01' },
    { kind: 'cpi_annual', rateBps: 310, effectiveFrom: '2026-08-01' },
    { kind: 'boe_base', rateBps: 375, effectiveFrom: '2026-08-07' },
  ];

  it('picks the latest month and labels it', () => {
    const latest = latestCpi(rows, '2026-10-02')!;
    expect(latest.rateBps).toBe(310);
    expect(cpiLabel(latest)).toBe('CPI 3.1% (August 2026)');
    expect(formatSignedPercent(-10)).toBe('-0.1%');
    expect(formatSignedPercent(200)).toBe('2%');
  });

  it('parses the ONS time-series JSON and signed percentages', () => {
    expect(
      parseOnsCpiJson({
        months: [
          { date: '2026 AUG', value: '3.1' },
          { date: '2015 APR', value: '-0.1' },
          { date: 'bad', value: '1' },
        ],
      }),
    ).toEqual([
      { effectiveFrom: '2015-04-01', rateBps: -10 },
      { effectiveFrom: '2026-08-01', rateBps: 310 },
    ]);
    expect(parseOnsCpiJson('<html>')).toEqual([]);
    expect(parseSignedPercent('2.75%')).toBe(275);
    expect(parseSignedPercent('abc')).toBeNull();
  });

  it('allows negative CPI but not a negative base rate, and pins CPI to the first of the month', () => {
    expect(referenceRateCreateSchema.safeParse({ kind: 'cpi_annual', rateBps: -10, effectiveFrom: '2015-04-01' }).success).toBe(true);
    expect(referenceRateCreateSchema.safeParse({ kind: 'boe_base', rateBps: -10, effectiveFrom: '2015-04-01' }).success).toBe(false);
    expect(referenceRateCreateSchema.safeParse({ kind: 'cpi_annual', rateBps: 300, effectiveFrom: '2015-04-15' }).success).toBe(false);
  });
});

describe('real growth', () => {
  it('compounds monthly CPI across a range, or returns null with a gap', () => {
    const rows = [{ kind: 'cpi_annual', rateBps: 1_200, effectiveFrom: '2025-01-01' }];
    expect(inflationFactor(rows, '2025-01-01', '2026-01-01')).toBeCloseTo(1.12, 10);
    expect(inflationFactor(rows, '2024-12-01', '2025-02-01')).toBeNull();
  });

  it('removes deposits before deflating, so deposits never count as returns', () => {
    expect(realGrowthPence({ startPence: 100_000, endPence: 150_000, netDepositsPence: 50_000, inflationFactor: 1 })).toEqual({
      nominalPence: 0,
      realPence: 0,
    });
    const inflated = realGrowthPence({ startPence: 100_000, endPence: 104_000, netDepositsPence: 0, inflationFactor: 1.03 });
    expect(inflated.nominalPence).toBe(4_000);
    // £1,040 in prices 3% higher is worth £1,009.71 of start-of-range money.
    expect(inflated.realPence).toBe(971);
    expect(realGrowthPence({ startPence: 1, endPence: 2, netDepositsPence: 0, inflationFactor: null }).realPence).toBeNull();
  });
});

describe('formatSignedRate', () => {
  it('signs non-zero rates', () => {
    expect(formatSignedRate(194)).toBe('+1.94%');
    expect(formatSignedRate(-204)).toBe('−2.04%');
    expect(formatSignedRate(0)).toBe('0.00%');
  });
});
