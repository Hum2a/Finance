import { z } from 'zod';
import {
  activityIsaSubscriptions,
  activityTotals,
  type ActivityResponse,
} from './activity';
import { carryForwardBalances } from './carry-forward';
import {
  limitsForTaxYear,
  isaTaxYears,
  summariseIsaAllowance,
  ISA_LIMITS_BY_TAX_YEAR,
} from './isa-allowance';
import { summariseLifetimeIsa } from './lifetime-isa';
import {
  isTaxableSavingsAccount,
  projectPsa,
  psaResponseSchema,
  PSA_RULES_BY_TAX_YEAR,
  type TaxPreferences,
} from './psa';
import {
  employmentIncomeByYear,
  freelanceProfit,
  freelanceProfitByYear,
  monthlySalaryPence,
  recordedSalary,
  taxPaymentSchema,
  type Invoice,
  type BusinessExpense,
  type TaxPayment,
} from './self-assessment';
import { calendarDateSchema, isaTypeSchema, taxYearSchema } from './savings';
import { taxYearEndDate, ukTaxYear } from './tax-year';

const pence = z.number().int();
const accountIdentity = z.object({
  accountId: z.string(),
  account: z.string(),
  provider: z.string().nullable(),
  archived: z.boolean(),
});
const interestRow = accountIdentity.extend({
  interestPence: pence,
  payments: z.number().int().nonnegative(),
});
const interestSection = z.object({
  rows: z.array(interestRow),
  totalPence: pence,
});
const bucket = z.object({
  usedPence: pence,
  limitPence: pence,
  remainingPence: pence,
});
export const taxYearReportSchema = z.object({
  taxYear: taxYearSchema,
  from: calendarDateSchema,
  to: calendarDateSchema,
  openingOn: calendarDateSchema,
  generatedOn: calendarDateSchema,
  recordedThrough: calendarDateSchema,
  complete: z.boolean(),
  years: z.array(taxYearSchema),
  taxableInterest: interestSection,
  isaInterest: interestSection.nullable(),
  isaSubscriptions: z
    .object({
      rows: z.array(
        accountIdentity.extend({
          isaType: isaTypeSchema,
          subscriptionsPence: pence,
        })
      ),
      byType: z.array(
        z.object({ isaType: isaTypeSchema, subscriptionsPence: pence })
      ),
      limits: z
        .object({
          overall: bucket,
          lifetime: bucket,
          cash: bucket.nullable(),
          assumed: z.boolean(),
          cashLimitAssumesUnder65: z.boolean(),
        })
        .nullable(),
    })
    .nullable(),
  lifetimeIsa: z
    .object({
      rows: z.array(
        accountIdentity.extend({
          contributionsPence: pence,
          bonusCreditedPence: pence,
          bonusDuePence: pence,
          bonusReceivedForContributionsPence: pence,
          bonusPendingPence: pence,
        })
      ),
    })
    .nullable(),
  psa: z
    .object({
      summary: psaResponseSchema.nullable(),
      hasInterest: z.boolean(),
      note: z.string().nullable(),
    })
    .nullable(),
  freelance: z
    .object({
      hasRecords: z.boolean(),
      incomePence: pence,
      expensesPence: pence,
      profitPence: pence,
      invoiceCount: z.number().int(),
      expenseCount: z.number().int(),
      taxPaidDuringYearPence: pence,
      taxPaidForLiabilityYearPence: pence,
      paymentsDuringYear: z.array(taxPaymentSchema),
    })
    .nullable(),
  salary: z
    .object({
      grossPence: pence,
      monthlyPence: pence,
      payePence: pence.nullable(),
      entry: z.enum(['monthly', 'annual']),
      basis: z.enum(['records', 'annual']).default('annual'),
      incomplete: z.boolean().default(false),
    })
    .nullable(),
  balances: z.array(
    accountIdentity.extend({
      openedOn: calendarDateSchema,
      openedDuringYear: z.boolean(),
      openingPence: pence.nullable(),
      closingPence: pence.nullable(),
      changePence: pence.nullable(),
      openingRecordedOn: calendarDateSchema.nullable(),
      closingRecordedOn: calendarDateSchema.nullable(),
    })
  ),
  notes: z.array(z.string()),
});
export type TaxYearReport = z.infer<typeof taxYearReportSchema>;
export type ReportInput = ActivityResponse &
  Partial<TaxPreferences> & {
    invoices?: Invoice[];
    expenses?: BusinessExpense[];
    taxPayments?: TaxPayment[];
    salaryGrossPenceByYear?: Record<string, number | null>;
    salaryPayePenceByYear?: Record<string, number | null>;
    salaryEntryByYear?: Record<string, 'monthly' | 'annual' | null>;
    salaryIncompleteByYear?: Record<string, boolean>;
    salaryRecordModeByYear?: Record<string, 'records' | 'annual'>;
  };
