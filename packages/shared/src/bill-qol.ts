import { z } from 'zod';
import {
  addCalendarDays,
  addCalendarMonths,
  calendarDaysBetween,
  daysInCalendarMonth,
} from './calendar';
import { calendarDateSchema } from './savings';
import {
  billCareSchema,
  billConfigSchema,
  billDates,
  billOccurrences,
  billSummary,
  merchantKey,
  type BillConfig,
  type BillOccurrence,
  type BillsWorkspace,
} from './bills';

export function latestBillRevision(
  data: Pick<BillsWorkspace, 'revisions'>,
  billId: string
) {
  return data.revisions
    .filter((r) => r.billId === billId)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
}
export function isBillTemplate(
  data: Pick<BillsWorkspace, 'revisions'>,
  billId: string
) {
  return !!latestBillRevision(data, billId)?.config.template;
}
export function billChangeDate(
  data: Pick<BillsWorkspace, 'revisions' | 'overrides'>,
  billId: string,
  today: string
) {
  return [
    ...data.revisions
      .filter((r) => r.billId === billId)
      .map((r) => r.effectiveFrom),
    ...data.overrides
      .filter((r) => r.billId === billId)
      .map((r) => r.originalOn),
  ].reduce(
    (next, day) => (day >= next ? addCalendarDays(day, 1) : next),
    today
  );
}
/** Templates reuse relative dates and pricing; cancellation, reviews and receipts never carry over. */
export function billFromTemplate(
  config: BillConfig,
  anchorOn: string,
  template = false
) {
  calendarDateSchema.parse(anchorOn);
  const offset = calendarDaysBetween(config.anchorOn, anchorOn);
  const shift = (day: string | null) =>
    day ? addCalendarDays(day, offset) : null;
  return billConfigSchema.parse({
    ...config,
    template,
    anchorOn,
    collectionDay: null,
    monthEnd:
      config.monthEnd &&
      Number(anchorOn.slice(8)) === daysInCalendarMonth(anchorOn),
    dates: config.dates.map((d) => ({ ...d, dueOn: shift(d.dueOn) })),
    priceStages: config.priceStages.map((s) => ({
      ...s,
      startsOn: shift(s.startsOn),
    })),
    endOn: shift(config.endOn),
    trialEndsOn: shift(config.trialEndsOn),
    renewalOn: null,
    cancelBy: null,
    pauseFrom: null,
    pauseUntil: null,
    cancellation: 'none',
    cancellationOn: null,
    source: null,
    autoMatch: false,
    reservePence: 0,
    reserveAccountId: null,
    goalId: null,
    reminders: { ...config.reminders, cancellationOn: null },
    care: billCareSchema.parse({ priceReminder: config.care.priceReminder }),
  });
}

export const billManageInputSchema = z
  .object({
    version: z.number().int().positive(),
    care: billCareSchema,
    cancellation: z.enum(['none', 'requested', 'confirmed']),
    cancellationOn: calendarDateSchema.nullable(),
  })
  .strict();
export const billQuickInputSchema = z
  .object({
    version: z.number().int().positive(),
    effectiveFrom: calendarDateSchema,
    action: z.enum(['end_after', 'pause', 'skip']),
    count: z.number().int().min(1).max(120).optional(),
    pauseMonths: z.number().int().min(1).max(24).optional(),
    occurrenceId: z.string().min(1).max(200).optional(),
  })
  .strict();
export type BillQuickInput = z.infer<typeof billQuickInputSchema>;

