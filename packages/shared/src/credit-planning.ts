import { z } from 'zod';
import { addCalendarDays, addCalendarMonths } from './calendar';
import { calendarDateSchema } from './savings';
import { creditCardFigures, creditSpending, type CreditOverview } from './credit';
import { changeBillAmounts } from './bill-tools';

const money = z.number().int().min(0).max(2147483647);
export const creditMonthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}$/)
  .refine((month) => calendarDateSchema.safeParse(`${month}-01`).success, 'Choose a valid month.');
export const creditInstallmentPlanSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(160),
    dates: z
      .array(z.object({ dueOn: calendarDateSchema, amountPence: money }).strict())
      .min(1)
      .max(120),
  })
  .strict()
  .refine(
    (plan) => new Set(plan.dates.map((date) => date.dueOn)).size === plan.dates.length,
    'Use a different date for each installment.',
  );
export type CreditInstallmentPlan = z.infer<typeof creditInstallmentPlanSchema>;
export const creditRepaymentPlanningSchema = z
  .object({
    regularMonthlyPence: money.nullable().default(null),
    spendingLimitPence: money.nullable().default(null),
    payoffOn: calendarDateSchema.nullable().default(null),
    payoffAmountPence: money.nullable().default(null),
    installments: z.array(creditInstallmentPlanSchema).max(100).default([]),
    months: z
      .array(z.object({ month: creditMonthSchema, targetPence: money }).strict())
      .max(120)
      .default([]),
  })
  .strict()
  .superRefine((plan, ctx) => {
    if ((plan.payoffOn == null) !== (plan.payoffAmountPence == null))
      ctx.addIssue({
        code: 'custom',
        message: 'Enter both the final payment date and amount, or leave both blank.',
      });
    if (new Set(plan.installments.map((row) => row.id)).size !== plan.installments.length)
      ctx.addIssue({ code: 'custom', message: 'Include each installment plan once.' });
    if (new Set(plan.months.map((row) => row.month)).size !== plan.months.length)
      ctx.addIssue({ code: 'custom', message: 'Set one repayment target per month.' });
  });
export type CreditRepaymentPlanning = z.infer<typeof creditRepaymentPlanningSchema>;
export const creditPlanningSaveSchema = z
  .object({
    version: z.number().int().positive(),
    planning: creditRepaymentPlanningSchema.nullable(),
  })
  .strict();

export function buildCreditInstallments(totalPence: number, count: number, firstOn: string) {
  money.positive().parse(totalPence);
  z.number().int().min(1).max(120).parse(count);
  calendarDateSchema.parse(firstOn);
  const amounts = changeBillAmounts(
    Array.from({ length: count }, () => 0),
    { method: 'split_total', value: totalPence },
  );
  return amounts.map((amountPence, index) => ({
    dueOn: addCalendarMonths(firstOn, index),
    amountPence,
  }));
}

/** Monthly budgets are intentions; they never post repayments or change the card balance. */
export function creditMonthlyPlanning(data: CreditOverview, month: string) {
  creditMonthSchema.parse(month);
  const from = `${month}-01`,
    to = addCalendarDays(addCalendarMonths(from, 1), -1);
  const actualThrough = to < data.asOf ? to : data.asOf;
  const rows = data.cards.map((card) => {
    const planning = creditRepaymentPlanningSchema.parse(card.repaymentPlanning ?? {});
    const entries = data.entries.filter((entry) => entry.cardId === card.id);
    const actual = creditSpending(entries, from, actualThrough);
    const figures = creditCardFigures(card, entries, data.statements, data.asOf, data.balanceSnapshots ?? []);
    const statement =
      figures.latestStatement?.dueOn.slice(0, 7) === month ? figures.latestStatement : null;
    const minimumRemainingPence = statement ? figures.payment!.minimumRemainingPence : null;
    const installmentDates = planning.installments.flatMap((plan) =>
      plan.dates
        .filter((date) => date.dueOn.slice(0, 7) === month)
        .map((date) => ({ ...date, planId: plan.id, name: plan.name })),
    );
    const installmentPence = installmentDates.reduce((sum, date) => sum + date.amountPence, 0);
    const override = planning.months.find((row) => row.month === month);
    const payoff = planning.payoffOn?.slice(0, 7) === month;
    const regularPence =
      planning.payoffOn && month > planning.payoffOn.slice(0, 7) ? 0 : planning.regularMonthlyPence;
    const explicit = !!override || payoff || regularPence != null || installmentDates.length > 0;
    // Final and month-specific targets replace the whole month's target, including installments.
    const targetPence =
      override?.targetPence ??
      (payoff
        ? planning.payoffAmountPence!
        : explicit
        ? (regularPence ?? 0) + installmentPence
        : minimumRemainingPence != null
        ? minimumRemainingPence + actual.paymentsPence
        : figures.balancePence != null && figures.balancePence <= 0
        ? 0
        : null);
    const remainingPence =
      targetPence == null ? null : Math.max(0, targetPence - actual.paymentsPence);
    const minimumGapPence =
      minimumRemainingPence == null || remainingPence == null
        ? null
        : Math.max(0, minimumRemainingPence - remainingPence);
    const installmentGapPence =
      explicit && targetPence != null ? Math.max(0, installmentPence - targetPence) : 0;
    const future = month > data.asOf.slice(0, 7);
    return {
      card,
      planning,
      ...actual,
      installmentDates,
      installmentPence,
      targetPence,
      remainingPence,
      minimumRemainingPence,
      minimumGapPence,
      installmentGapPence,
      statement,
      explicit,
      future,
      spendingLimitPence: planning.spendingLimitPence,
      spendingRoomPence:
        planning.spendingLimitPence == null
          ? null
          : planning.spendingLimitPence - actual.spendingPence,
      pendingPence: entries
        .filter(
          (entry) =>
            entry.status === 'pending' &&
            entry.postedOn >= from &&
            entry.postedOn <= actualThrough &&
            ['purchase', 'cash_advance', 'fee'].includes(entry.kind),
        )
        .reduce((sum, entry) => sum + Math.max(0, entry.amountPence), 0),
      unknownMinimum:
        minimumRemainingPence == null &&
        (figures.balancePence == null || figures.debtPence > 0 || installmentDates.length > 0),
    };
  });
  return {
    month,
    from,
    to,
    rows,
    spendingPence: rows.reduce((sum, row) => sum + row.spendingPence, 0),
    paymentsPence: rows.reduce((sum, row) => sum + row.paymentsPence, 0),
    targetPence: rows.reduce((sum, row) => sum + (row.targetPence ?? 0), 0),
    remainingPence: rows.reduce((sum, row) => sum + (row.remainingPence ?? 0), 0),
    unknownTargets: rows.filter((row) => row.targetPence == null).length,
  };
}
