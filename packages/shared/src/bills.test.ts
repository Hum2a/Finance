import { describe, expect, it } from 'vitest';
import {
  billConfigSchema,
  billDates,
  billMatches,
  billOccurrences,
  billReserve,
  billSummary,
  billsCalendar,
  recurringBillCandidates,
  type BillsWorkspace,
} from './bills';
const config = billConfigSchema.parse({ anchorOn: '2026-01-31', amountPence: 1000 });
const data = (): BillsWorkspace => ({
  asOf: '2026-10-04',
  bills: [
    { id: 'bill', userId: 'owner', name: 'Broadband', type: 'bill', version: 1, archivedAt: null },
  ],
  revisions: [{ id: 'rev', userId: 'owner', billId: 'bill', effectiveFrom: '2026-01-31', config }],
  overrides: [],
  allocations: [],
  evidence: [],
  evidenceTruncated: false,
  attention: [],
});
describe('bill schedules and settlement', () => {
  it('scopes saved history to the selected commitments while retaining included archived history', () => {
    const d = data();
    d.bills.push({ ...d.bills[0]!, id: 'other', archivedAt: '2026-09-01T00:00:00Z' });
    d.revisions.push({ ...d.revisions[0]!, id: 'other-rev', billId: 'other' });
    d.overrides.push({
      id: 'other-rev:9',
      userId: 'owner',
      billId: 'other',
      revisionId: 'other-rev',
      ordinal: 9,
      originalOn: '2026-10-31',
      dueOn: '2026-10-31',
      amountPence: 9000,
      disposition: 'normal',
      settled: false,
      note: null,
    });
    const all = billOccurrences(d, '2026-10-01', '2026-10-31', d.asOf);
    expect(all).toHaveLength(2);
    expect(billSummary(all).expectedPence).toBe(10000);
    const selected = billOccurrences(
      { ...d, bills: d.bills.filter((b) => b.id === 'bill') },
      '2026-10-01',
      '2026-10-31',
      d.asOf,
    );
    expect(selected).toHaveLength(1);
    expect(billSummary(selected).expectedPence).toBe(1000);
  });
  it('keeps unknown invoice totals explicit even after full settlement', () => {
    const d = data();
    d.revisions[0]!.config = { ...config, amountPence: null };
    d.overrides = [
      {
        id: 'rev:9',
        userId: 'owner',
        billId: 'bill',
        revisionId: 'rev',
        ordinal: 9,
        originalOn: '2026-10-31',
        dueOn: '2026-10-31',
        amountPence: null,
        disposition: 'normal',
        settled: true,
        note: null,
      },
    ];
    d.allocations = [
      {
        id: 'paid',
        userId: 'owner',
        occurrenceId: 'rev:9',
        transactionId: 'receipt',
        creditEntryId: null,
        amountPence: 1200,
        kind: 'payment',
      },
    ];
    expect(billSummary(billOccurrences(d, '2026-10-01', '2026-10-31', d.asOf))).toMatchObject({
      paidPence: 1200,
      remainingPence: 0,
      expectedUnknownCount: 1,
      unknownCount: 0,
    });
  });
  it('suggests annual reserves from the personal share minus explicit earmarks in calendar saving periods', () => {
    const d = data();
    d.revisions[0]!.config = {
      ...config,
      anchorOn: '2027-10-04',
      frequency: 'years',
      amountPence: 12000,
      shareBps: 5000,
      reservePence: 1000,
    };
    d.revisions[0]!.effectiveFrom = '2027-10-04';
    const row = billOccurrences(d, '2027-10-04', '2027-10-04', d.asOf)[0]!;
    expect(billReserve(row, '2026-10-04')).toMatchObject({
      personalPence: 6000,
      neededPence: 5000,
      months: 12,
      monthlyPence: 417,
    });
    expect(billReserve({ ...row, amountPence: null }, '2026-10-04').monthlyPence).toBeNull();
    expect(
      billReserve({ ...row, config: { ...row.config, reservePence: 10000 } }, '2026-10-04')
        .neededPence,
    ).toBe(0);
  });
  it('retains a 31st anchor across February, leap years and revisions', () => {
    expect(billDates(config, '2026-01-01', '2026-03-31').map((r) => r.dueOn)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
    expect(
      billDates(
        { ...config, anchorOn: '2024-02-29', frequency: 'years' },
        '2027-01-01',
        '2028-12-31',
      ).map((r) => r.dueOn),
    ).toEqual(['2027-02-28', '2028-02-29']);
    expect(
      billDates(
        { ...config, anchorOn: '2026-01-10', monthEnd: true },
        '2026-01-01',
        '2026-03-31',
      ).map((r) => r.dueOn),
    ).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
  });
  it('distinguishes four-weekly from monthly, with exact finite instalments', () => {
    expect(
      billDates(
        { ...config, frequency: 'weeks', interval: 4, anchorOn: '2026-01-01' },
        '2026-01-01',
        '2026-12-31',
      ),
    ).toHaveLength(14);
    expect(
      billDates(
        {
          ...config,
          frequency: 'dates',
          dates: [
            { dueOn: '2026-04-02', amountPence: 10000 },
            { dueOn: '2026-06-02', amountPence: 9900 },
          ],
        },
        '2026-01-01',
        '2026-12-31',
      ).map((r) => r.amountPence),
    ).toEqual([10000, 9900]);
    expect(billDates({ ...config, frequency: 'once' }, '2026-01-01', '2026-12-31')).toHaveLength(1);
  });
  it('does not drift a daily schedule when starting far after its anchor or across DST', () => {
    const c = { ...config, anchorOn: '2000-01-01', frequency: 'days' as const };
    expect(billDates(c, '2026-10-24', '2026-10-26').map((r) => r.dueOn)).toEqual([
      '2026-10-24',
      '2026-10-25',
      '2026-10-26',
    ]);
    expect(() => billDates(c, '2026-01-01', '2029-01-01')).toThrow('two years');
  });
  it('excludes pause/cancellation dates without inventing catch-up receipts', () => {
    const c = {
      ...config,
      pauseFrom: '2026-02-01',
      pauseUntil: '2026-03-31',
      cancellation: 'confirmed' as const,
      cancellationOn: '2026-05-01',
    };
    expect(billDates(c, '2026-01-01', '2026-12-31').map((r) => r.dueOn)).toEqual([
      '2026-01-31',
      '2026-04-30',
    ]);
  });
  it('separates a free trial, unknown amount and unconfirmed collection', () => {
    const d = data();
    d.revisions[0]!.config = { ...config, amountPence: null };
    const rows = billOccurrences(d, '2026-09-01', '2026-10-31', d.asOf);
    expect(rows.map((r) => r.status)).toEqual(['needs_confirmation', 'upcoming']);
    expect(billSummary(rows)).toMatchObject({ remainingPence: 0, unknownCount: 2 });
    d.revisions[0]!.config = { ...config, trialEndsOn: '2026-09-30' };
    expect(billOccurrences(d, '2026-09-01', '2026-09-30', d.asOf)[0]).toMatchObject({
      amountPence: 0,
      status: 'waived',
    });
  });
  it('handles partial/overpayments and explicitly settled variable invoices', () => {
    const d = data(),
      id = 'rev:8';
    d.overrides = [
      {
        id,
        billId: 'bill',
        userId: 'owner',
        revisionId: 'rev',
        ordinal: 8,
        originalOn: '2026-09-30',
        dueOn: '2026-09-30',
        amountPence: 1000,
        disposition: 'normal',
        settled: false,
        note: null,
      },
    ];
    d.allocations = [
      {
        id: 'a',
        userId: 'owner',
        occurrenceId: id,
        transactionId: 'receipt',
        creditEntryId: null,
        amountPence: 700,
        kind: 'payment',
      },
    ];
    const rows = () => billOccurrences(d, '2026-09-01', '2026-09-30', d.asOf);
    expect(rows()[0]).toMatchObject({ paidPence: 700, remainingPence: 300, status: 'partial' });
    d.overrides[0]!.settled = true;
    expect(rows()[0].status).toBe('paid');
    d.allocations.push({ ...d.allocations[0]!, id: 'refund', amountPence: 200, kind: 'refund' });
    expect(rows()[0]).toMatchObject({ status: 'paid', refundsPence: 200 });
    d.allocations = [];
    expect(rows()[0].status).toBe('needs_confirmation');
  });
  it('keeps actual history and date overrides across price changes and archive', () => {
    const d = data();
    d.revisions.push({
      id: 'new',
      billId: 'bill',
      userId: 'owner',
      effectiveFrom: '2026-10-01',
      config: { ...config, amountPence: 1500 },
    });
    expect(
      billOccurrences(d, '2026-09-01', '2026-10-31', d.asOf).map((r) => r.amountPence),
    ).toEqual([1000, 1500]);
    d.overrides.push({
      id: 'rev:8',
      billId: 'bill',
      userId: 'owner',
      revisionId: 'rev',
      ordinal: 8,
      originalOn: '2026-09-30',
      dueOn: '2026-10-03',
      amountPence: 900,
      disposition: 'normal',
      settled: false,
      note: null,
    });
    expect(
      billOccurrences(d, '2026-10-01', '2026-10-31', d.asOf).map((r) => r.amountPence),
    ).toEqual([900, 1500]);
    d.bills[0]!.archivedAt = '2026-10-04T00:00:00Z';
    expect(billOccurrences(d, '2026-10-01', '2026-10-31', d.asOf)).toHaveLength(1);
  });
  it('suggests evidence by merchant, date and source without using allocated funds', () => {
    const d = data(),
      row = billOccurrences(d, '2026-09-01', '2026-09-30', d.asOf)[0]!;
    row.config = { ...row.config, source: { kind: 'account', id: 'cash' } };
    const evidence = [
      {
        id: 'e',
        kind: 'account' as const,
        sourceId: 'cash',
        postedOn: '2026-10-01',
        amountPence: 1000,
        merchant: 'BROADBAND',
        categoryId: null,
        eligible: true,
      },
    ];
    expect(billMatches(row, d.bills[0]!, evidence, [])).toHaveLength(1);
    expect(
      billMatches(row, d.bills[0]!, evidence, [
        {
          id: 'a',
          userId: 'owner',
          occurrenceId: 'other',
          transactionId: 'e',
          creditEntryId: null,
          amountPence: 1000,
          kind: 'payment',
        },
      ]),
    ).toHaveLength(0);
    expect(
      billMatches(row, d.bills[0]!, [{ ...evidence[0]!, sourceId: 'other' }], []),
    ).toHaveLength(0);
  });
  it('explains repeat patterns while leaving ambiguous same-day products alone', () => {
    const rows = ['2026-07-31', '2026-08-31', '2026-09-30'].map((date, i) => ({
      id: `${i}`,
      kind: 'account' as const,
      sourceId: 'cash',
      postedOn: date,
      amountPence: 1000,
      merchant: 'Streaming',
      categoryId: null,
      eligible: true,
    }));
    expect(recurringBillCandidates(rows)[0]).toMatchObject({
      frequency: 'months',
      count: 3,
      confidence: 'Stronger pattern',
    });
    expect(
      recurringBillCandidates(
        rows.map((r) => ({ ...r, merchant: 'Long bank description '.repeat(20) })),
      )[0]!.key,
    ).toHaveLength(16);
    expect(
      recurringBillCandidates([...rows, { ...rows[0]!, id: 'different product' }]),
    ).toHaveLength(0);
    expect(
      recurringBillCandidates(
        rows.map((r, i) => ({ ...r, postedOn: ['2026-07-01', '2026-07-29', '2026-08-26'][i]! })),
      )[0],
    ).toMatchObject({ frequency: 'weeks', interval: 4 });
  });
  it('exports stable date-only calendar events with escaped text and reminders', () => {
    const d = data(),
      rows = billOccurrences(d, '2026-10-01', '2026-10-31', d.asOf);
    const ics = billsCalendar(
      rows,
      new Map([['bill', 'Broadband, home; plan\nnext']]),
      '20261004T120000Z',
    );
    expect(ics).toContain('DTSTART;VALUE=DATE:20261031');
    expect(ics).toContain('Broadband\\, home\\; plan\\nnext');
    expect(ics).toContain('TRIGGER:-P7D');
    expect(ics).toContain('UID:rev:9@finance.humza.website');
  });
  it('rejects invalid ranges, unsafe links and conflicting instalments', () => {
    for (const patch of [
      { amountPence: 1.5 },
      { interval: 0 },
      { minPence: 2000, maxPence: 1000 },
      { url: 'javascript:alert(1)' },
      { cancellation: 'confirmed' },
      { frequency: 'dates', dates: [] },
    ])
      expect(billConfigSchema.safeParse({ ...config, ...patch }).success).toBe(false);
  });
});