export function quickBillConfig(config: BillConfig, input: BillQuickInput) {
  billQuickInputSchema.parse(input);
  if (config.template || config.cancellation === 'confirmed')
    throw Error('Choose an active commitment.');
  if (input.action === 'pause') {
    if (!input.pauseMonths) throw Error('Choose how many months to pause.');
    return billConfigSchema.parse({
      ...config,
      pauseFrom: input.effectiveFrom,
      pauseUntil: addCalendarDays(
        addCalendarMonths(input.effectiveFrom, input.pauseMonths),
        -1
      ),
    });
  }
  if (input.action !== 'end_after' || !input.count)
    throw Error('Choose how many collections remain.');
  // Search in bounded windows, supporting monthly and yearly finite plans beyond two years.
  const dates: string[] = [];
  let start = input.effectiveFrom;
  for (let i = 0; i < 62 && dates.length < input.count; i++) {
    const end = addCalendarDays(start, 740);
    dates.push(...billDates(config, start, end).map((d) => d.dueOn));
    if (
      (config.endOn && end >= config.endOn) ||
      config.frequency === 'once' ||
      (config.frequency === 'dates' &&
        end >=
          [...config.dates].sort((a, b) => b.dueOn.localeCompare(a.dueOn))[0]!
            .dueOn)
    )
      break;
    start = addCalendarDays(end, 1);
  }
  if (dates.length < input.count)
    throw Error(
      'This schedule has fewer collections available. Resume it or choose a smaller count.'
    );
  return billConfigSchema.parse({ ...config, endOn: dates[input.count - 1] });
}
export const billCollectionDayInputSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            id: z.string().min(1).max(200),
            version: z.number().int().positive(),
          })
          .strict()
      )
      .min(1)
      .max(100),
    effectiveFrom: calendarDateSchema,
    day: z.number().int().min(1).max(31),
    arranged: z.literal(true),
  })
  .strict()
  .refine(
    (v) => new Set(v.items.map((i) => i.id)).size === v.items.length,
    'Select each bill once.'
  )
  .refine(
    (v) => v.effectiveFrom.endsWith('-01'),
    'Apply collection-day changes from the first day of a month.'
  );
export function billCollectionDay(config: BillConfig, day: number) {
  z.number().int().min(1).max(31).parse(day);
  if (
    config.template ||
    config.frequency !== 'months' ||
    config.cancellation === 'confirmed'
  )
    throw Error('Choose monthly commitments that are still active.');
  return billConfigSchema.parse({
    ...config,
    collectionDay: day,
    monthEnd: false,
  });
}

export function billPlanProgress(
  data: BillsWorkspace,
  billId: string,
  today: string
) {
  const latest = latestBillRevision(data, billId)?.config;
  if (
    !latest ||
    latest.template ||
    (!latest.endOn && !['dates', 'once'].includes(latest.frequency))
  )
    return null;
  const scoped = {
    ...data,
    bills: data.bills.filter((b) => b.id === billId),
    revisions: data.revisions.filter((r) => r.billId === billId),
    overrides: data.overrides.filter((o) => o.billId === billId),
  };
  const first = scoped.revisions
    .flatMap((r) => [
      r.effectiveFrom,
      r.config.anchorOn,
      ...r.config.dates.map((d) => d.dueOn),
    ])
    .concat(scoped.overrides.map((o) => o.dueOn))
    .sort()[0]!;
  const final = [
    latest.endOn ??
      (latest.frequency === 'once'
        ? latest.anchorOn
        : [...latest.dates].sort((a, b) => b.dueOn.localeCompare(a.dueOn))[0]!
            .dueOn),
    ...scoped.overrides.map((o) => o.dueOn),
  ]
    .sort()
    .at(-1)!;
  let cursor = first;
  let rows: BillOccurrence[] = [];
  for (let i = 0; i < 200 && cursor <= final && rows.length < 5000; i++) {
    const end =
      addCalendarDays(cursor, 740) < final
        ? addCalendarDays(cursor, 740)
        : final;
    rows.push(...billOccurrences(scoped, cursor, end, today));
    cursor = addCalendarDays(end, 1);
  }
  const incomplete = cursor <= final || rows.length > 5000;
  rows = rows.slice(0, 5000);
  const open = rows.filter(
    (r) => !['paid', 'skipped', 'waived'].includes(r.status)
  );
  return {
    total: rows.length,
    paid: rows.filter((r) => r.status === 'paid').length,
    partial: rows.filter((r) => r.status === 'partial').length,
    skipped: rows.filter((r) => r.status === 'skipped').length,
    waived: rows.filter((r) => r.status === 'waived').length,
    remaining: open.length,
    nextOn: open[0]?.dueOn ?? null,
    finalOn: rows.at(-1)?.dueOn ?? null,
    ...billSummary(rows),
    incomplete,
  };
}

export function compareBillPlans(monthlyPence: number, annualPence: number) {
  const input = billCareSchema.shape.comparison.parse({
    monthlyPence,
    annualPence,
  });
  if (!input) throw Error('Enter both plan prices.');
  const monthlyYear = BigInt(input.monthlyPence) * 12n;
  return {
    monthlyYearPence: Number(monthlyYear),
    annualPence,
    differencePence: Number(monthlyYear - BigInt(annualPence)),
    annualMonthlyPence: Number((BigInt(annualPence) + 6n) / 12n),
    breakEvenMonths:
      annualPence === 0
        ? 0
        : monthlyPence === 0
        ? null
        : Number(
            (BigInt(annualPence) + BigInt(monthlyPence) - 1n) /
              BigInt(monthlyPence)
          ),
  };
}

