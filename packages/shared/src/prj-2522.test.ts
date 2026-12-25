import { describe, expect, it } from 'vitest';
import {
  billAllocationSchema,
  billConfigSchema,
  billOccurrences,
  billOverrideSchema,
} from './bills';

describe('PRJ-2522 bills reconciliation-only and superseded occurrences', () => {
  it('accepts reconciledOnly allocations with no ledger evidence', () => {
    const parsed = billAllocationSchema.parse({
      id: 'alloc-1',
      userId: 'user-1',
      occurrenceId: 'rev-1:0',
      transactionId: null,
      creditEntryId: null,
      reconciledOnly: true,
      amountPence: 949,
      kind: 'payment',
    });
    expect(parsed.reconciledOnly).toBe(true);
    expect(parsed.transactionId).toBeNull();
    expect(parsed.creditEntryId).toBeNull();

    expect(() =>
      billAllocationSchema.parse({
        id: 'alloc-2',
        userId: 'user-1',
        occurrenceId: 'rev-1:0',
        transactionId: 'tx-1',
        creditEntryId: null,
        reconciledOnly: true,
        amountPence: 949,
        kind: 'payment',
      })
    ).toThrow(/Choose one payment source/);

    expect(() =>
      billAllocationSchema.parse({
        id: 'alloc-3',
        userId: 'user-1',
        occurrenceId: 'rev-1:0',
        transactionId: null,
        creditEntryId: null,
        reconciledOnly: false,
        amountPence: 949,
        kind: 'payment',
      })
    ).toThrow(/Choose one payment source/);
  });

  it('excludes superseded occurrences from billOccurrences()', () => {
    const cfg = billConfigSchema.parse({
      anchorOn: '2026-12-23',
      frequency: 'months',
      interval: 1,
      amountPence: 2999,
    });
    const base = {
      bills: [
        { id: 'bill-1', userId: 'user-1', name: 'PureGym', type: 'subscription' as const, version: 1, archivedAt: null },
      ],
      revisions: [
        { id: 'rev-1', userId: 'user-1', billId: 'bill-1', effectiveFrom: '2026-01-01', config: cfg },
      ],
      overrides: [
        billOverrideSchema.parse({
          id: 'rev-1:0',
          userId: 'user-1',
          billId: 'bill-1',
          revisionId: 'rev-1',
          ordinal: 0,
          originalOn: '2026-12-23',
          dueOn: '2026-12-23',
          amountPence: 2999,
          disposition: 'superseded',
          settled: false,
          note: null,
        }),
      ],
      allocations: [],
      attention: [],
    };
    const occs = billOccurrences(base, '2026-12-01', '2026-12-31', '2026-12-25');
    expect(occs).toEqual([]);
  });
});