/** Paths use 2025-26; also accept the decoded slash from an encoded 2025%2F26. */
export function reportTaxYearFromPath(path: string) {
  return reportTaxYearPathSchema.parse(path);
}
export const reportTaxYearPathSchema = z
  .string()
  .transform((path) =>
    /^\d{4}-\d{2}$/.test(path) ? path.replace('-', '/') : path
  )
  .pipe(taxYearSchema);
export function reportTaxYearPath(taxYear: string) {
  return taxYearSchema.parse(taxYear).replace('/', '-');
}
/** The most recent completed year, including on 5 April before the current year ends. */
export function lastCompletedTaxYear(today: string) {
  calendarDateSchema.parse(today);
  return ukTaxYear(`${ukTaxYear(today).slice(0, 4)}-04-05`);
}

/** Recorded values only: no planned interest, accrual estimates or invented zero balances. */
export function buildTaxYearReport(
  input: ReportInput,
  taxYear: string
): TaxYearReport {
  taxYearSchema.parse(taxYear);
  const from = `${taxYear.slice(0, 4)}-04-06`,
    to = taxYearEndDate(taxYear),
    openingOn = `${taxYear.slice(0, 4)}-04-05`;
  const recordedThrough = input.asOf < to ? input.asOf : to;
  const posted = input.entries.filter(
    (e) => !e.isPlanned && e.contributedOn <= recordedThrough
  );
  const inYear = posted.filter(
    (e) => e.contributedOn >= from && e.contributedOn <= to
  );
  const identity = (account: ReportInput['accounts'][number]) => ({
    accountId: account.id,
    account: account.name,
    provider:
      input.providers.find((p) => p.id === account.providerId)?.name ?? null,
    archived: account.archivedAt != null,
  });
  const interest = (isa: boolean) => {
    const rows = input.accounts
      .filter((a) => (isa ? a.isIsa : isTaxableSavingsAccount(a)))
      .flatMap((a) => {
        const entries = inYear.filter(
          (e) => e.accountId === a.id && e.kind === 'interest'
        );
        return entries.length
          ? [
              {
                ...identity(a),
                interestPence: activityTotals(entries, from, to).interestPence,
                payments: entries.length,
              },
            ]
          : [];
      })
      .sort((a, b) => a.account.localeCompare(b.account));
    return {
      rows,
      totalPence: rows.reduce((sum, r) => sum + r.interestPence, 0),
    };
  };
  const taxableInterest = interest(false),
    isaAccounts = input.accounts.filter((a) => a.isIsa);
  const subscriptions = activityIsaSubscriptions(
    input.accounts,
    posted,
    taxYear,
    recordedThrough
  );
  const subscriptionRows = subscriptions
    .flatMap((s) => {
      const a = input.accounts.find((a) => a.id === s.accountId)!;
      return inYear.some(
        (e) => e.accountId === a.id && e.isaTreatment !== 'none'
      )
        ? [
            {
              ...identity(a),
              isaType: s.isaType,
              subscriptionsPence: s.amountPence,
            },
          ]
        : [];
    })
    .sort(
      (a, b) =>
        a.isaType.localeCompare(b.isaType) || a.account.localeCompare(b.account)
    );
  const firstIsaYear = Object.keys(ISA_LIMITS_BY_TAX_YEAR).sort()[0]!;
  const limits =
    taxYear >= firstIsaYear
      ? limitsForTaxYear(taxYear, input.dateOfBirth ?? null)
      : null;
  const allowance = limits
    ? summariseIsaAllowance(subscriptions, limits)
    : null;
  const byType = [...new Set(subscriptionRows.map((s) => s.isaType))].map(
    (isaType) => ({
      isaType,
      subscriptionsPence:
        allowance?.byType[isaType] ??
        subscriptionRows
          .filter((s) => s.isaType === isaType)
          .reduce((sum, s) => sum + s.subscriptionsPence, 0),
    })
  );
  const lisaAccounts = isaAccounts.filter((a) => a.isaType === 'lifetime');
  const lifetimeRows = lisaAccounts.flatMap((a) => {
    const entries = inYear.filter((e) => e.accountId === a.id);
    if (
      !entries.some(
        (e) =>
          (e.kind === 'deposit' && e.isaTreatment === 'subscription') ||
          e.kind === 'government_bonus'
      )
    )
      return [];
    const detail = summariseLifetimeIsa(
      { ...input, asOf: recordedThrough, entries: posted },
      a.id
    ).byTaxYear.find((y) => y.taxYear === taxYear);
    return [
      {
        ...identity(a),
        contributionsPence: detail?.contributionsPence ?? 0,
        bonusCreditedPence: activityTotals(entries, from, to)
          .governmentBonusPence,
        bonusDuePence: detail?.bonusDuePence ?? 0,
        bonusReceivedForContributionsPence: detail?.bonusReceivedPence ?? 0,
        bonusPendingPence: detail?.bonusPendingPence ?? 0,
      },
    ];
  });
  const profitMap = freelanceProfitByYear(
    input.invoices ?? [],
    input.expenses ?? [],
    recordedThrough
  );
  const band = input.taxBandByYear?.[taxYear];
  const psaKnownYear = taxYear >= Object.keys(PSA_RULES_BY_TAX_YEAR).sort()[0]!;
  // Setting asOf to year end disables projection. Entries remain capped at the real report cut-off.
  const psa =
    band && psaKnownYear
      ? projectPsa(
          {
            ...input,
            asOf: to,
            entries: posted,
            estimatedFreelanceProfitPenceByYear: profitMap,
            employmentIncomePenceByYear: employmentIncomeByYear(
              input.salaryGrossPenceByYear
            ),
          },
          taxYear
        )
      : null;
  let freelance: TaxYearReport['freelance'] = null;
  if (
    input.invoices !== undefined ||
    input.expenses !== undefined ||
    input.taxPayments !== undefined
  ) {
    const invoices = (input.invoices ?? []).filter(
      (r) =>
        r.status === 'paid' &&
        r.paidOn &&
        r.paidOn <= recordedThrough &&
        ukTaxYear(r.paidOn) === taxYear
    );
    const expenses = (input.expenses ?? []).filter(
      (r) => r.spentOn <= recordedThrough && ukTaxYear(r.spentOn) === taxYear
    );
    const payments = (input.taxPayments ?? []).filter(
      (r) => r.paidOn <= input.asOf
    );
    const during = payments.filter(
      (r) => r.paidOn <= recordedThrough && ukTaxYear(r.paidOn) === taxYear
    );
    const towards = payments.filter((r) => r.taxYear === taxYear);
    freelance = {
      ...freelanceProfit(
        input.invoices ?? [],
        input.expenses ?? [],
        taxYear,
        recordedThrough
      ),
      hasRecords:
        invoices.length + expenses.length + during.length + towards.length > 0,
      invoiceCount: invoices.length,
      expenseCount: expenses.length,
      paymentsDuringYear: during,
      taxPaidDuringYearPence: during.reduce((s, r) => s + r.amountPence, 0),
      taxPaidForLiabilityYearPence: towards.reduce(
        (s, r) => s + r.amountPence,
        0
      ),
    };
  }
  const salaryGross = recordedSalary(input.salaryGrossPenceByYear, taxYear);
  const salary =
    salaryGross == null
      ? null
      : {
          grossPence: salaryGross,
          monthlyPence: monthlySalaryPence(salaryGross),
          payePence: input.salaryRecordModeByYear?.[taxYear] === 'records' ? recordedSalary(input.salaryPayePenceByYear, taxYear) : recordedSalary(input.salaryPayePenceByYear, taxYear) ?? 0,
          basis: input.salaryRecordModeByYear?.[taxYear] ?? 'annual',
          incomplete: input.salaryIncompleteByYear?.[taxYear] ?? false,
          entry:
            input.salaryEntryByYear?.[taxYear] === 'monthly'
              ? 'monthly'
              : 'annual',
        };
  const balances = input.accounts
    .filter(
      (a) =>
        (a.openedOn <= to && a.openedOn <= input.asOf) ||
        inYear.some((e) => e.accountId === a.id)
    )
    .map((a) => {
      const snapshots = input.snapshots
        .filter(
          (s) =>
            s.accountId === a.id &&
            s.recordedOn >= a.openedOn &&
            s.recordedOn <= input.asOf
        )
        .sort((x, y) => x.recordedOn.localeCompare(y.recordedOn));
      const at = (date: string) =>
        carryForwardBalances({
          from: date,
          to: date,
          accountId: a.id,
          totalAccountIds: [],
          snapshots,
        }).account?.[0]?.balancePence ?? null;
      const openingPence =
        a.openedOn <= openingOn && input.asOf > openingOn
          ? at(openingOn)
          : null;
      const closingPence = input.asOf > to ? at(to) : null;
      return {
        ...identity(a),
        openedOn: a.openedOn,
        openedDuringYear: a.openedOn >= from && a.openedOn <= to,
        openingPence,
        closingPence,
        changePence:
          openingPence != null && closingPence != null
            ? closingPence - openingPence
            : null,
        openingRecordedOn:
          openingPence == null
            ? null
            : snapshots.filter((s) => s.recordedOn <= openingOn).at(-1)
                ?.recordedOn ?? null,
        closingRecordedOn:
          closingPence == null
            ? null
            : snapshots.filter((s) => s.recordedOn <= to).at(-1)?.recordedOn ??
              null,
      };
    })
    .sort((a, b) => a.account.localeCompare(b.account));
  return taxYearReportSchema.parse({
    taxYear,
    from,
    to,
    openingOn,
    generatedOn: input.asOf,
    recordedThrough,
    complete: input.asOf > to,
    years: [
      ...new Set([
        ...isaTaxYears(
          input.accounts.map((a) => a.openedOn),
          input.asOf,
          input.entries.map((e) => e.contributedOn)
        ),
        lastCompletedTaxYear(input.asOf),
        taxYear,
        ...(input.invoices ?? []).flatMap((i) =>
          i.paidOn ? [ukTaxYear(i.paidOn)] : []
        ),
        ...(input.expenses ?? []).map((e) => ukTaxYear(e.spentOn)),
        ...(input.taxPayments ?? []).flatMap((p) => [
          p.taxYear,
          ukTaxYear(p.paidOn),
        ]),
      ]),
    ]
      .sort()
      .reverse(),
    taxableInterest,
    isaInterest: isaAccounts.length ? interest(true) : null,
    isaSubscriptions: isaAccounts.length
      ? {
          rows: subscriptionRows,
          byType,
          limits:
            allowance && limits
              ? {
                  overall: allowance.overall,
                  lifetime: allowance.lifetime,
                  cash: allowance.cash,
                  assumed: limits.assumed,
                  cashLimitAssumesUnder65: limits.cashLimitAssumesUnder65,
                }
              : null,
        }
      : null,
    lifetimeIsa: lisaAccounts.length ? { rows: lifetimeRows } : null,
    psa: {
      summary: psa,
      hasInterest: taxableInterest.rows.length > 0,
      note: !psaKnownYear
        ? 'PSA rules are not configured for this tax year.'
        : !band
        ? `Set your ${taxYear} tax band in Settings to calculate the allowance and excess.`
        : psa?.otherIncomePence == null
        ? 'Other income is unknown. No starting-rate or unused personal-allowance relief is assumed.'
        : null,
    },
    freelance,
    salary,
    balances,
    notes: [
      'Only posted interest paid or credited in the selected tax year is included. Planned entries and projected accruals are excluded.',
      'Archived accounts remain in this report. Permanently deleted records cannot be reconstructed.',
      'Opening and closing balances use the latest recorded statement on or before each 5 April. Missing balances remain unknown; net change is shown only when both are recorded.',
      'ISA subscriptions use the shared flexible-ISA treatment; formal ISA transfers and government bonuses do not consume subscription allowance.',
      'LISA bonuses credited during the year follow their payment date. Entitlement and pending bonus relate to contributions made in the selected year, as at the report cut-off.',
      'Cash-basis freelance income follows paid dates; expenses follow spent dates. Tax paid during the year and payments towards that year’s liability are separate totals.',
      `${input.salaryRecordModeByYear?.[taxYear] === 'records' ? 'Employment salary is gross pay received in this tax year across payroll sources. The monthly equivalent is an average of recorded gross divided by twelve, not a forecast.' : 'Employment salary is the yearly gross entered for this tax year. A manual monthly figure means twelve equal months.'} PAYE is income tax already taken from pay; Class 1 National Insurance is not included. A missing salary is left out rather than treated as zero.`,
      'This is a summary of your recorded data, not a complete tax return or tax advice.',
      ...(input.salaryIncompleteByYear?.[taxYear] ? ['Employment payslip details are incomplete. Salary and PAYE are known subtotals only; missing amounts are not inferred from net pay.'] : []),
      ...(input.salaryRecordModeByYear?.[taxYear] === 'records' ? ['Employment totals use dated received payments across payroll sources, excluding future pay; saved manual annual totals are not added again.'] : []),
      ...(input.asOf <= to
        ? [
            'This tax year has not ended. Values are recorded through the report date; closing balances are not yet available.',
          ]
        : []),
    ],
  });
}

