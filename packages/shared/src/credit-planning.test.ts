import { describe, expect, it } from 'vitest';
import {
  creditBalance,
  creditCardSchema,
  creditEntrySchema,
  creditOverviewSchema,
  creditStatementSchema,
} from './credit';
import {
  buildCreditInstallments,
  creditMonthlyPlanning,
  creditRepaymentPlanningSchema,
} from './credit-planning';

const card = creditCardSchema.parse({
  id: 'card',
  userId: 'owner',
  createdAt: '2026-01-01T12:00:00Z',
  name: 'Lloyds',
  issuer: 'Lloyds',
  creditLimitPence: 500000,
  openedOn: '2026-01-01',
  openingRecordedOn: '2026-01-01',
  openingBalancePence: 100000,
  purchaseAprBps: 2490,
  purchasePromoAprBps: 0,
  purchasePromoEndsOn: '2028-01-01',
});
const entry = (patch: Record<string, unknown>) =>
  creditEntrySchema.parse({
    id: crypto.randomUUID(),
    userId: 'owner',
    createdAt: '2026-10-01T12:00:00Z',
    cardId: 'card',
    kind: 'purchase',
    amountPence: 60000,
    postedOn: '2026-10-01',
    ...patch,
  });
const statement = creditStatementSchema.parse({
  id: 'statement',
  userId: 'owner',
  createdAt: '2026-09-30T12:00:00Z',
  cardId: 'card',
  statementOn: '2026-09-30',
  dueOn: '2026-10-20',
  balancePence: 100000,
  minimumPence: 2500,
});
const data = (
  planning: Record<string, unknown> = {},
  entries: ReturnType<typeof entry>[] = [],
  statements = [statement],
) =>
  creditOverviewSchema.parse({
    asOf: '2026-10-06',
    cards: [{ ...card, repaymentPlanning: creditRepaymentPlanningSchema.parse(planning) }],
    entries,
    statements,
    accounts: [],
    providers: [],
  });
const plan = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Flex purchase',
  dates: buildCreditInstallments(60000, 3, '2026-10-31'),
};

