import { describe, expect, it } from 'vitest';
import { billConfigSchema } from './bills';
import { accountSchema, type Contribution } from './savings';
import { creditCardSchema, creditEntrySchema, creditStatementSchema } from './credit';
import { buildUpcomingCashflow, type UpcomingCashflowInput } from './upcoming-cashflow';

function baseInput(): UpcomingCashflowInput {
  const monzo = accountSchema.parse({
    id: 'acc-monzo',
    userId: 'u1',
    providerId: 'p1',
    name: 'Monzo Current',
    type: 'current_account',
    isaType: null,
    isIsa: false,
    openedOn: '2025-01-01',
    maturesOn: null,
    endsOn: null,
    monthlyLimitPence: null,
    monthlyPaymentPence: null,
    depositDay: null,
    status: 'active',
    source: 'manual',
    sortOrder: 0,
    archivedAt: null,
    isFlexibleIsa: false,
    noticeDays: null,
    externalId: null,
    notes: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    pennyChallenge: {
      enabled: true,
      startOn: '2026-12-25',
      lengthDays: 365,
      incrementPence: 100,
      openingBalancePence: 0,
      processedThrough: null,
    },
  });
  const saver = accountSchema.parse({
    id: 'acc-saver',
    userId: 'u1',
    providerId: 'p1',
    name: 'Regular Saver',
    type: 'regular_saver',
    isaType: null,
    isIsa: false,
    openedOn: '2026-01-01',
    maturesOn: null,
    endsOn: null,
    monthlyLimitPence: 25000,
    monthlyPaymentPence: null,
    depositDay: 31,
    status: 'active',
    source: 'manual',
    sortOrder: 1,
    archivedAt: null,
    isFlexibleIsa: false,
    noticeDays: null,
    externalId: null,
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    pennyChallenge: null,
  });
  const card = creditCardSchema.parse({
    id: 'card-halifax',
    userId: 'u1',
    name: 'Halifax Card',
    issuer: 'Halifax',
    lastFour: '1234',
    creditLimitPence: 500000,
    statementDay: 5,
    paymentDueDays: 25,
    directDebit: 'full',
    directDebitAmountPence: null,
    status: 'active',
    openedOn: '2024-01-01',
    openingBalancePence: 0,
    openingRecordedOn: '2024-01-01',
    archivedAt: null,
    createdAt: '2024-01-01T00:00:00.000Z',
  });
  const stmt = creditStatementSchema.parse({
    id: 'stmt-1',
    userId: 'u1',
    cardId: 'card-halifax',
    statementOn: '2026-12-05',
    dueOn: '2026-12-30',
    balancePence: 59748,
    minimumPence: 2500,
    createdAt: '2026-12-05T00:00:00.000Z',
  });
  const lastPay = creditEntrySchema.parse({
    id: 'ce-1',
    userId: 'u1',
    cardId: 'card-halifax',
    kind: 'payment',
    status: 'posted',
    postedOn: '2026-11-30',
    debitedOn: '2026-11-30',
    amountPence: -10000,
    fundingAccountId: 'acc-monzo',
    statementId: null,
    merchant: 'Direct Debit',
    createdAt: '2026-11-30T00:00:00.000Z',
  });
  const contrib: Contribution[] = [];
  return {
    bills: {
      bills: [{ id: 'b1', userId: 'u1', name: 'Google AI Pro', type: 'subscription', version: 1, archivedAt: null }],
      revisions: [
        {
          id: 'r1',
          userId: 'u1',
          billId: 'b1',
          effectiveFrom: '2026-12-01',
          config: billConfigSchema.parse({
            anchorOn: '2026-12-27',
            amountPence: 949,
            method: 'card',
            source: { kind: 'card', id: 'card-halifax' },
          }),
        },
      ],
      overrides: [],
      allocations: [],
      attention: [],
    },
    accounts: [
      { account: monzo, balancePence: 15978, balanceRecordedOn: '2026-12-25', balanceStale: false },
      { account: saver, balancePence: 100000, balanceRecordedOn: '2026-12-25', balanceStale: false },
    ],
    contributions: contrib,
    cards: [card],
    cardEntries: [lastPay],
    cardStatements: [stmt],
    cardSnapshots: [],
  };
}

describe('upcoming-cashflow', () => {
  it('groups bills, inferred card repayments, penny challenge, and saver deposits with shortfalls', () => {
    const res = buildUpcomingCashflow(
      baseInput(),
      { from: '2026-12-26', to: '2026-12-31', asOf: '2026-12-25' },
      '2026-12-25',
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.groupBy).toBe('source');
    const monzo = res.data.groups?.find((g) => g.source?.id === 'acc-monzo');
    expect(monzo).toBeDefined();
    expect(monzo!.items.some((i) => i.id === 'card:stmt-1' && i.sourceInferred)).toBe(true);
    expect(monzo!.pennyChallengePence).toBe(200 + 300 + 400 + 500 + 600 + 700);
    expect(monzo!.shortfallPence).toBeGreaterThan(0);

    const halifax = res.data.groups?.find((g) => g.source?.id === 'card-halifax');
    expect(halifax?.items.map((i) => i.name)).toEqual(['Google AI Pro']);

    const unassigned = res.data.groups?.find((g) => g.source === null);
    expect(unassigned?.optionalPence).toBe(25000);
  });

  it('supports groupBy=date, cardAmount=minimum, and rejects invalid ranges', () => {
    const res = buildUpcomingCashflow(
      baseInput(),
      { from: '2026-12-26', to: '2026-12-31', asOf: '2026-12-25', groupBy: 'date', cardAmount: 'minimum' },
      '2026-12-25',
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.groupBy).toBe('date');
    const dec30 = res.data.days?.find((d) => d.date === '2026-12-30');
    expect(dec30?.items.find((i) => i.id === 'card:stmt-1')?.remainingPence).toBe(2500);

    expect(buildUpcomingCashflow(baseInput(), { from: '2026-12-31', to: '2026-12-01' }).ok).toBe(false);
    expect(buildUpcomingCashflow(baseInput(), { from: '2025-01-01', to: '2026-12-31' }).ok).toBe(false);
    expect(buildUpcomingCashflow(baseInput(), { bogus: '1' }).ok).toBe(false);
  });
});
