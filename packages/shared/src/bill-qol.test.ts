import { describe, expect, it } from 'vitest';
import {
  billConfigSchema,
  billDates,
  billOccurrences,
  billsCalendar,
  type BillsWorkspace,
} from './bills';
import { billReminders } from './bill-tools';
import {
  billChangeDate,
  billCollectionDay,
  billCollectionDayInputSchema,
  billFromTemplate,
  billPlanProgress,
  cancelledBillCharges,
  compareBillPlans,
  isBillTemplate,
  previewBillSavings,
  quickBillConfig,
} from './bill-qol';

const workspace = (patch: Record<string, unknown> = {}): BillsWorkspace => ({
  asOf: '2026-01-01',
  bills: [
    {
      id: 'b',
      userId: 'u',
      name: 'Streaming',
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
      config: billConfigSchema.parse({
        anchorOn: '2026-01-01',
        amountPence: 100,
        ...patch,
      }),
    },
  ],
  overrides: [],
  allocations: [],
  evidence: [],
  attention: [],
  evidenceTruncated: false,
});
const saved = (data: BillsWorkspace, ordinal: number, patch = {}) => {
  const row = billOccurrences(
    data,
    '2026-01-01',
    '2026-06-01',
    '2026-01-01'
  ).find((r) => r.ordinal === ordinal)!;
  data.overrides.push({
    id: row.id,
    userId: 'u',
    billId: 'b',
    revisionId: 'r',
    ordinal,
    originalOn: row.originalOn,
    dueOn: row.dueOn,
    amountPence: row.amountPence,
    disposition: 'normal',
    settled: false,
    note: null,
    ...patch,
  });
  return row.id;
};
describe('bill price plans and collection days', () => {
  it('uses trial zero, introductory, standard and unknown phases without guessing', () => {
    const c = billConfigSchema.parse({
      anchorOn: '2026-01-01',
      amountPence: 500,
      trialEndsOn: '2026-01-31',
      priceStages: [
        { startsOn: '2026-04-01', amountPence: 1500 },
        { startsOn: '2026-02-01', amountPence: 750 },
        { startsOn: '2026-05-01', amountPence: null },
      ],
    });
    expect(
      billDates(c, '2026-01-01', '2026-05-01').map((r) => r.amountPence)
    ).toEqual([0, 750, 750, 1500, null]);
    expect(() =>
      billConfigSchema.parse({
        ...c,
        priceStages: [...c.priceStages, c.priceStages[0]],
      })
    ).toThrow();
    expect(() =>
      billConfigSchema.parse({
        ...c,
        frequency: 'dates',
        dates: [{ dueOn: '2026-01-01', amountPence: 1 }],
      })
    ).toThrow();
  });
  it('retains materialized prices across edits to the unrecorded forecast', () => {
    const data = workspace();
    saved(data, 0);
    data.revisions[0]!.config.priceStages = [
      { startsOn: '2026-01-01', amountPence: 200, label: '' },
    ];
    expect(
      billOccurrences(data, '2026-01-01', '2026-02-01', data.asOf).map(
        (r) => r.amountPence
      )
    ).toEqual([100, 200]);
  });
  it('clamps days in leap and shorter months while retaining quarterly/yearly cadence', () => {
    const c = billCollectionDay(
      billConfigSchema.parse({ anchorOn: '2028-01-10', interval: 1 }),
      31
    );
    expect(
      billDates(c, '2028-01-01', '2028-03-31').map((r) => r.dueOn)
    ).toEqual(['2028-01-31', '2028-02-29', '2028-03-31']);
    const quarter = billCollectionDay(
      billConfigSchema.parse({ anchorOn: '2026-01-31', interval: 3 }),
      1
    );
    expect(
      billDates(quarter, '2026-02-01', '2026-07-31').map((r) => r.dueOn)
    ).toEqual(['2026-04-01', '2026-07-01']);
    expect(
      billDates({ ...quarter, interval: 12 }, '2026-02-01', '2027-02-01').map(
        (r) => r.dueOn
      )
    ).toEqual(['2027-01-01']);
  });
  it('requires first-of-month changes and makes one obligation in the transition month', () => {
    const data = workspace({ anchorOn: '2026-01-02' });
    data.revisions.push({
      ...data.revisions[0]!,
      id: 'new',
      effectiveFrom: '2026-02-01',
      config: billCollectionDay(data.revisions[0]!.config, 28),
    });
    expect(
      billOccurrences(data, '2026-01-01', '2026-03-31', data.asOf).map(
        (r) => r.dueOn
      )
    ).toEqual(['2026-01-02', '2026-02-28', '2026-03-28']);
    expect(
      billCollectionDayInputSchema.safeParse({
        items: [{ id: 'b', version: 1 }],
        effectiveFrom: '2026-02-02',
        day: 28,
        arranged: true,
      }).success
    ).toBe(false);
    expect(
      billCollectionDayInputSchema.safeParse({
        items: [{ id: 'b', version: 1 }],
        effectiveFrom: '2026-02-01',
        day: 28,
        arranged: false,
      }).success
    ).toBe(false);
    expect(() =>
      billCollectionDay({ ...data.revisions[0]!.config, frequency: 'weeks' }, 1)
    ).toThrow();
  });
});
describe('commitment management', () => {
  it('calculates finite progress from receipts, with partial, free, skipped and unknown separate', () => {
    const data = workspace({
      frequency: 'dates',
      dates: [100, 100, null, 0, 100].map((amountPence, i) => ({
        dueOn: `2026-0${i + 1}-01`,
        amountPence,
      })),
    });
    const first = saved(data, 0),
      second = saved(data, 1);
    saved(data, 4, { disposition: 'skipped' });
    data.allocations.push(
      {
        id: 'a',
        userId: 'u',
        occurrenceId: first,
        kind: 'payment',
        amountPence: 100,
        transactionId: 'p',
        creditEntryId: null,
      },
      {
        id: 'a2',
        userId: 'u',
        occurrenceId: second,
        kind: 'payment',
        amountPence: 40,
        transactionId: 'p2',
        creditEntryId: null,
      }
    );
    expect(billPlanProgress(data, 'b', data.asOf)).toMatchObject({
      total: 5,
      paid: 1,
      partial: 1,
      skipped: 1,
      waived: 1,
      remaining: 2,
      remainingPence: 60,
      unknownCount: 1,
      nextOn: '2026-02-01',
      finalOn: '2026-05-01',
      incomplete: false,
    });
    expect(billPlanProgress(workspace(), 'b', data.asOf)).toBeNull();
  });
  it('ends after N future collections and pauses a calendar month across DST/month ends', () => {
    const c = billConfigSchema.parse({ anchorOn: '2026-01-31' });
    expect(
      quickBillConfig(c, {
        version: 1,
        effectiveFrom: '2026-02-01',
        action: 'end_after',
        count: 3,
      }).endOn
    ).toBe('2026-04-30');
    const paused = quickBillConfig(c, {
      version: 1,
      effectiveFrom: '2026-03-28',
      action: 'pause',
      pauseMonths: 1,
    });
    expect(paused.pauseUntil).toBe('2026-04-27');
    expect(
      billDates(paused, '2026-03-01', '2026-05-31').map((r) => r.dueOn)
    ).toEqual(['2026-04-30', '2026-05-31']);
    expect(() =>
      quickBillConfig(
        { ...c, endOn: '2026-02-28' },
        {
          version: 1,
          effectiveFrom: '2026-02-01',
          action: 'end_after',
          count: 3,
        }
      )
    ).toThrow();
    expect(() =>
      quickBillConfig(
        { ...c, template: true },
        {
          version: 1,
          effectiveFrom: '2026-02-01',
          action: 'pause',
          pauseMonths: 1,
        }
      )
    ).toThrow();
  });
  it('finds an edit date after all saved future collections and revisions', () => {
    const data = workspace();
    saved(data, 3);
    expect(billChangeDate(data, 'b', data.asOf)).toBe('2026-04-02');
    expect(billChangeDate(data, 'b', '2026-10-01')).toBe('2026-10-01');
  });
  it('shifts reusable dates but resets personal tracking and excludes templates from finances', () => {
    const c = billConfigSchema.parse({
      anchorOn: '2026-01-01',
      endOn: '2026-03-01',
      trialEndsOn: '2026-01-07',
      priceStages: [{ startsOn: '2026-02-01', amountPence: 1000 }],
      cancellation: 'requested',
      source: { kind: 'account', id: 'cash' },
      care: {
        requestedOn: '2026-01-01',
        reviewEveryMonths: 3,
        comparison: { monthlyPence: 10, annualPence: 100 },
      },
    });
    const template = billFromTemplate(c, '2026-02-01', true);
    expect(template).toMatchObject({
      template: true,
      source: null,
      endOn: '2026-04-01',
      trialEndsOn: '2026-02-07',
      cancellation: 'none',
      care: { requestedOn: null, reviewEveryMonths: 0, comparison: null },
    });
    expect(template.priceStages[0]!.startsOn).toBe('2026-03-04');
    const data = workspace(template);
    expect(isBillTemplate(data, 'b')).toBe(true);
    expect(
      billOccurrences(data, '2026-01-01', '2026-06-01', data.asOf)
    ).toEqual([]);
    expect(billReminders(data, data.asOf, { includeFuture: true })).toEqual([]);
    expect(billFromTemplate(template, '2026-03-01').template).toBe(false);
  });
  it('makes review, price and follow-up reminders controllable, with calendar alarms', () => {
    const data = workspace({
      care: { reviewEveryMonths: 3, reviewOn: '2026-01-03' },
      priceStages: [
        { startsOn: '2026-01-04', amountPence: 200, label: 'Offer ends' },
      ],
    });
    expect(billReminders(data, data.asOf).map((r) => r.kind)).toEqual([
      'review',
      'price',
    ]);
    data.attention.push({
      id: 'b:review:2026-01-03',
      userId: 'u',
      until: null,
      dismissed: true,
    });
    const reminders = billReminders(data, data.asOf);
    const ics = billsCalendar(
      [],
      new Map(),
      '20260101T120000Z',
      reminders.map((r) => ({ ...r, name: r.bill.name }))
    );
    expect(ics).toContain('Offer ends');
    expect(ics).not.toContain('Still worth keeping?');
    data.revisions[0]!.config.care.priceReminder = false;
    expect(billReminders(data, data.asOf)).toEqual([]);
    data.revisions[0]!.config.cancellation = 'requested';
    data.revisions[0]!.config.care.followUpOn = '2026-01-01';
    expect(billReminders(data, data.asOf).map((r) => r.kind)).toEqual([
      'followup',
    ]);
  });
  it('flags only recorded positive charges matching the cancelled bill or linked payment', () => {
    const data = workspace({
      source: { kind: 'account', id: 'cash' },
      cancellation: 'confirmed',
      cancellationOn: '2026-01-01',
    });
    const base = {
      id: 'charge',
      kind: 'account' as const,
      sourceId: 'cash',
      postedOn: '2026-01-01',
      amountPence: 100,
      merchant: 'Streaming',
      categoryId: null,
      eligible: true,
    };
    data.evidence = [
      base,
      { ...base, id: 'future', postedOn: '2026-01-02' },
      { ...base, id: 'refund', amountPence: -100 },
      { ...base, id: 'elsewhere', sourceId: 'other' },
      { ...base, id: 'other', merchant: 'Other streaming' },
    ];
    expect(cancelledBillCharges(data).map((c) => c.evidence.id)).toEqual([
      'charge',
    ]);
    data.attention.push({
      id: 'charge:b:account:charge',
      userId: 'u',
      until: '2026-01-01',
      dismissed: false,
    });
    expect(cancelledBillCharges(data)).toEqual([]);
  });
  it('reminds before a price stage in a scheduled future revision and omits superseded stages', () => {
    const data = workspace({
      priceStages: [{ startsOn: '2026-01-04', amountPence: 200 }],
    });
    data.revisions.push({
      ...data.revisions[0]!,
      id: 'future',
      effectiveFrom: '2026-01-03',
      config: billConfigSchema.parse({
        anchorOn: '2026-01-01',
        priceStages: [
          {
            startsOn: '2026-01-03',
            amountPence: 300,
            label: 'Scheduled offer ends',
          },
        ],
      }),
    });
    const reminders = billReminders(data, data.asOf);
    expect(reminders.map((r) => r.date)).toEqual(['2026-01-03']);
    expect(reminders[0]!.config.priceStages[0]!.amountPence).toBe(300);
  });
});
describe('bill comparisons and hypothetical savings', () => {
  it('compares exact pence, rounding, free plans and annual plans costing more', () => {
    expect(compareBillPlans(1001, 10000)).toEqual({
      monthlyYearPence: 12012,
      annualPence: 10000,
      differencePence: 2012,
      annualMonthlyPence: 833,
      breakEvenMonths: 10,
    });
    expect(compareBillPlans(100, 1500).differencePence).toBe(-300);
    expect(compareBillPlans(0, 100).breakEvenMonths).toBeNull();
    expect(compareBillPlans(100, 0).breakEvenMonths).toBe(0);
    expect(() => compareBillPlans(1.1, 100)).toThrow();
  });
  it('accounts for paid/partial/skipped collections and explicit unknown exit fees', () => {
    const data = workspace({ endOn: '2026-03-01' });
    const first = saved(data, 0);
    saved(data, 1, { disposition: 'skipped' });
    data.allocations.push({
      id: 'a',
      userId: 'u',
      occurrenceId: first,
      kind: 'payment',
      amountPence: 40,
      transactionId: 'p',
      creditEntryId: null,
    });
    expect(
      previewBillSavings(data, data.asOf, [
        { billId: 'b', stopOn: data.asOf, exitFeePence: 10 },
      ])
    ).toMatchObject({
      avoidedPence: 160,
      knownFeesPence: 10,
      knownNetPence: 150,
      unknownFees: 0,
    });
    expect(
      previewBillSavings(data, data.asOf, [
        { billId: 'b', stopOn: data.asOf, exitFeePence: null },
      ]).items[0]!.netPence
    ).toBeNull();
    expect(
      previewBillSavings(data, data.asOf, [
        { billId: 'b', stopOn: data.asOf, exitFeePence: 200 },
      ]).knownNetPence
    ).toBe(-40);
  });
  it('honours notice dates, phased prices and unknown invoices within a bounded year', () => {
    const data = workspace({
      noticeDays: 31,
      priceStages: [
        { startsOn: '2026-02-01', amountPence: 200 },
        { startsOn: '2026-03-01', amountPence: null },
      ],
    });
    expect(() =>
      previewBillSavings(data, data.asOf, [
        { billId: 'b', stopOn: '2026-01-31', exitFeePence: 0 },
      ])
    ).toThrow();
    expect(
      previewBillSavings(data, data.asOf, [
        { billId: 'b', stopOn: '2026-02-01', exitFeePence: 0 },
      ])
    ).toMatchObject({ avoidedPence: 200, unknownCount: 10, to: '2026-12-31' });
    expect(() =>
      previewBillSavings(data, data.asOf, [
        { billId: 'other', stopOn: '2026-02-01', exitFeePence: 0 },
      ])
    ).toThrow();
  });
  it('defaults older configurations without inventing costs or creating active templates', () => {
    const config = billConfigSchema.parse({ anchorOn: '2026-01-01' });
    expect(config).toMatchObject({
      collectionDay: null,
      priceStages: [],
      template: false,
      care: {
        exitFeePence: null,
        comparison: null,
        reviewEveryMonths: 0,
        requestedOn: null,
      },
    });
  });
  it('keeps costs after the preview year outside the year, including long notice periods', () => {
    const data = workspace({ noticeDays: 730 });
    const selections = [
      { billId: 'b', stopOn: '2028-01-01', exitFeePence: 1000 },
    ];
    expect(previewBillSavings(data, data.asOf, selections)).toMatchObject({
      avoidedPence: 0,
      knownFeesPence: 0,
      knownNetPence: 0,
      unknownFees: 0,
      items: [{ inWindow: false, netPence: 0 }],
    });
    expect(
      previewBillSavings(data, data.asOf, [
        { ...selections[0]!, exitFeePence: null },
      ]).unknownFees
    ).toBe(0);
  });
});
