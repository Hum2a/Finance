import { describe, expect, it } from 'vitest';
import {
  autoApproveHighConfidenceLines,
  buildSubscribableIcsFeed,
  checkBenchmarkFreshness,
  detectCancellationCandidates,
  lookupCancelUrl,
  mapGenericImportRows,
  suggestFreelanceCategory,
  summariseFreelanceExpenses,
  summariseStatementReview,
  verifyCancellationEvidence,
} from './index';

describe('import-mapper (PRJ-2093)', () => {
  it('maps GBP and non-GBP rows with FX conversion and reports missing FX rate', () => {
    const res = mapGenericImportRows(
      [
        { Date: '24/12/2026', Desc: 'Coffee', Amt: '-3.50', Cur: 'GBP' },
        { Date: '2026-12-23', Desc: 'Cloud', Amt: '-10.00', Cur: 'USD' },
        { Date: '2026-12-22', Desc: 'Bad FX', Amt: '-5.00', Cur: 'JPY' },
      ],
      { date: 'Date', description: 'Desc', amount: 'Amt', currency: 'Cur' },
      { USD: 0.8 },
    );
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]?.amountPence).toBe(-350);
    expect(res.rows[1]).toMatchObject({ amountPence: -800, fxApplied: true, originalCurrency: 'USD' });
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]?.reason).toContain('JPY');
  });
});

describe('statement-review (PRJ-2097)', () => {
  it('auto-approves high confidence lines, rejects duplicates, and summarises commit readiness', () => {
    const lines = autoApproveHighConfidenceLines([
      { id: '1', date: '2026-12-01', label: 'Salary', amountPence: 300_000, confidence: 0.99, decision: 'pending' },
      { id: '2', date: '2026-12-02', label: 'Dup', amountPence: -1000, confidence: 0.99, decision: 'pending', duplicateOfId: 'x1' },
      { id: '3', date: '2026-12-03', label: 'Fuzzy', amountPence: -500, confidence: 0.7, decision: 'pending' },
    ]);
    const summary = summariseStatementReview('card_statement', lines);
    expect(summary).toMatchObject({
      approvedCount: 1,
      rejectedCount: 1,
      pendingCount: 1,
      lowConfidenceCount: 1,
      duplicateCount: 1,
      canCommit: false,
      approvedTotalPence: 300_000,
    });
  });
});

describe('calendar-feed (PRJ-2098)', () => {
  it('renders RFC 5545 all-day Europe/London VCALENDAR feed', () => {
    const ics = buildSubscribableIcsFeed(
      [{ uid: 'bill-1', date: '2026-12-28', summary: 'Rent', amountPence: 120_000, kind: 'bill', description: 'Standing order' }],
      { generatedAtIso: '2026-12-24T12:00:00.000Z', refreshIntervalHours: 6 },
    );
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('X-WR-TIMEZONE:Europe/London');
    expect(ics).toContain('SUMMARY:Rent (£1\\,200.00)');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261228');
    expect(ics).toContain('END:VCALENDAR');
  });
});

describe('benchmarks (PRJ-2109)', () => {
  it('warns on stale reference rates and flags critical when > 2x max age', () => {
    const warnings = checkBenchmarkFreshness(
      [
        { code: 'boe_bank_rate', rateBps: 450, effectiveDate: '2026-12-01', fetchedDate: '2026-12-20', source: 'BoE' },
        { code: 'sonia', rateBps: 445, effectiveDate: '2026-12-01', fetchedDate: '2026-12-01', source: 'BoE' },
      ],
      '2026-12-24',
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ code: 'sonia', severity: 'critical' });
  });
});

describe('freelance-expenses (PRJ-2119)', () => {
  it('suggests categories and totals missing receipts', () => {
    expect(suggestFreelanceCategory('Cloudflare')).toBe('hosting_cloud');
    expect(suggestFreelanceCategory('Figma')).toBe('software');
    expect(suggestFreelanceCategory('Local Cafe')).toBe('other');

    const s = summariseFreelanceExpenses([
      { id: 'e1', date: '2026-12-01', merchant: 'Cloudflare', amountPence: 2000, category: 'hosting_cloud', hasReceipt: true, taxDeductible: true },
      { id: 'e2', date: '2026-12-02', merchant: 'Trainline', amountPence: 4500, category: 'travel', hasReceipt: false, taxDeductible: true },
    ]);
    expect(s).toMatchObject({
      totalPence: 6500,
      deductiblePence: 6500,
      missingReceiptCount: 1,
      missingReceiptPence: 4500,
    });
  });
});

describe('subscription-assistant (PRJ-2149)', () => {
  it('detects recurring candidates, finds cancel URLs, and verifies cancellation evidence', () => {
    expect(lookupCancelUrl('Google AI Pro')).toBe('https://one.google.com/settings');
    const candidates = detectCancellationCandidates([
      { id: 'c1', merchant: 'Spotify', date: '2026-11-01', amountPence: -1199 },
      { id: 'c2', merchant: 'Spotify', date: '2026-12-01', amountPence: -1199 },
    ]);
    expect(candidates[0]).toMatchObject({ merchant: 'Spotify', annualEstimatePence: 14_388 });

    expect(
      verifyCancellationEvidence('Spotify', '2026-11-01', [{ id: 'c2', merchant: 'Spotify', date: '2026-12-01', amountPence: -1199 }], '2026-12-24').status,
    ).toBe('unexpected_charge');
    expect(verifyCancellationEvidence('Spotify', '2026-11-01', [], '2026-12-24').status).toBe('verified');
  });
});
