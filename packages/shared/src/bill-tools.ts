import { z } from 'zod';
import { addCalendarDays, addCalendarMonths } from './calendar';
import { calendarDateSchema } from './savings';
import { type BillsWorkspace } from './bills';

const money = z.number().int().min(0).max(2_147_483_647);
export const billAmountChangeSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('set'), value: money }).strict(),
  z.object({ method: z.literal('split_total'), value: money }).strict(),
  z
    .object({
      method: z.enum(['increase_amount', 'decrease_amount']),
      value: money,
    })
    .strict(),
  z
    .object({
      method: z.literal('increase_percent'),
      value: z.number().int().min(0).max(1000000),
    })
    .strict(),
  z
    .object({
      method: z.literal('decrease_percent'),
      value: z.number().int().min(0).max(10000),
    })
    .strict(),
]);
export type BillAmountChange = z.infer<typeof billAmountChangeSchema>;

/** Percentage values are basis points; round each resulting instalment half up. */
export function changeBillAmounts(
  values: readonly (number | null)[],
  input: BillAmountChange
) {
  const change = billAmountChangeSchema.parse(input);
  values.forEach((value) => money.nullable().parse(value));
  if (!values.length) throw Error('Choose at least one amount.');
  if (change.method === 'split_total') {
    const count = BigInt(values.length),
      total = BigInt(change.value);
    return values.map((_, i) =>
      Number(total / count + (BigInt(i) < total % count ? 1n : 0n))
    );
  }
  return values.map((value) => {
    if (change.method === 'set') return change.value;
    if (value == null) return null;
    const v = BigInt(value),
      delta = BigInt(change.value);
    const next =
      change.method === 'increase_amount'
        ? v + delta
        : change.method === 'decrease_amount'
        ? v - delta
        : (v *
            (change.method === 'increase_percent'
              ? 10000n + delta
              : 10000n - delta) +
            5000n) /
          10000n;
    if (next < 0n || next > 2_147_483_647n)
      throw Error(
        'The adjustment must keep every amount between £0 and £21,474,836.47.'
      );
    return Number(next);
  });
}

/** Apply another adjustment to the current selected draft, keeping other dates untouched. */
export function changeSelectedBillInstalments(
  entries: readonly { dueOn: string; amountPence: number | null }[],
  selectedDates: readonly string[],
  input: BillAmountChange,
  minimumDate?: string
) {
  entries.forEach((entry) => {
    calendarDateSchema.parse(entry.dueOn);
    money.nullable().parse(entry.amountPence);
  });
  if (minimumDate) calendarDateSchema.parse(minimumDate);
  if (new Set(entries.map((entry) => entry.dueOn)).size !== entries.length)
    throw Error('Give each installment a different date before adjusting it.');
  if (
    !selectedDates.length ||
    new Set(selectedDates).size !== selectedDates.length
  )
    throw Error('Choose at least one installment, once each.');
  const chosen = entries
    .filter((entry) => selectedDates.includes(entry.dueOn))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  if (
    chosen.length !== selectedDates.length ||
    chosen.some((entry) => minimumDate && entry.dueOn < minimumDate)
  )
    throw Error('Choose installments on or after the revision date.');
  const changed = changeBillAmounts(
    chosen.map((entry) => entry.amountPence),
    input
  );
  const amounts = new Map(
    chosen.map((entry, index) => [entry.dueOn, changed[index]!])
  );
  return entries.map((entry) =>
    amounts.has(entry.dueOn)
      ? { ...entry, amountPence: amounts.get(entry.dueOn)! }
      : { ...entry }
  );
}

export const billInstalmentPlanSchema = z
  .object({
    anchorOn: calendarDateSchema,
    frequency: z.enum(['days', 'weeks', 'months', 'years']),
    interval: z.number().int().min(1).max(120),
    count: z.number().int().min(1).max(120),
    amountPence: money.nullable(),
    step: billAmountChangeSchema.nullable().default(null),
  })
  .strict()
  .refine(
    (p) => !p.step || !['set', 'split_total'].includes(p.step.method),
    'Choose an increase or decrease between instalments.'
  );

