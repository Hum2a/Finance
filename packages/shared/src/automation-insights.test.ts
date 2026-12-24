import { describe, expect, it } from 'vitest';
import {
  dataFreshnessScore,
  detectDuplicateCharges,
  detectSubscriptionPriceChanges,
  matchInvoicePayments,
  normaliseMerchant,
  paydayPlanVsActual,
  realTermForecast,
  suggestCategoryFromHistory,
} from './automation-insights';

describe('automation-insights', () => {
  it('normalises merchants and suggests categories from history', () => {
    expect(normaliseMerchant('CARD PURCHASE WWW.OPENAI.COM 12/24')).toBe('openai');
    const sug = suggestCategoryFromHistory('OpenAI 01/25', [
      { description: 'WWW.OPENAI.COM 11/24', categoryId: 'ai' },
      { description: 'OpenAI 12/24', categoryId: 'ai' },
    ]);
    expect(sug).toEqual({ categoryId: 'ai', confidenceBps: 10_000, matches: 2 });
  });

  it('detects subscription price changes and duplicate charges', () => {
    const changes = detectSubscriptionPriceChanges([
      { billId: 'g-ai', paidOn: '2026-12-23', amountPence: 1_899 },
      { billId: 'g-ai', paidOn: '2027-01-23', amountPence: 3_519 },
    ]);
    expect(changes[0]?.deltaPence).toBe(1_620);

    const dupes = detectDuplicateCharges([
      { id: 't1', description: 'Google AI Pro', postedOn: '2026-12-20', amountPence: -1_899 },
      { id: 't2', description: 'Google AI Pro', postedOn: '2026-12-21', amountPence: -1_899 },
      { id: 't3', description: 'Google AI Pro', postedOn: '2027-01-20', amountPence: -1_899 },
    ]);
    expect(dupes).toHaveLength(1);
    expect(dupes[0]).toMatchObject({ firstId: 't1', duplicateId: 't2', daysApart: 1 });
  });

  it('reconciles payday plan vs actual and computes freshness score', () => {
    expect(
      paydayPlanVsActual([
        { bucket: 'Bills', plannedPence: 35_000, actualPence: 35_286 },
        { bucket: 'Tax', plannedPence: 20_000, actualPence: 20_000 },
      ])
    ).toMatchObject({ totalPlannedPence: 55_000, totalActualPence: 55_286, totalVariancePence: 286 });

    expect(
      dataFreshnessScore([
        { id: 'a1', daysSinceUpdate: 2 },
        { id: 'a2', daysSinceUpdate: 45 },
        { id: 'a3', daysSinceUpdate: null },
      ])
    ).toEqual({ score: 33, freshCount: 1, staleCount: 1, missingCount: 1, totalCount: 3 });
  });

  it('computes real-term forecast and matches unique invoice payments', () => {
    const fc = realTermForecast({
      openingPence: 1_000_000,
      annualContributionPence: 100_000,
      nominalAerBps: 500,
      inflationCpiBps: 250,
      years: 5,
    });
    expect(fc.nominalClosingPence).toBeGreaterThan(fc.realClosingPence);
    expect(fc.realRateBps).toBe(244);

    const matches = matchInvoicePayments({
      invoices: [{ id: 'inv-1', number: 'INV-001', amountPence: 250_000, issuedOn: '2026-12-01' }],
      transactions: [
        { id: 'tx-1', amountPence: 250_000, postedOn: '2026-12-15', description: 'ACME LTD FPS' },
        { id: 'tx-2', amountPence: -5_000, postedOn: '2026-12-16', description: 'Coffee' },
      ],
    });
    expect(matches).toEqual([{ invoiceId: 'inv-1', transactionId: 'tx-1', amountPence: 250_000, daysToPay: 14 }]);
  });
});
