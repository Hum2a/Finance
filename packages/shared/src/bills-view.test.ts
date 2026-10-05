import { describe, expect, it } from 'vitest';
import { billConfigSchema, type BillOccurrence } from './bills';
import {
  billInsights,
  billViewPreferencesSchema,
  billUpcomingWindow,
  compareBillDisplay,
  matchesBillAmount,
} from './bills-view';
const row = (id: string, patch: Partial<BillOccurrence> = {}): BillOccurrence => ({
  id,
  billId: id,
  revisionId: 'rev',
  ordinal: 0,
  originalOn: '2026-10-05',
  dueOn: '2026-10-05',
  amountPence: 1000,
  config: billConfigSchema.parse({ anchorOn: '2026-10-05', amountPence: 1000 }),
  paidPence: 0,
  refundsPence: 0,
  reimbursementsPence: 0,
  remainingPence: 1000,
  status: 'upcoming',
  ...patch,
});
describe('bills display and insights', () => {
  it('includes older unresolved collections but keeps paid history inside the chosen window', () => {
    const rows = [
      row('old-unpaid', { dueOn: '2026-09-01', status: 'needs_confirmation' }),
      row('old-paid', { dueOn: '2026-09-01', status: 'paid' }),
      row('today-paid', { status: 'paid' }),
      row('end', { dueOn: '2026-10-12' }),
      row('later', { dueOn: '2026-10-13' }),
    ];
    expect(billUpcomingWindow(rows, '2026-10-05', 7).map((r) => r.id)).toEqual([
      'old-unpaid',
      'end',
    ]);
    expect(billUpcomingWindow(rows, '2026-10-05', 7, true).map((r) => r.id)).toEqual([
      'old-unpaid',
      'today-paid',
      'end',
    ]);
  });
  it('preserves unknown invoices, separate refunds and exempt collections in each breakdown', () => {
    const config = billConfigSchema.parse({
      anchorOn: '2026-10-05',
      variable: true,
      categoryId: 'utilities',
      essential: true,
      source: { kind: 'card', id: 'card' },
    });
    const stats = billInsights([
      row('paid', {
        amountPence: 1234,
        paidPence: 1234,
        remainingPence: 0,
        refundsPence: 200,
        reimbursementsPence: 300,
        status: 'paid',
      }),
      row('unknown', { config, amountPence: null, remainingPence: null }),
      row('partial', {
        config,
        amountPence: 4567,
        paidPence: 1000,
        remainingPence: 3567,
        status: 'partial',
      }),
      row('waived', { status: 'waived', remainingPence: 0 }),
    ]);
    expect(stats).toMatchObject({
      expectedPence: 5801,
      paidPence: 2234,
      remainingPence: 3567,
      netPaidPence: 1734,
      expectedUnknownCount: 1,
      unknownCount: 1,
      settledCount: 2,
      collectionCount: 4,
      estimatedCount: 2,
    });
    expect(stats.byCategory.find((g) => g.id === 'utilities')).toMatchObject({
      expectedPence: 4567,
      expectedUnknownCount: 1,
    });
    expect(stats.bySource.find((g) => g.id === 'card:card')?.paidPence).toBe(1000);
    expect(stats.byImportance.find((g) => g.id === 'essential')?.expectedPence).toBe(4567);
    expect(stats.byBill).toHaveLength(4);
    expect(billInsights([])).toMatchObject({ collectionCount: 0, netPaidPence: 0, byCategory: [] });
  });
  it('sorts actual amounts with unknown values last and deterministic attention/name/date ordering', () => {
    const items = [
      { id: 'a', name: 'Unknown', amountPence: null, dueOn: null, status: 'upcoming' },
      { id: 'b', name: 'Broadband', amountPence: 9000, dueOn: '2026-10-06', status: 'upcoming' },
      { id: 'c', name: 'Electric', amountPence: 1000, dueOn: '2026-10-05', status: 'failed' },
    ];
    const sorted = (sort: Parameters<typeof compareBillDisplay>[2]) =>
      [...items].sort((a, b) => compareBillDisplay(a, b, sort)).map((r) => r.id);
    expect(sorted('amount_desc')).toEqual(['b', 'c', 'a']);
    expect(sorted('amount_asc')).toEqual(['c', 'b', 'a']);
    expect(sorted('attention')).toEqual(['c', 'b', 'a']);
    expect(sorted('date_desc')).toEqual(['b', 'c', 'a']);
    expect(sorted('name')).toEqual(['b', 'c', 'a']);
  });
  it('uses exact band boundaries and never includes unknown prices in a numeric band', () => {
    expect(matchesBillAmount(1999, 'small')).toBe(true);
    expect(matchesBillAmount(2000, 'small')).toBe(false);
    expect(matchesBillAmount(2000, 'medium')).toBe(true);
    expect(matchesBillAmount(9999, 'medium')).toBe(true);
    expect(matchesBillAmount(10000, 'medium')).toBe(false);
    expect(matchesBillAmount(10000, 'large')).toBe(true);
    expect(matchesBillAmount(null, 'large')).toBe(false);
    expect(matchesBillAmount(null, 'unknown')).toBe(true);
    expect(
      billViewPreferencesSchema.parse({ layout: 'obsolete', horizon: '-1', accent: 1 })
    ).toMatchObject({ layout: 'cards', horizon: '30', accent: 'green' });
  });
});
