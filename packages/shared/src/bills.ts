import { z } from 'zod';
import { calendarDateSchema } from './savings';
import {
  addCalendarDays,
  addCalendarMonths,
  calendarDaysBetween,
  daysInCalendarMonth,
} from './calendar';

const id = z.string().min(1).max(200);
const money = z.number().int().min(0).max(2_147_483_647);
export const billSourceSchema = z
  .object({ kind: z.enum(['account', 'card']), id })
  .strict();
export const billReminderSettingsSchema = z
  .object({
    cancellationEnabled: z.boolean().default(true),
    cancellationOn: calendarDateSchema.nullable().default(null),
    cancellationLeadDays: z
      .number()
      .int()
      .min(0)
      .max(730)
      .nullable()
      .default(null),
    trialEnabled: z.boolean().default(true),
    renewalEnabled: z.boolean().default(true),
  })
  .strict();
export type BillReminderSettings = z.infer<typeof billReminderSettingsSchema>;
export const billCareSchema = z
  .object({
    requestedOn: calendarDateSchema.nullable().default(null),
    followUpOn: calendarDateSchema.nullable().default(null),
    confirmedOn: calendarDateSchema.nullable().default(null),
    reference: z.string().trim().max(160).nullable().default(null),
    reviewEveryMonths: z.number().int().min(0).max(24).default(0),
    reviewOn: calendarDateSchema.nullable().default(null),
    reviewedOn: calendarDateSchema.nullable().default(null),
    priceReminder: z.boolean().default(true),
    exitFeePence: money.nullable().default(null),
    comparison: z
      .object({ monthlyPence: money, annualPence: money })
      .strict()
      .nullable()
      .default(null),
  })
  .strict();
export type BillCare = z.infer<typeof billCareSchema>;
export const billConfigSchema = z
  .object({
    anchorOn: calendarDateSchema,
    frequency: z
      .enum(['once', 'days', 'weeks', 'months', 'years', 'dates'])
      .default('months'),
    interval: z.number().int().min(1).max(120).default(1),
    monthEnd: z.boolean().default(false),
    collectionDay: z.number().int().min(1).max(31).nullable().default(null),
    dates: z
      .array(
        z
          .object({ dueOn: calendarDateSchema, amountPence: money.nullable() })
          .strict()
      )
      .max(120)
      .default([]),
    endOn: calendarDateSchema.nullable().default(null),
    amountPence: money.nullable().default(null),
    priceStages: z
      .array(
        z
          .object({
            startsOn: calendarDateSchema,
            amountPence: money.nullable(),
            label: z.string().trim().max(80).default(''),
          })
          .strict()
      )
      .max(24)
      .default([]),
    template: z.boolean().default(false),
    care: billCareSchema.default({}),
    variable: z.boolean().default(false),
    billingModel: z.enum(['fixed', 'usage_variable']).optional(),
    monthlyBudgetPence: money.nullable().optional(),
    allowMultipleCharges: z.boolean().optional(),
    minPence: money.nullable().default(null),
    maxPence: money.nullable().default(null),
    categoryId: id.nullable().default(null),
    source: billSourceSchema.nullable().default(null),
    essential: z.boolean().default(false),
    tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
    method: z
      .enum(['direct_debit', 'card', 'standing_order', 'manual', 'unknown'])
      .default('unknown'),
    aliases: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
    windowDays: z.number().int().min(0).max(31).default(5),
    autoMatch: z.boolean().default(false),
    trialEndsOn: calendarDateSchema.nullable().default(null),
    renewalOn: calendarDateSchema.nullable().default(null),
    cancelBy: calendarDateSchema.nullable().default(null),
    noticeDays: z.number().int().min(0).max(730).default(0),
    renewal: z.enum(['unknown', 'automatic', 'manual']).default('unknown'),
    pauseFrom: calendarDateSchema.nullable().default(null),
    pauseUntil: calendarDateSchema.nullable().default(null),
    cancellation: z.enum(['none', 'requested', 'confirmed']).default('none'),
    cancellationOn: calendarDateSchema.nullable().default(null),
    shareBps: z.number().int().min(0).max(10000).default(10000),
    reservePence: money.default(0),
    reserveAccountId: id.nullable().default(null),
    goalId: id.nullable().default(null),
    leadDays: z.number().int().min(0).max(90).default(7),
    reminders: billReminderSettingsSchema.default({}),
    url: z
      .string()
      .url()
      .max(1000)
      .refine((s) => /^https?:\/\//.test(s), 'Use an http or https link.')
      .nullable()
      .default(null),
    notes: z.string().trim().max(2000).nullable().default(null),
    originalCurrency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .nullable()
      .default(null),
    originalAmount: z.string().max(40).nullable().default(null),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (
      new Set(c.priceStages.map((s) => s.startsOn)).size !==
      c.priceStages.length
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Give each price change a different start date.',
      });
    if (c.frequency === 'dates' && c.priceStages.length)
      ctx.addIssue({
        code: 'custom',
        message:
          'Edit dated instalment prices directly instead of adding price stages.',
      });
    if (
      c.care.followUpOn &&
      c.care.requestedOn &&
      c.care.followUpOn < c.care.requestedOn
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Follow-up must be on or after the cancellation request.',
      });
    if (
      c.care.confirmedOn &&
      c.care.requestedOn &&
      c.care.confirmedOn < c.care.requestedOn
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Confirmation must be on or after the cancellation request.',
      });
    if (c.endOn && c.endOn < c.anchorOn)
      ctx.addIssue({
        code: 'custom',
        message: 'End date must follow the first date.',
      });
    if (
      c.frequency === 'dates' &&
      (!c.dates.length ||
        new Set(c.dates.map((d) => d.dueOn)).size !== c.dates.length)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Enter unique instalment dates.',
      });
    if (c.minPence != null && c.maxPence != null && c.minPence > c.maxPence)
      ctx.addIssue({
        code: 'custom',
        message: 'Maximum must be at least minimum.',
      });
    if (c.pauseUntil && (!c.pauseFrom || c.pauseUntil < c.pauseFrom))
      ctx.addIssue({ code: 'custom', message: 'Enter a valid pause range.' });
    if (c.cancellation === 'confirmed' && !c.cancellationOn)
      ctx.addIssue({
        code: 'custom',
        message: 'Enter the confirmed cancellation effective date.',
      });
  });
