import { describe, expect, it } from 'vitest';
import {
  emmaSyncHealthReport,
  regularSaverPlanReport,
  savingsCoverageAudit,
  suggestTopMerchantRules,
} from './finance-audit-helpers';

describe('finance audit helpers (PRJ-2071..2074)', () => {
  it('flags missing external refs, duplicates, uncategorised rows, and stale sources (PRJ-2071)', () => {
    const report = emmaSyncHealthReport({
      todayOn: '2026-12-24',
      staleAfterDays: 14,
      rows: [
        { id: '1', source: 'emma', externalRef: null, categoryId: null, postedOn: '2026-12-01', amountPence: -500, description: 'Coffee' },
        { id: '2', source: 'emma', externalRef: null, categoryId: null, postedOn: '2026-12-01', amountPence: -500, description: 'Coffee' },
        { id: '3', source: 'emma', externalRef: 'ext-3', categoryId: 'cat-1', postedOn: '2026-12-10', amountPence: -2000, description: 'Groceries' },
      ],
      sourceLastImportedOn: { chase: '2026-11-30', monzo: '2026-12-22' },
    });

    expect(report.missingExternalRefCount).toBe(2);
    expect(report.uncategorisedCount).toBe(2);
    expect(report.duplicateGroupCount).toBe(1);
    expect(report.duplicateRowCount).toBe(1);
    expect(report.staleSources.map((s) => s.source)).toEqual(['chase']);
  });

  it('tracks missed deposits, planned contributions, and maturity actions (PRJ-2072)', () => {
    const [saver] = regularSaverPlanReport({
      todayOn: '2026-12-24',
      savers: [
        {
          id: 'rs-1',
          name: 'Regular Saver',
          maturesOn: '2027-01-31',
          monthlyCapPence: 25_000,
          postedByMonth: { '2026-10': 25_000 },
          plannedByMonth: { '2026-11': 25_000 },
          expectedMonths: ['2026-10', '2026-11', '2026-12'],
          isTaxPot: true,
        },
      ],
    });

    expect(saver?.missedMonths).toEqual(['2026-12']);
    expect(saver?.plannedMonths).toEqual(['2026-11']);
    expect(saver?.maturityActionNeeded).toBe(true);
    expect(saver?.isTaxPot).toBe(true);
  });

  it('suggests top uncategorised merchants and excludes transfers from totals (PRJ-2073)', () => {
    const result = suggestTopMerchantRules({
      transactions: [
        { merchant: 'Tesco', categoryId: null, amountPence: -3_000 },
        { merchant: 'tesco', categoryId: null, amountPence: -2_000 },
        { merchant: 'Savings Move', categoryId: 't-1', categoryKind: 'transfer', amountPence: -50_000 },
        { merchant: 'Client Pay', categoryId: 'i-1', categoryKind: 'income', amountPence: 100_000 },
      ],
    });

    expect(result.suggestions[0]).toEqual({ merchant: 'tesco', count: 2, absTotalPence: 5_000 });
    expect(result.totalsExcludingTransfers).toEqual({
      spendingOutPence: 5_000,
      incomeInPence: 100_000,
      netCashflowPence: 95_000,
      excludedTransferAbsPence: 50_000,
    });
  });

  it('flags funded ISA mismatch, interest variance, PSA bps, and ungrouped FSCS licences (PRJ-2074)', () => {
    const audit = savingsCoverageAudit({
      isaUsedPence: 0,
      isaLimitPence: 2_000_000,
      fundedIsaAccountCount: 1,
      postedInterestPence: 25_000,
      accruedEstimatePence: 40_000,
      psaAllowancePence: 100_000,
      providers: [
        { id: 'p-1', name: 'Monzo', licenceGroup: null },
        { id: 'p-2', name: 'HSBC', licenceGroup: 'hsbc-uk' },
      ],
    });

    expect(audit.isaMismatchWarning).toBe(true);
    expect(audit.accruedEstimated).toBe(true);
    expect(audit.interestVariancePence).toBe(15_000);
    expect(audit.psaCoverageBps).toBe(2_500);
    expect(audit.ungroupedProviders).toEqual(['Monzo']);
  });
});