export const REPORT_CSV_COLUMNS = [
  'section',
  'tax_year',
  'provider',
  'account',
  'metric',
  'amount_pence',
  'date',
  'reference',
  'notes',
] as const;
export function taxYearReportCsvRows(
  report: TaxYearReport
): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  const add = (
    section: string,
    metric: string,
    amount: number | null,
    extras: Record<string, unknown> = {}
  ) =>
    rows.push({
      section,
      tax_year: report.taxYear,
      metric,
      amount_pence: amount,
      ...extras,
    });
  const empty = (section: string) =>
    add(section, 'recorded_data', null, { notes: 'Nothing recorded' });
  const identity = (r: z.infer<typeof accountIdentity>) => ({
    account: r.account,
    provider: r.provider,
    reference: r.accountId,
    notes: r.archived ? 'Archived account' : '',
  });
  for (const [section, data] of [
    ['taxable_interest', report.taxableInterest],
    ['isa_interest', report.isaInterest],
  ] as const) {
    if (!data) continue;
    if (!data.rows.length) empty(section);
    else {
      for (const row of data.rows)
        add(section, 'interest_received', row.interestPence, identity(row));
      add(section, 'total_interest', data.totalPence);
    }
  }
  if (report.isaSubscriptions) {
    const section = report.isaSubscriptions;
    if (!section.rows.length) empty('isa_subscriptions');
    else {
      for (const row of section.rows)
        add(
          'isa_subscriptions',
          row.isaType,
          row.subscriptionsPence,
          identity(row)
        );
      for (const row of section.byType)
        add(
          'isa_subscriptions',
          `type_total:${row.isaType}`,
          row.subscriptionsPence
        );
      if (section.limits)
        for (const [name, bucket] of [
          ['overall', section.limits.overall],
          ['lifetime', section.limits.lifetime],
          ['cash', section.limits.cash],
        ] as const) {
          if (bucket) {
            add('isa_limits', `${name}:used`, bucket.usedPence);
            add('isa_limits', `${name}:limit`, bucket.limitPence, {
              notes: section.limits.assumed
                ? 'Limits not yet confirmed'
                : section.limits.cashLimitAssumesUnder65
                ? 'Age unknown; cash limit assumes under 65'
                : '',
            });
            add('isa_limits', `${name}:remaining`, bucket.remainingPence);
          }
        }
    }
  }
  if (report.lifetimeIsa) {
    if (!report.lifetimeIsa.rows.length) empty('lifetime_isa');
    for (const row of report.lifetimeIsa.rows)
      for (const [metric, value] of [
        ['contributions', row.contributionsPence],
        ['bonus_credited_during_year', row.bonusCreditedPence],
        ['bonus_entitlement', row.bonusDuePence],
        [
          'bonus_received_for_contributions',
          row.bonusReceivedForContributionsPence,
        ],
        ['bonus_pending_at_cutoff', row.bonusPendingPence],
      ] as const)
        add('lifetime_isa', metric, value, identity(row));
  }
  if (report.psa) {
    if (!report.psa.hasInterest) empty('psa');
    else if (!report.psa.summary)
      add('psa', 'allowance_unknown', null, { notes: report.psa.note });
    else {
      const psa = report.psa.summary;
      for (const [metric, value] of [
        ['interest_received', psa.usedPence],
        ['allowance', psa.allowancePence],
        [
          'starting_rate_available',
          psa.otherIncomePence == null ? null : psa.startingRateAvailablePence,
        ],
        [
          'unused_personal_allowance_available',
          psa.otherIncomePence == null
            ? null
            : psa.personalAllowanceAvailablePence,
        ],
        ['interest_above_recorded_relief', psa.projectedExcessPence],
      ] as const)
        add('psa', metric, value, {
          notes:
            report.psa.note ??
            (psa.rulesAssumed ? 'Rules not yet confirmed' : ''),
        });
    }
  }
  if (report.salary) {
    for (const [metric, value] of [
      ['gross', report.salary.grossPence],
      ['monthly_equivalent', report.salary.monthlyPence],
      ['paye', report.salary.payePence],
    ] as const)
      add('salary', metric, value, {
        notes:
          report.salary.basis === 'records'
            ? `Received payroll payments; monthly equivalent is an average, not a forecast.${report.salary.incomplete ? ' Missing payslip details; known subtotals only.' : ''}`
            : report.salary.entry === 'monthly'
            ? 'Entered as twelve equal months'
            : 'Entered as a yearly total',
      });
  }
  if (report.freelance) {
    const data = report.freelance;
    if (!data.hasRecords) empty('freelance');
    else {
      for (const [metric, value] of [
        ['income_received', data.incomePence],
        ['allowable_expenses', data.expensesPence],
        ['profit', data.profitPence],
        ['tax_paid_during_year', data.taxPaidDuringYearPence],
        ['tax_paid_for_liability_year', data.taxPaidForLiabilityYearPence],
      ] as const)
        add('freelance', metric, value, {
          notes:
            metric === 'tax_paid_for_liability_year'
              ? `Recorded through ${report.generatedOn}`
              : 'Cash basis',
        });
      for (const p of data.paymentsDuringYear)
        add('tax_payments', p.kind, p.amountPence, {
          date: p.paidOn,
          reference: p.id,
          notes: `Liability tax year ${p.taxYear}`,
        });
    }
  }
  if (!report.balances.length) empty('balances');
  for (const row of report.balances) {
    const data = identity(row);
    add('balances', 'opening_balance', row.openingPence, {
      ...data,
      date: row.openingRecordedOn,
      notes:
        row.openingPence == null
          ? report.generatedOn <= report.openingOn
            ? 'Opening date has not passed'
            : row.openedDuringYear
            ? 'Opened during the year; no opening balance'
            : 'Nothing recorded at opening'
          : data.notes,
    });
    add('balances', 'closing_balance', row.closingPence, {
      ...data,
      date: row.closingRecordedOn,
      notes:
        row.closingPence == null
          ? report.complete
            ? 'Nothing recorded at closing'
            : 'Tax year has not ended'
          : data.notes,
    });
    add('balances', 'net_change', row.changePence, {
      ...data,
      notes:
        row.changePence == null
          ? 'Both recorded balances are needed'
          : data.notes,
    });
  }
  add('report', 'period', null, {
    date: report.generatedOn,
    notes: `${report.from} to ${report.to}; recorded through ${report.recordedThrough}`,
  });
  for (const note of report.notes)
    add('report_notes', 'note', null, { notes: note });
  return rows;
}