export type BillConfig = z.infer<typeof billConfigSchema>;
export const billInputSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    type: z.enum(['bill', 'subscription', 'one_off']),
    config: billConfigSchema,
  })
  .strict();
export const billSchema = z.object({
  id,
  userId: id,
  name: z.string(),
  type: z.enum(['bill', 'subscription', 'one_off']),
  version: z.number().int().positive(),
  archivedAt: z.string().datetime().nullable(),
});
export const billRevisionSchema = z.object({
  id,
  userId: id,
  billId: id,
  effectiveFrom: calendarDateSchema,
  config: billConfigSchema,
});
export const billOverrideSchema = z.object({
  id,
  userId: id,
  billId: id,
  revisionId: id,
  ordinal: z.number().int().min(0),
  originalOn: calendarDateSchema,
  dueOn: calendarDateSchema,
  amountPence: money.nullable(),
  disposition: z
    .enum(['normal', 'skipped', 'waived', 'failed', 'unpaid', 'superseded'])
    .default('normal'),
  settled: z.boolean().default(false),
  note: z.string().max(1000).nullable().default(null),
});
export const billAllocationSchema = z
  .object({
    id,
    userId: id,
    occurrenceId: id,
    transactionId: id.nullable(),
    creditEntryId: id.nullable(),
    reconciledOnly: z.boolean().default(false),
    amountPence: money.positive(),
    kind: z.enum(['payment', 'refund', 'reimbursement']),
  })
  .refine(
    (a) =>
      a.reconciledOnly
        ? a.transactionId === null && a.creditEntryId === null
        : !!a.transactionId !== !!a.creditEntryId,
    'Choose one payment source.'
  );