describe('credit monthly planning', () => {
  it('splits exact totals from the original month-end anchor, including leap dates', () => {
    expect(buildCreditInstallments(10001, 3, '2028-01-31')).toEqual([
      { dueOn: '2028-01-31', amountPence: 3334 },
      { dueOn: '2028-02-29', amountPence: 3334 },
      { dueOn: '2028-03-31', amountPence: 3333 },
    ]);
    expect(buildCreditInstallments(2, 3, '2026-03-29').map((row) => row.amountPence)).toEqual([
      1, 1, 0,
    ]);
    expect(() => buildCreditInstallments(100, 121, '2026-01-01')).toThrow();
    expect(() => buildCreditInstallments(1.5, 3, '2026-01-01')).toThrow();
  });
  it('separates actual spending, repayments, pending reservations and future plans', () => {
    const entries = [
      entry({}),
      entry({ kind: 'refund', amountPence: -1000 }),
      entry({ kind: 'payment', amountPence: -1000 }),
      entry({ status: 'pending', amountPence: 3000 }),
      entry({ status: 'planned', amountPence: 90000 }),
      entry({ postedOn: '2026-10-07', amountPence: 70000 }),
      entry({ kind: 'interest', amountPence: 20 }),
      entry({ kind: 'fee', amountPence: 30 }),
      entry({ kind: 'transfer_in', transferId: 'transfer', amountPence: 8000 }),
    ];
    const overview = data(
      { regularMonthlyPence: 10000, spendingLimitPence: 50000, installments: [plan] },
      entries,
    );
    const debt = creditBalance(overview.cards[0]!, entries, overview.statements, overview.asOf);
    expect(creditMonthlyPlanning(overview, '2026-10').rows[0]).toMatchObject({
      spendingPence: 59000,
      paymentsPence: 1000,
      pendingPence: 3000,
      targetPence: 30000,
      remainingPence: 29000,
      spendingRoomPence: -9000,
      interestPence: 20,
      feesPence: 30,
    });
    expect(creditMonthlyPlanning(overview, '2026-11').rows[0]).toMatchObject({
      spendingPence: 0,
      paymentsPence: 0,
      pendingPence: 0,
      targetPence: 30000,
    });
    expect(creditBalance(overview.cards[0]!, entries, overview.statements, overview.asOf)).toBe(
      debt,
    );
  });
  it('uses only an issuer minimum by default, never the entire promotional balance', () => {
    expect(creditMonthlyPlanning(data(), '2026-10').rows[0]).toMatchObject({
      targetPence: 2500,
      minimumRemainingPence: 2500,
    });
    expect(creditMonthlyPlanning(data(), '2026-11').rows[0]).toMatchObject({
      targetPence: null,
      unknownMinimum: true,
    });
    // Refunds may clear debt but do not automatically satisfy the issuer minimum.
    expect(
      creditMonthlyPlanning(data({}, [entry({ kind: 'refund', amountPence: -100000 })]), '2026-10')
        .rows[0],
    ).toMatchObject({ targetPence: 2500, minimumRemainingPence: 2500 });
  });
  it('preserves the unpaid minimum when an actual repayment was before statement closing', () => {
    const overview = data(
      {},
      [entry({ kind: 'payment', amountPence: -1000, postedOn: '2026-10-01' })],
      [{ ...statement, statementOn: '2026-10-02' }],
    );
    expect(creditMonthlyPlanning(overview, '2026-10').rows[0]).toMatchObject({
      paymentsPence: 1000,
      targetPence: 3500,
      remainingPence: 2500,
      minimumGapPence: 0,
    });
    overview.cards[0]!.repaymentPlanning = creditRepaymentPlanningSchema.parse({
      regularMonthlyPence: 2500,
    });
    expect(creditMonthlyPlanning(overview, '2026-10').rows[0]).toMatchObject({
      remainingPence: 1500,
      minimumGapPence: 1000,
    });
  });
  it('supports a fixed later payoff without posting debt or erasing earlier minimums', () => {
    const overview = data({
      regularMonthlyPence: 0,
      payoffOn: '2027-12-31',
      payoffAmountPence: 85000,
    });
    expect(creditMonthlyPlanning(overview, '2026-10').rows[0]).toMatchObject({
      targetPence: 0,
      minimumRemainingPence: 2500,
      minimumGapPence: 2500,
    });
    expect(creditMonthlyPlanning(overview, '2027-12').rows[0]).toMatchObject({
      targetPence: 85000,
      remainingPence: 85000,
    });
    expect(creditMonthlyPlanning(overview, '2028-01').rows[0]).toMatchObject({ targetPence: 0 });
    expect(creditBalance(overview.cards[0]!, [], overview.statements, overview.asOf)).toBe(100000);
  });
  it('replaces the whole monthly target with overrides or the final payment', () => {
    const overview = data(
      {
        regularMonthlyPence: 10000,
        installments: [plan],
        payoffOn: '2026-11-30',
        payoffAmountPence: 40000,
        months: [{ month: '2026-10', targetPence: 15000 }],
      },
      [entry({ kind: 'payment', amountPence: -5000 })],
    );
    expect(creditMonthlyPlanning(overview, '2026-10').rows[0]).toMatchObject({
      targetPence: 15000,
      remainingPence: 10000,
      installmentPence: 20000,
      installmentGapPence: 5000,
    });
    expect(creditMonthlyPlanning(overview, '2026-11').rows[0]?.targetPence).toBe(40000);
    // Installments after the final date remain visible for correction, regular payments stop.
    expect(creditMonthlyPlanning(overview, '2026-12').rows[0]?.targetPence).toBe(20000);
  });
  it('preserves unknown debt and reports issuer-held credit separately', () => {
    const unknown = data({}, [], []);
    unknown.cards[0]!.openingRecordedOn = '2026-11-01';
    expect(creditMonthlyPlanning(unknown, '2026-10').unknownTargets).toBe(1);
    unknown.cards[0]!.openingBalancePence = -100;
    unknown.cards[0]!.openingRecordedOn = '2026-01-01';
    expect(creditMonthlyPlanning(unknown, '2026-10').rows[0]?.targetPence).toBe(0);
  });
  it('validates dates, unique plans/months and paired final-payment fields', () => {
    for (const input of [
      { payoffOn: '2028-01-01' },
      { payoffAmountPence: 1 },
      { months: [{ month: '2026-13', targetPence: 1 }] },
      { installments: [plan, plan] },
      {
        months: [
          { month: '2026-10', targetPence: 1 },
          { month: '2026-10', targetPence: 2 },
        ],
      },
      { regularMonthlyPence: -1 },
    ])
      expect(creditRepaymentPlanningSchema.safeParse(input).success).toBe(false);
    expect(creditRepaymentPlanningSchema.parse({})).toMatchObject({
      installments: [],
      months: [],
      regularMonthlyPence: null,
    });
  });
});
