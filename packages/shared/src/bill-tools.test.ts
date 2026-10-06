import { describe, expect, it } from 'vitest';
import {
  changeBillAmounts,
  changeSelectedBillInstalments,
  buildBillInstalments,
  billReminders,
} from './bill-tools';
import {
  billConfigSchema,
  billDates,
  billOccurrences,
  billsCalendar,
  type BillsWorkspace,
} from './bills';
const workspace = (patch: Record<string, unknown> = {}): BillsWorkspace => ({
  asOf: '2026-10-05',
  bills: [
    {
      id: 'b',
      userId: 'u',
      name: 'Stream, & watch',
      type: 'subscription',
      version: 1,
      archivedAt: null,
    },
  ],
  revisions: [
    {
      id: 'r',
      userId: 'u',
      billId: 'b',
      effectiveFrom: '2026-01-01',
      config: billConfigSchema.parse({ anchorOn: '2026-01-01', ...patch }),
    },
  ],
  overrides: [],
  allocations: [],
  attention: [],
  evidence: [],
  evidenceTruncated: false,
});
describe('bill amount tools', () => {
  it('repeatedly adjusts different selected installments from their current values', () => {
    const original = ['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01'].map((dueOn) => ({
      dueOn,
      amountPence: 10000,
    }));
    const first = changeSelectedBillInstalments(original, ['2026-11-01', '2027-01-01'], {
      method: 'decrease_percent',
      value: 1000,
    });
    const second = changeSelectedBillInstalments(first, ['2026-12-01', '2027-01-01'], {
      method: 'increase_amount',
      value: 500,
    });
    expect(second.map((row) => row.amountPence)).toEqual([9000, 10500, 9500, 10000]);
    expect(original.map((row) => row.amountPence)).toEqual([10000, 10000, 10000, 10000]);
  });
  it('splits selected dates chronologically and keeps unselected unknowns untouched', () => {
    const rows = [
      { dueOn: '2027-01-01', amountPence: 100 },
      { dueOn: '2026-11-01', amountPence: 100 },
      { dueOn: '2026-12-01', amountPence: null },
    ];
    expect(
      changeSelectedBillInstalments(rows, ['2027-01-01', '2026-11-01'], {
        method: 'split_total',
        value: 101,
      }).map((row) => row.amountPence),
    ).toEqual([50, 51, null]);
    expect(() => changeSelectedBillInstalments(rows, [], { method: 'set', value: 1 })).toThrow();
    expect(() =>
      changeSelectedBillInstalments(
        rows,
        ['2026-11-01'],
        { method: 'set', value: 1 },
        '2026-12-01',
      ),
    ).toThrow();
    expect(() =>
      changeSelectedBillInstalments(rows, ['2028-01-01'], {
        method: 'set',
        value: 1,
      }),
    ).toThrow();
    expect(() =>
      changeSelectedBillInstalments([rows[0]!, rows[0]!], ['2027-01-01'], {
        method: 'set',
        value: 1,
      }),
    ).toThrow();
  });
  it('supports fixed and percentage changes with half-up rounding and unknown preservation', () => {
    expect(
      changeBillAmounts([101, 0, null], {
        method: 'increase_percent',
        value: 5000,
      }),
    ).toEqual([152, 0, null]);
    expect(changeBillAmounts([101], { method: 'decrease_percent', value: 5000 })).toEqual([51]);
    expect(changeBillAmounts([1000, null], { method: 'increase_amount', value: 250 })).toEqual([
      1250,
      null,
    ]);
    expect(changeBillAmounts([1000], { method: 'decrease_amount', value: 250 })).toEqual([750]);
    expect(changeBillAmounts([null, 0, 1200], { method: 'set', value: 123 })).toEqual([
      123, 123, 123,
    ]);
    expect(changeBillAmounts([500], { method: 'decrease_percent', value: 10000 })).toEqual([0]);
  });
  it('splits totals exactly, including totals smaller than the number of instalments', () => {
    expect(changeBillAmounts([null, 100, 0], { method: 'split_total', value: 1000 })).toEqual([
      334, 333, 333,
    ]);
    expect(changeBillAmounts([0, 0, 0], { method: 'split_total', value: 2 })).toEqual([1, 1, 0]);
  });
  it('rejects invalid and overflowing adjustments without clipping', () => {
    expect(() => changeBillAmounts([100], { method: 'decrease_amount', value: 101 })).toThrow();
    expect(() => changeBillAmounts([100], { method: 'decrease_percent', value: 10001 })).toThrow();
    expect(() =>
      changeBillAmounts([2_147_483_647], {
        method: 'increase_percent',
        value: 1,
      }),
    ).toThrow();
    expect(() => changeBillAmounts([100], { method: 'increase_amount', value: 1.1 })).toThrow();
    expect(() => changeBillAmounts([], { method: 'set', value: 10 })).toThrow();
  });
  it('builds changing finite plans from the original month-end/leap anchor', () => {
    expect(
      buildBillInstalments({
        anchorOn: '2028-01-31',
        frequency: 'months',
        interval: 1,
        count: 3,
        amountPence: 10000,
        step: { method: 'decrease_percent', value: 1000 },
      }),
    ).toEqual([
      { dueOn: '2028-01-31', amountPence: 10000 },
      { dueOn: '2028-02-29', amountPence: 9000 },
      { dueOn: '2028-03-31', amountPence: 8100 },
    ]);
    expect(
      buildBillInstalments({
        anchorOn: '2028-02-29',
        frequency: 'years',
        interval: 1,
        count: 5,
        amountPence: null,
      }).map((d) => d.dueOn),
    ).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  });
  it('distinguishes weekly and monthly and rejects negative/oversized plans', () => {
    expect(
      buildBillInstalments({
        anchorOn: '2026-03-28',
        frequency: 'weeks',
        interval: 4,
        count: 3,
        amountPence: 100,
        step: { method: 'increase_amount', value: 1 },
      }),
    ).toEqual([
      { dueOn: '2026-03-28', amountPence: 100 },
      { dueOn: '2026-04-25', amountPence: 101 },
      { dueOn: '2026-05-23', amountPence: 102 },
    ]);
    expect(() =>
      buildBillInstalments({
        anchorOn: '2026-01-01',
        frequency: 'days',
        interval: 1,
        count: 3,
        amountPence: 100,
        step: { method: 'decrease_amount', value: 60 },
      }),
    ).toThrow();
    expect(() =>
      buildBillInstalments({
        anchorOn: '2026-01-01',
        frequency: 'days',
        interval: 1,
        count: 121,
        amountPence: 0,
      }),
    ).toThrow();
  });
});
describe('controllable deadlines and end dates', () => {
  it('defaults old definitions and gives explicit/custom dates priority', () => {
    const d = workspace({
      trialEndsOn: '2026-10-10',
      renewalOn: '2026-11-01',
      noticeDays: 30,
      cancelBy: '2026-10-11',
    });
    expect(billReminders(d, d.asOf).find((r) => r.kind === 'cancel')).toMatchObject({
      date: '2026-10-11',
      label: 'Cancel-by',
      leadDays: 7,
    });
    d.revisions[0]!.config.reminders.cancellationOn = '2026-10-09';
    expect(billReminders(d, d.asOf).find((r) => r.kind === 'cancel')?.date).toBe('2026-10-09');
    d.revisions[0]!.config.reminders.cancellationOn = null;
    d.revisions[0]!.config.cancelBy = null;
    expect(billReminders(d, d.asOf).find((r) => r.kind === 'cancel')).toMatchObject({
      date: '2026-10-02',
      label: 'Cancel-by (estimated)',
    });
  });
  it('supports independent lead times, disabling, trial fallback and persistent overdue reminders', () => {
    const d = workspace({
      trialEndsOn: '2026-11-01',
      reminders: { cancellationLeadDays: 27, trialEnabled: false },
    });
    expect(billReminders(d, '2026-10-05')).toHaveLength(1);
    expect(billReminders(d, '2026-10-04')).toHaveLength(0);
    expect(billReminders(d, '2027-01-01')).toHaveLength(1);
    d.revisions[0]!.config.reminders.cancellationEnabled = false;
    expect(billReminders(d, '2027-01-01')).toHaveLength(0);
  });
  it('snoozes inclusively, dismisses per deadline and restores independently of payments', () => {
    const d = workspace({ cancelBy: '2026-10-07' }),
      id = billReminders(workspace({ cancelBy: '2026-10-07' }), '2026-10-05')[0]!.id;
    d.attention = [{ id, userId: 'u', until: '2026-10-06', dismissed: false }];
    expect(billReminders(d, '2026-10-06')).toHaveLength(0);
    expect(billReminders(d, '2026-10-07')).toHaveLength(1);
    expect(billReminders(d, '2026-10-06', { includeHidden: true })[0]!.hidden).toBe(true);
    d.attention[0]!.dismissed = true;
    expect(billReminders(d, '2027-01-01')).toHaveLength(0);
    d.attention = [];
    expect(billReminders(d, '2027-01-01')).toHaveLength(1);
    d.revisions[0]!.config.cancelBy = '2027-02-01';
    expect(billReminders(d, '2027-01-01', { includeFuture: true })[0]!.id).not.toBe(id);
  });
  it('uses current revisions, excludes archives, and stops prompts after confirmed cancellation', () => {
    const d = workspace({
      cancelBy: '2026-10-07',
      cancellation: 'confirmed',
      cancellationOn: '2026-11-01',
    });
    expect(billReminders(d, d.asOf)).toHaveLength(0);
    d.revisions[0]!.config.cancellation = 'requested';
    expect(billReminders(d, d.asOf)).toHaveLength(1);
    d.revisions.push({
      ...d.revisions[0]!,
      id: 'future',
      effectiveFrom: '2026-11-01',
      config: billConfigSchema.parse({
        anchorOn: '2026-01-01',
        cancelBy: '2026-12-01',
      }),
    });
    expect(billReminders(d, d.asOf)[0]!.date).toBe('2026-10-07');
    d.bills[0]!.archivedAt = '2026-10-05T00:00:00Z';
    expect(billReminders(d, d.asOf)).toHaveLength(0);
  });
  it('exports stable escaped deadline events with separate configured alarms', () => {
    const d = workspace({
      cancelBy: '2026-10-10',
      reminders: { cancellationLeadDays: 2 },
    });
    const ics = billsCalendar(
      [],
      new Map(),
      '20261005T000000Z',
      billReminders(d, d.asOf, { includeFuture: true }).map((r) => ({
        ...r,
        name: r.bill.name,
      })),
    );
    expect(ics).toContain('UID:b:cancel:2026-10-10@finance.humza.website');
    expect(ics).toContain('SUMMARY:Cancel-by: Stream\\, & watch');
    expect(ics).toContain('TRIGGER:-P2D');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261010');
  });
  it('includes the final collection date and preserves materialized history past it', () => {
    const d = workspace({
      anchorOn: '2028-01-31',
      endOn: '2028-02-29',
      amountPence: 100,
    });
    expect(
      billDates(d.revisions[0]!.config, '2028-01-01', '2028-04-01').map((r) => r.dueOn),
    ).toEqual(['2028-01-31', '2028-02-29']);
    d.overrides = [
      {
        id: 'r:2',
        userId: 'u',
        billId: 'b',
        revisionId: 'r',
        ordinal: 2,
        originalOn: '2028-03-31',
        dueOn: '2028-03-31',
        amountPence: 100,
        disposition: 'normal',
        settled: false,
        note: null,
      },
    ];
    expect(billOccurrences(d, '2028-03-01', '2028-04-01', d.asOf)).toHaveLength(1);
    expect(() => billConfigSchema.parse({ anchorOn: '2026-10-05', endOn: '2026-10-04' })).toThrow();
  });
});