export const billAttentionSchema = z.object({
  id,
  userId: id,
  until: calendarDateSchema.nullable(),
  dismissed: z.boolean(),
});
export type Bill = z.infer<typeof billSchema>;
export type BillRevision = z.infer<typeof billRevisionSchema>;
export type BillOverride = z.infer<typeof billOverrideSchema>;
export type BillAllocation = z.infer<typeof billAllocationSchema>;
export type BillAttention = z.infer<typeof billAttentionSchema>;
export const billEvidenceSchema = z.object({
  id,
  kind: z.enum(['account', 'card']),
  sourceId: id,
  postedOn: calendarDateSchema,
  amountPence: z.number().int(),
  merchant: z.string(),
  categoryId: id.nullable(),
  eligible: z.boolean(),
  provenance: z.enum(['manual', 'imported', 'card']).optional(),
});
export type BillEvidence = z.infer<typeof billEvidenceSchema>;
export const billsWorkspaceSchema = z.object({
  asOf: calendarDateSchema,
  bills: billSchema.array(),
  revisions: billRevisionSchema.array(),
  overrides: billOverrideSchema.array(),
  allocations: billAllocationSchema.array(),
  attention: billAttentionSchema.array(),
  evidence: billEvidenceSchema.array(),
  evidenceTruncated: z.boolean(),
});
export type BillsWorkspace = z.infer<typeof billsWorkspaceSchema>;
export type BillOccurrence = {
  id: string;
  billId: string;
  revisionId: string;
  ordinal: number;
  originalOn: string;
  dueOn: string;
  amountPence: number | null;
  config: BillConfig;
  paidPence: number;
  refundsPence: number;
  reimbursementsPence: number;
  remainingPence: number | null;
  /** Usage-based bills only: configured monthly budget vs actual allocated total. */
  usageBudgetPence?: number | null;
  usageActualPence?: number;
  status:
    | 'upcoming'
    | 'due'
    | 'needs_confirmation'
    | 'partial'
    | 'paid'
    | 'skipped'
    | 'waived'
    | 'failed'
    | 'unpaid'
    | 'superseded'
    | 'no_charge';
};

/** Generate from the original anchor, never from the last clamped date. */
export function billDates(c: BillConfig, from: string, to: string) {
  calendarDateSchema.parse(from);
  calendarDateSchema.parse(to);
  if (from > to || calendarDaysBetween(from, to) > 740)
    throw Error('Choose a range of up to two years.');
  const result: {
    ordinal: number;
    dueOn: string;
    amountPence: number | null;
  }[] = [];
  const collect = (
    ordinal: number,
    dueOn: string,
    amountPence: number | null
  ) => {
    if (dueOn < from || dueOn > to || (c.endOn && dueOn > c.endOn)) return;
    if (
      c.pauseFrom &&
      dueOn >= c.pauseFrom &&
      (!c.pauseUntil || dueOn <= c.pauseUntil)
    )
      return;
    if (
      c.cancellation === 'confirmed' &&
      c.cancellationOn &&
      dueOn >= c.cancellationOn
    )
      return;
    const stage = [...c.priceStages]
      .filter((s) => s.startsOn <= dueOn)
      .sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0];
    result.push({
      ordinal,
      dueOn,
      amountPence:
        c.trialEndsOn && dueOn <= c.trialEndsOn
          ? 0
          : stage
          ? stage.amountPence
          : amountPence,
    });
  };
  if (c.frequency === 'dates') {
    [...c.dates]
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
      .forEach((d, i) => collect(i, d.dueOn, d.amountPence));
    return result;
  }
  if (c.frequency === 'once') {
    collect(0, c.anchorOn, c.amountPence);
    return result;
  }
  const stepDays =
    c.frequency === 'days'
      ? c.interval
      : c.frequency === 'weeks'
      ? c.interval * 7
      : null;
  const stepMonths = c.frequency === 'years' ? c.interval * 12 : c.interval;
  const monthsBetween =
    (Number(from.slice(0, 4)) - Number(c.anchorOn.slice(0, 4))) * 12 +
    Number(from.slice(5, 7)) -
    Number(c.anchorOn.slice(5, 7));
  const start = Math.max(
    0,
    stepDays
      ? Math.floor(calendarDaysBetween(c.anchorOn, from) / stepDays) - 1
      : Math.floor(monthsBetween / stepMonths) - 1
  );
  for (let ordinal = start; ordinal < start + 745; ordinal++) {
    let dueOn = stepDays
      ? addCalendarDays(c.anchorOn, ordinal * stepDays)
      : addCalendarMonths(c.anchorOn, ordinal * stepMonths);
    if (!stepDays && c.monthEnd)
      dueOn = `${dueOn.slice(0, 7)}-${daysInCalendarMonth(dueOn)}`;
    else if (!stepDays && c.collectionDay)
      dueOn = `${dueOn.slice(0, 7)}-${String(
        Math.min(c.collectionDay, daysInCalendarMonth(dueOn))
      ).padStart(2, '0')}`;
    if (dueOn > to) break;
    collect(ordinal, dueOn, c.amountPence);
  }
  return result;
}