export function buildBillInstalments(
  input: z.input<typeof billInstalmentPlanSchema>
) {
  const plan = billInstalmentPlanSchema.parse(input);
  // Generate each date from the original anchor, including schedules longer than the preview window.
  let amount = plan.amountPence;
  return Array.from({ length: plan.count }, (_, ordinal) => {
    const date =
      plan.frequency === 'days' || plan.frequency === 'weeks'
        ? addCalendarDays(
            plan.anchorOn,
            ordinal * plan.interval * (plan.frequency === 'weeks' ? 7 : 1)
          )
        : null;
    // billDates is bounded to two years; use the same anchor/calendar helpers for longer plans.
    const dueOn =
      date ??
      addCalendarMonths(
        plan.anchorOn,
        ordinal * plan.interval * (plan.frequency === 'years' ? 12 : 1)
      );
    calendarDateSchema.parse(dueOn);
    if (ordinal && plan.step)
      amount = changeBillAmounts([amount], plan.step)[0]!;
    return { dueOn, amountPence: amount };
  });
}

export function billReminders(
  data: Pick<BillsWorkspace, 'bills' | 'revisions' | 'attention'>,
  today: string,
  options: { includeHidden?: boolean; includeFuture?: boolean } = {}
) {
  calendarDateSchema.parse(today);
  return data.bills
    .filter((b) => !b.archivedAt)
    .flatMap((bill) => {
      const revisions = data.revisions
        .filter((r) => r.billId === bill.id)
        .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      const current = revisions.filter((r) => r.effectiveFrom <= today).at(-1);
      const config = current?.config;
      if (
        !current ||
        !config ||
        config.template ||
        (config.cancellation === 'confirmed' &&
          config.cancellationOn &&
          config.cancellationOn <= today)
      )
        return [];
      const settings = config.reminders;
      const estimated =
        !settings.cancellationOn &&
        !config.cancelBy &&
        !!config.renewalOn &&
        config.noticeDays > 0;
      const cancelOn =
        settings.cancellationOn ??
        config.cancelBy ??
        (estimated
          ? addCalendarDays(config.renewalOn!, -config.noticeDays)
          : config.trialEndsOn);
      const entries = [
        {
          kind: 'cancel',
          date: cancelOn,
          enabled:
            settings.cancellationEnabled && config.cancellation !== 'confirmed',
          label: `Cancel-by${estimated ? ' (estimated)' : ''}`,
          leadDays: settings.cancellationLeadDays ?? config.leadDays,
        },
        {
          kind: 'trial',
          date: config.trialEndsOn,
          enabled: settings.trialEnabled,
          label: 'Trial ends',
          leadDays: config.leadDays,
        },
        {
          kind: 'renewal',
          date: config.renewalOn,
          enabled: settings.renewalEnabled,
          label: 'Contract renewal',
          leadDays: config.leadDays,
        },
        {
          kind: 'followup',
          date: config.care.followUpOn,
          enabled: config.cancellation === 'requested',
          label: 'Follow up cancellation',
          leadDays: 0,
        },
        {
          kind: 'review',
          date: config.care.reviewOn,
          enabled:
            config.cancellation === 'none' && config.care.reviewEveryMonths > 0,
          label: 'Still worth keeping?',
          leadDays: config.leadDays,
        },
      ].map((entry) => ({ ...entry, config }));
      // A scheduled revision can start inside the reminder lead time. Include its
      // applicable stages now, excluding stages superseded by another revision.
      const prices = revisions.flatMap((revision, index) => {
        if (
          revision.effectiveFrom < current.effectiveFrom ||
          revision.config.template
        )
          return [];
        const next = revisions[index + 1];
        return revision.config.priceStages
          .filter(
            (s) =>
              s.startsOn > revision.config.anchorOn &&
              (!revision.config.endOn || s.startsOn <= revision.config.endOn) &&
              (revision.config.cancellation !== 'confirmed' ||
                !revision.config.cancellationOn ||
                s.startsOn < revision.config.cancellationOn) &&
              s.startsOn >= revision.effectiveFrom &&
              (!next || s.startsOn < next.effectiveFrom)
          )
          .map((s) => ({
            kind: 'price',
            date: s.startsOn,
            enabled: revision.config.care.priceReminder,
            label: s.label ? `Price change · ${s.label}` : 'Price changes',
            leadDays: revision.config.leadDays,
            config: revision.config,
          }));
      });
      entries.push(...prices);
      return entries.flatMap((entry) => {
        if (
          !entry.enabled ||
          !entry.date ||
          (!options.includeFuture &&
            entry.date > addCalendarDays(today, entry.leadDays))
        )
          return [];
        const id = `${bill.id}:${entry.kind}:${entry.date}`;
        const attention = data.attention.find((a) => a.id === id);
        const hidden =
          !!attention &&
          (attention.dismissed ||
            (!!attention.until && attention.until >= today));
        if (hidden && !options.includeHidden) return [];
        return [{ ...entry, date: entry.date, id, bill, hidden, attention }];
      });
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