export function cancelledBillCharges(data: BillsWorkspace) {
  return data.bills
    .filter((b) => !b.archivedAt)
    .flatMap((bill) => {
      const config = latestBillRevision(data, bill.id)?.config;
      if (
        !config ||
        config.template ||
        config.cancellation !== 'confirmed' ||
        !config.cancellationOn
      )
        return [];
      const aliases = [bill.name, ...config.aliases].map(merchantKey);
      return data.evidence
        .filter((e) => {
          if (
            !e.eligible ||
            e.amountPence <= 0 ||
            e.postedOn < config.cancellationOn! ||
            e.postedOn > data.asOf
          )
            return false;
          const links = data.allocations.filter(
            (a) =>
              (e.kind === 'account' ? a.transactionId : a.creditEntryId) ===
              e.id
          );
          if (links.length)
            return links.some(
              (a) =>
                data.overrides.find((o) => o.id === a.occurrenceId)?.billId ===
                  bill.id && a.kind === 'payment'
            );
          return (
            !!config.source &&
            config.source.kind === e.kind &&
            config.source.id === e.sourceId &&
            aliases.includes(merchantKey(e.merchant))
          );
        })
        .flatMap((evidence) => {
          const id = `charge:${bill.id}:${evidence.kind}:${evidence.id}`;
          const attention = data.attention.find((a) => a.id === id);
          return attention?.dismissed ||
            (attention?.until && attention.until >= data.asOf)
            ? []
            : [{ id, bill, evidence }];
        });
    });
}

export const billSavingsSelectionSchema = z
  .object({
    billId: z.string().min(1),
    stopOn: calendarDateSchema,
    exitFeePence: z.number().int().min(0).max(2147483647).nullable(),
  })
  .strict();
export function previewBillSavings(
  data: BillsWorkspace,
  today: string,
  selections: z.infer<typeof billSavingsSelectionSchema>[]
) {
  calendarDateSchema.parse(today);
  selections.forEach((s) => billSavingsSelectionSchema.parse(s));
  if (new Set(selections.map((s) => s.billId)).size !== selections.length)
    throw Error('Select each bill once.');
  const end = addCalendarDays(addCalendarMonths(today, 12), -1);
  const occurrences = billOccurrences(data, today, end, today);
  const items = selections.map((selection) => {
    const bill = data.bills.find((b) => b.id === selection.billId);
    const config = latestBillRevision(data, selection.billId)?.config;
    if (
      !bill ||
      bill.archivedAt ||
      !config ||
      config.template ||
      config.cancellation === 'confirmed'
    )
      throw Error('Choose active commitments.');
    const earliestOn = addCalendarDays(today, config.noticeDays);
    if (selection.stopOn < earliestOn)
      throw Error(
        'Use a stop date that allows for the recorded notice period.'
      );
    const avoidable = occurrences.filter(
      (o) =>
        o.billId === bill.id &&
        o.dueOn >= selection.stopOn &&
        !['paid', 'skipped', 'waived'].includes(o.status)
    );
    const summary = billSummary(avoidable);
    const inWindow = selection.stopOn <= end;
    return {
      ...selection,
      name: bill.name,
      earliestOn,
      inWindow,
      avoidedPence: summary.remainingPence,
      unknownCount: summary.unknownCount,
      variable: avoidable.some((o) => o.config.variable),
      netPence: !inWindow
        ? 0
        : selection.exitFeePence == null
        ? null
        : summary.remainingPence - selection.exitFeePence,
    };
  });
  const avoidedPence = items.reduce((sum, i) => sum + i.avoidedPence, 0);
  const knownFeesPence = items.reduce(
    (sum, i) => sum + (i.inWindow ? i.exitFeePence ?? 0 : 0),
    0
  );
  return {
    from: today,
    to: end,
    items,
    avoidedPence,
    knownFeesPence,
    unknownFees: items.filter((i) => i.inWindow && i.exitFeePence == null)
      .length,
    unknownCount: items.reduce((sum, i) => sum + i.unknownCount, 0),
    knownNetPence: avoidedPence - knownFeesPence,
    monthlyEquivalentPence: Number((BigInt(avoidedPence) + 6n) / 12n),
  };
}