export function billOccurrences(
  data: Pick<
    BillsWorkspace,
    'bills' | 'revisions' | 'overrides' | 'allocations'
  >,
  from: string,
  to: string,
  today: string
): BillOccurrence[] {
  const results = new Map<string, BillOccurrence>();
  const includedBills = new Set(data.bills.map((bill) => bill.id));
  for (const bill of data.bills) {
    const revisions = data.revisions
      .filter((r) => r.billId === bill.id)
      .sort(
        (a, b) =>
          a.effectiveFrom.localeCompare(b.effectiveFrom) ||
          a.id.localeCompare(b.id)
      );
    for (let i = 0; i < revisions.length; i++) {
      const revision = revisions[i]!,
        next = revisions[i + 1];
      const end = next
        ? addCalendarDays(next.effectiveFrom, -1) < to
          ? addCalendarDays(next.effectiveFrom, -1)
          : to
        : to;
      const begin =
        revision.effectiveFrom > from ? revision.effectiveFrom : from;
      if (begin > end || bill.archivedAt || revision.config.template) continue;
      for (const date of billDates(revision.config, begin, end)) {
        const occurrenceId = `${revision.id}:${date.ordinal}`;
        results.set(occurrenceId, {
          ...date,
          id: occurrenceId,
          billId: bill.id,
          revisionId: revision.id,
          originalOn: date.dueOn,
          config: revision.config,
          paidPence: 0,
          refundsPence: 0,
          reimbursementsPence: 0,
          remainingPence: null,
          status: 'upcoming',
        });
      }
    }
  }
  // Materialized history survives pause, archive, schedule edits and date corrections.
  for (const row of data.overrides) {
    // A selection must scope saved history as well as generated collections.
    if (!includedBills.has(row.billId)) continue;
    const revision = data.revisions.find((r) => r.id === row.revisionId);
    if (!revision || row.dueOn < from || row.dueOn > to) {
      results.delete(row.id);
      continue;
    }
    results.set(row.id, {
      ...row,
      config: revision.config,
      paidPence: 0,
      refundsPence: 0,
      reimbursementsPence: 0,
      remainingPence: null,
      status: 'upcoming',
    });
  }
  for (const occurrence of results.values()) {
    const allocations = data.allocations.filter(
      (a) => a.occurrenceId === occurrence.id
    );
    occurrence.paidPence = allocations
      .filter((a) => a.kind === 'payment')
      .reduce((s, a) => s + a.amountPence, 0);
    occurrence.refundsPence = allocations
      .filter((a) => a.kind === 'refund')
      .reduce((s, a) => s + a.amountPence, 0);
    occurrence.reimbursementsPence = allocations
      .filter((a) => a.kind === 'reimbursement')
      .reduce((s, a) => s + a.amountPence, 0);
    const override = data.overrides.find((r) => r.id === occurrence.id);
    const free = occurrence.amountPence === 0;
    const paid =
      occurrence.paidPence > 0 &&
      (override?.settled ||
        (occurrence.amountPence != null &&
          occurrence.paidPence >= occurrence.amountPence));
    const disposition = override?.disposition;
    // Usage-based bills (PRJ-2525): several charges may land inside the
    // window. Once the cycle closes (dueOn + windowDays has passed) the
    // occurrence settles at its actual total, or as no_charge when nothing
    // was charged, instead of building a permanent needs_confirmation backlog.
    const usage = occurrence.config.billingModel === 'usage_variable';
    const usageClosed =
      usage && addCalendarDays(occurrence.dueOn, occurrence.config.windowDays) < today;
    if (usage) {
      occurrence.usageBudgetPence = occurrence.config.monthlyBudgetPence ?? null;
      occurrence.usageActualPence = occurrence.paidPence;
    }
    const usageSettled = usageClosed && occurrence.paidPence > 0;
    const usageNoCharge =
      usageClosed && occurrence.paidPence === 0 && (!disposition || disposition === 'normal');
    occurrence.remainingPence =
      free || paid || usageClosed || disposition === 'skipped' || disposition === 'waived'
        ? 0
        : occurrence.amountPence == null
        ? null
        : Math.max(0, occurrence.amountPence - occurrence.paidPence);
    occurrence.status = paid || usageSettled
      ? 'paid'
      : disposition && disposition !== 'normal'
      ? disposition
      : usageNoCharge
      ? 'no_charge'
      : free
      ? 'waived'
      : occurrence.paidPence
      ? 'partial'
      : occurrence.dueOn < today
      ? 'needs_confirmation'
      : occurrence.dueOn === today
      ? 'due'
      : 'upcoming';
  }
  return [...results.values()]
    .filter((row) => row.status !== 'superseded')
    .sort(
      (a, b) => a.dueOn.localeCompare(b.dueOn) || a.id.localeCompare(b.id)
    );
}

