import { describe, expect, it } from 'vitest';
import {
  COMMAND_PALETTE_ACTIONS,
  DEFAULT_DASHBOARD_WIDGETS,
  FINANCE_MOBILE_NAV,
  FINANCE_PWA_SHORTCUTS,
  compareReportPeriods,
  evaluateOnboardingChecklist,
  evaluateShareLinkAccess,
  evaluateTrashItems,
  formatPenceWithPrivacy,
  meetsWcagAa,
  orderedVisibleWidgets,
  partitionBulkRestore,
  searchFinanceDocuments,
  valueManualAssetsInGbpPence,
  wcagContrastRatio,
} from './index';

describe('global-search (PRJ-2124)', () => {
  it('ranks exact and prefix matches across docs and command palette actions', () => {
    const res = searchFinanceDocuments([...COMMAND_PALETTE_ACTIONS], 'quick');
    expect(res[0]?.id).toBe('act-quick-update');
    expect(searchFinanceDocuments([...COMMAND_PALETTE_ACTIONS], '   ')).toEqual([]);
  });
});

describe('onboarding (PRJ-2125)', () => {
  it('computes progress percentage and completion status', () => {
    const s = evaluateOnboardingChecklist({
      accountCount: 1,
      balanceSnapshotCount: 1,
      billCount: 0,
      importedTransactionCount: 1,
      categoryRuleCount: 0,
      goalCount: 0,
      notificationsConfigured: false,
    });
    expect(s.completedCount).toBe(3);
    expect(s.isComplete).toBe(false);
    expect(s.percentComplete).toBe(43);
  });
});

describe('navigation-shortcuts (PRJ-2126)', () => {
  it('exposes quick-update in primary mobile nav and PWA shortcuts', () => {
    expect(FINANCE_MOBILE_NAV.filter((n) => n.primaryMobile).map((n) => n.id)).toContain('quick-update');
    expect(FINANCE_PWA_SHORTCUTS.length).toBeGreaterThanOrEqual(3);
  });
});

describe('trash-undo (PRJ-2128)', () => {
  it('evaluates retention eligibility and partitions bulk restore', () => {
    const items = [
      { id: 'a1', entityType: 'bill' as const, label: 'Old bill', archivedDate: '2026-11-01', purgeAfterDays: 30 },
      { id: 'a2', entityType: 'goal' as const, label: 'New goal', archivedDate: '2026-12-20', purgeAfterDays: 30 },
    ];
    const evaluated = evaluateTrashItems(items, '2026-12-24');
    expect(evaluated[0]).toMatchObject({ id: 'a1', purgeEligible: true, daysUntilPurge: 0 });
    expect(partitionBulkRestore(items, ['a2']).restoreIds).toEqual(['a2']);
  });
});

describe('a11y-checks (PRJ-2129)', () => {
  it('calculates WCAG contrast ratio accurately', () => {
    expect(wcagContrastRatio('#000000', '#ffffff')).toBe(21);
    expect(meetsWcagAa('#000000', '#ffffff')).toBe(true);
    expect(meetsWcagAa('#777777', '#888888')).toBe(false);
  });
});

describe('dashboard-widgets (PRJ-2130)', () => {
  it('orders visible widgets and masks pence in privacy mode', () => {
    expect(orderedVisibleWidgets(DEFAULT_DASHBOARD_WIDGETS)[0]).toBe('net_worth');
    expect(formatPenceWithPrivacy(123_456, true)).toBe('£••••');
    expect(formatPenceWithPrivacy(123_456, false)).toBe('£1,234.56');
  });
});

describe('manual-assets (PRJ-2131)', () => {
  it('converts multi-currency holdings and lists missing FX currencies', () => {
    const res = valueManualAssetsInGbpPence(
      [
        { id: 'h1', name: 'Flat', kind: 'property', currency: 'GBP', valueMinor: 25_000_000, valuedDate: '2026-12-01' },
        { id: 'h2', name: 'ETF', kind: 'investment', currency: 'USD', valueMinor: 1_000_000, valuedDate: '2026-12-01' },
        { id: 'h3', name: 'EUR cash', kind: 'other', currency: 'EUR', valueMinor: 500_000, valuedDate: '2026-12-01' },
      ],
      { USD: 0.8 },
    );
    expect(res.totalGbpPence).toBe(25_800_000);
    expect(res.missingFxCurrencies).toEqual(['EUR']);
  });
});

describe('share-links (PRJ-2132)', () => {
  it('enforces expiry, revocation, view limits, and scopes', () => {
    const link = {
      id: 'sl1',
      scopes: ['net_worth', 'savings'] as const,
      expiresAt: '2026-12-31T00:00:00.000Z',
      readOnly: true as const,
      maxViews: 5,
      viewCount: 2,
    };
    expect(evaluateShareLinkAccess(link, 'net_worth', '2026-12-24T12:00:00.000Z').allowed).toBe(true);
    expect(evaluateShareLinkAccess(link, 'bills', '2026-12-24T12:00:00.000Z').reason).toBe('scope_denied');
    expect(evaluateShareLinkAccess({ ...link, viewCount: 5 }, 'net_worth', '2026-12-24T12:00:00.000Z').reason).toBe('view_limit_reached');
    expect(evaluateShareLinkAccess(link, 'net_worth', '2027-01-02T00:00:00.000Z').reason).toBe('expired');
  });
});

describe('report-pack (PRJ-2133)', () => {
  it('compares periods with integer pence deltas and savings rate bps', () => {
    const cmp = compareReportPeriods(
      { label: 'Dec 2026', fromDate: '2026-12-01', toDate: '2026-12-31', incomePence: 400_000, spendingPence: 250_000, interestEarnedPence: 12_000, endingNetWorthPence: 5_000_000 },
      { label: 'Nov 2026', fromDate: '2026-11-01', toDate: '2026-11-30', incomePence: 400_000, spendingPence: 300_000, interestEarnedPence: 10_000, endingNetWorthPence: 4_850_000 },
    );
    expect(cmp.delta).toMatchObject({
      incomeDeltaPence: 0,
      spendingDeltaPence: -50_000,
      interestDeltaPence: 2_000,
      netWorthDeltaPence: 150_000,
      savingsRateBps: 3_750,
      previousSavingsRateBps: 2_500,
    });
  });
});