export function billSummary(rows: readonly BillOccurrence[]) {
  return {
    expectedPence: rows
      .filter((r) => !['skipped', 'waived', 'no_charge'].includes(r.status))
      .reduce((s, r) => s + (r.amountPence ?? 0), 0),
    expectedUnknownCount: rows.filter(
      (r) => r.amountPence == null && !['skipped', 'waived', 'no_charge', 'paid'].includes(r.status)
    ).length,
    paidPence: rows.reduce((s, r) => s + r.paidPence, 0),
    remainingPence: rows.reduce((s, r) => s + (r.remainingPence ?? 0), 0),
    unknownCount: rows.filter((r) => r.remainingPence == null).length,
  };
}
export function billReserve(row: BillOccurrence, today: string) {
  const personalPence =
    row.amountPence == null
      ? null
      : Number(
          (BigInt(row.amountPence) * BigInt(row.config.shareBps) + 5000n) /
            10000n
        );
  const neededPence =
    personalPence == null
      ? null
      : Math.max(0, personalPence - row.config.reservePence);
  // Monthly saving opportunities start today and stop before the charge.
  const months =
    row.dueOn <= today
      ? 1
      : Math.max(
          1,
          billDates(
            billConfigSchema.parse({ anchorOn: today }),
            today,
            addCalendarDays(row.dueOn, -1)
          ).length
        );
  return {
    personalPence,
    neededPence,
    months,
    monthlyPence:
      neededPence == null
        ? null
        : Number((BigInt(neededPence) + BigInt(months) - 1n) / BigInt(months)),
  };
}
export const merchantKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
export function billMatches(
  row: BillOccurrence,
  bill: Bill,
  evidence: readonly BillEvidence[],
  allocations: readonly BillAllocation[]
) {
  const aliases = [bill.name, ...row.config.aliases].map(merchantKey);
  return evidence
    .filter(
      (e) =>
        e.eligible &&
        e.amountPence > 0 &&
        (!row.config.source ||
          (row.config.source.kind === e.kind &&
            row.config.source.id === e.sourceId)) &&
        aliases.includes(merchantKey(e.merchant)) &&
        Math.abs(calendarDaysBetween(row.dueOn, e.postedOn)) <=
          row.config.windowDays
    )
    .map((e) => ({
      evidence: e,
      availablePence:
        e.amountPence -
        allocations
          .filter((a) =>
            e.kind === 'account'
              ? a.transactionId === e.id
              : a.creditEntryId === e.id
          )
          .reduce((s, a) => s + a.amountPence, 0),
      exactAmount: row.amountPence === e.amountPence,
    }))
    .filter(
      (r) =>
        r.availablePence > 0 &&
        (row.config.variable || row.amountPence == null || r.exactAmount)
    )
    .sort((a, b) => Number(b.exactAmount) - Number(a.exactAmount));
}
export function recurringBillCandidates(evidence: readonly BillEvidence[]) {
  const groups = new Map<string, BillEvidence[]>();
  for (const e of evidence)
    if (e.eligible && e.amountPence > 0) {
      const key = `${e.kind}:${e.sourceId}:${merchantKey(e.merchant)}`;
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
  return [...groups].flatMap(([key, list]) => {
    const rows = list.sort((a, b) => a.postedOn.localeCompare(b.postedOn));
    if (rows.length < 2) return [];
    const gaps = rows
      .slice(1)
      .map((r, i) => calendarDaysBetween(rows[i]!.postedOn, r.postedOn));
    if (gaps.some((g) => g === 0)) return []; // Several same-merchant products need explicit review.
    const sorted = [...gaps].sort((a, b) => a - b),
      gap = sorted[Math.floor(sorted.length / 2)]!;
    const fourWeekly = rows.length >= 3 && gaps.every((g) => g === 28);
    const preset = fourWeekly
      ? { frequency: 'weeks' as const, interval: 4 }
      : gap >= 26 && gap <= 33
      ? { frequency: 'months' as const, interval: 1 }
      : gap >= 6 && gap <= 8
      ? { frequency: 'weeks' as const, interval: 1 }
      : gap >= 13 && gap <= 15
      ? { frequency: 'weeks' as const, interval: 2 }
      : gap >= 355 && gap <= 375
      ? { frequency: 'years' as const, interval: 1 }
      : null;
    if (
      !preset ||
      gaps.some(
        (g) => Math.abs(g - gap) > (preset.frequency === 'years' ? 14 : 5)
      )
    )
      return [];
    const last = rows.at(-1)!;
    return [
      {
        key: [...key]
          .reduce(
            (hash, char) =>
              ((hash ^ BigInt(char.codePointAt(0)!)) * 0x100000001b3n) &
              0xffffffffffffffffn,
            0xcbf29ce484222325n
          )
          .toString(16)
          .padStart(16, '0'),
        name: last.merchant,
        source: { kind: last.kind, id: last.sourceId },
        amountPence: last.amountPence,
        variable: rows.some((r) => r.amountPence !== last.amountPence),
        ...preset,
        lastOn: last.postedOn,
        count: rows.length,
        confidence: rows.length >= 3 ? 'Stronger pattern' : 'Possible pattern',
        evidence: rows,
      },
    ];
  });
}
export function billsCalendar(
  rows: readonly BillOccurrence[],
  names: ReadonlyMap<string, string>,
  stamp: string,
  reminders: readonly {
    id: string;
    date: string;
    label: string;
    name: string;
    leadDays: number;
  }[] = []
) {
  const escape = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/\r\n|\r|\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Finance//Bills//EN',
    'CALSCALE:GREGORIAN',
  ];
  for (const r of rows.filter(
    (r) => !['skipped', 'waived', 'paid'].includes(r.status)
  )) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escape(r.id)}@finance.humza.website`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${r.dueOn.replaceAll('-', '')}`,
      `DTEND;VALUE=DATE:${addCalendarDays(r.dueOn, 1).replaceAll('-', '')}`,
      `SUMMARY:${escape(names.get(r.billId) ?? 'Bill')}`,
      'DESCRIPTION:Expected bill. Confirm actual payment in Finance. Calendar export is a snapshot.',
      'BEGIN:VALARM',
      `TRIGGER:-P${r.config.leadDays}D`,
      'ACTION:DISPLAY',
      'DESCRIPTION:Bill due',
      'END:VALARM',
      'END:VEVENT'
    );
  }
  for (const r of reminders) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${escape(r.id)}@finance.humza.website`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${r.date.replaceAll('-', '')}`,
      `DTEND;VALUE=DATE:${addCalendarDays(r.date, 1).replaceAll('-', '')}`,
      `SUMMARY:${escape(`${r.label}: ${r.name}`)}`,
      'DESCRIPTION:Review or cancel with your provider. Finance does not cancel the contract. Calendar export is a snapshot.',
      'BEGIN:VALARM',
      `TRIGGER:-P${r.leadDays}D`,
      'ACTION:DISPLAY',
      `DESCRIPTION:${escape(r.label)}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }
  const fold = (line: string) => {
    const parts: string[] = [];
    let part = '',
      bytes = 0;
    for (const char of line) {
      const point = char.codePointAt(0)!;
      const size =
        point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
      if (bytes + size > 75) {
        parts.push(part);
        part = ' ';
        bytes = 1;
      }
      part += char;
      bytes += size;
    }
    parts.push(part);
    return parts.join('\r\n');
  };
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
