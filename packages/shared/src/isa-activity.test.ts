import { describe, expect, it } from 'vitest';
import {
  activityEntrySchema,
  activityIsaSubscriptions,
  activityWarnings,
  contributionForTransfer,
  isaTransferWarnings,
  transferSchema,
} from './activity';
import { limitsForTaxYear, summariseIsaAllowance } from './isa-allowance';
import {
  accountCreateSchema,
  accountSchema,
  contributionSchema,
} from './savings';

const cash = accountSchema.parse({
  ...accountCreateSchema.parse({
    providerId: 'bank',
    name: 'Cash ISA',
    type: 'cash_isa',
    isIsa: true,
    isaType: 'cash',
    isFlexibleIsa: true,
    openedOn: '2022-03-08',
  }),
  id: 'cash',
  userId: 'owner',
  createdAt: '2022-03-08T00:00:00Z',
});
const stocks = { ...cash, id: 'stocks', isaType: 'stocks_shares' as const };
const lisa = {
  ...cash,
  id: 'lisa',
  isaType: 'lifetime' as const,
  isFlexibleIsa: false,
};
function entry(patch: Record<string, unknown> = {}) {
  return contributionSchema.parse({
    id: 'original',
    userId: 'owner',
    accountId: cash.id,
    amountPence: 1_150_000,
    kind: 'deposit',
    contributedOn: '2027-04-06',
    taxYear: '2027/28',
    isIsaSubscription: true,
    isaTreatment: 'subscription',
    affectsBalance: true,
    note: null,
    ...patch,
  });
}
const candidate = activityEntrySchema.parse(
  entry({ id: 'candidate', contributedOn: '2027-05-01', amountPence: 100_000 })
);
const context = {
  accounts: [cash, stocks, lisa],
  entries: [entry()],
  dateOfBirth: null,
};

describe('ISA allowance activity warnings', () => {
  it('warns about cash usage across accounts, including a planned candidate, without changing structural validation', () => {
    expect(activityWarnings(cash, candidate, '2027-05-01', context)).toEqual([
      'This payment would exceed the cash ISA allowance for 2027/28.',
    ]);
    expect(
      activityWarnings(
        cash,
        { ...candidate, isPlanned: true },
        '2027-05-01',
        context
      )
    ).toHaveLength(1);
    expect(activityWarnings(cash, candidate, '2027-05-01')).toEqual([]);
    expect(
      activityWarnings(cash, candidate, '2027-05-01', {
        ...context,
        dateOfBirth: '1961-01-01',
      })
    ).toEqual([]);
  });
  it('warns on the overall allowance when a LISA payment pushes total subscriptions over £20,000', () => {
    const input = { ...candidate, accountId: 'lisa', amountPence: 200_000 };
    expect(
      activityWarnings(lisa, input, '2027-05-01', {
        ...context,
        entries: [entry({ accountId: 'stocks', amountPence: 1_900_000 })],
      })
    ).toEqual([
      'This payment would exceed the overall ISA allowance for 2027/28.',
    ]);
  });
  it('excludes the original payment during editing and ignores other planned deposits', () => {
    const edited = activityEntrySchema.parse(entry({ amountPence: 1_200_000 }));
    expect(
      activityWarnings(cash, edited, '2027-05-01', {
        ...context,
        excludeId: 'original',
      })
    ).toEqual([]);
    expect(
      activityWarnings(cash, candidate, '2027-05-01', {
        ...context,
        entries: [entry({ isPlanned: true })],
      })
    ).toEqual([]);
  });
  it('preserves flexible withdrawals and previous-year replacement treatment in both buckets', () => {
    const entries = [
      entry(),
      entry({
        id: 'withdrawal',
        kind: 'withdrawal',
        amountPence: -1_250_000,
        contributedOn: '2027-04-10',
        isaTreatment: 'flexible_withdrawal',
        isIsaSubscription: false,
      }),
      entry({
        id: 'replacement',
        amountPence: 100_000,
        contributedOn: '2027-04-11',
        isaTreatment: 'flexible_replacement',
        isIsaSubscription: false,
      }),
    ];
    const summary = summariseIsaAllowance(
      activityIsaSubscriptions([cash], entries, '2027/28', '2027-05-01'),
      limitsForTaxYear('2027/28')
    );
    expect(summary.cash?.usedPence).toBe(0);
    expect(summary.overall.usedPence).toBe(0);
    expect(
      activityWarnings(cash, candidate, '2027-05-01', { ...context, entries })
    ).toEqual([]);
  });
  it('restricts formal non-cash → cash transfers from 2027 and honours the end-of-year age exemption', () => {
    const input = transferSchema.parse({
      id: crypto.randomUUID(),
      fromAccountId: 'stocks',
      toAccountId: 'cash',
      amountPence: 10000,
      sentOn: '2027-04-06',
      receivedOn: '2027-04-06',
      isIsaTransfer: true,
    });
    expect(isaTransferWarnings(input, [cash, stocks])).toHaveLength(1);
    expect(isaTransferWarnings(input, [cash, stocks], '1963-04-05')).toEqual(
      []
    );
    expect(
      isaTransferWarnings({ ...input, sentOn: '2027-04-05' }, [cash, stocks])
    ).toEqual([]);
    expect(
      isaTransferWarnings(
        { ...input, fromAccountId: 'cash', toAccountId: 'stocks' },
        [cash, stocks]
      )
    ).toEqual([]);
    expect(
      isaTransferWarnings({ ...input, isIsaTransfer: false }, [cash, stocks])
    ).toEqual([]);
    const withdrawal = contributionForTransfer(
      { ...input, fromAccountId: 'cash', isIsaTransfer: false },
      'cash',
      false,
      false,
      cash
    );
    expect(withdrawal).toMatchObject({
      kind: 'withdrawal',
      isaTreatment: 'flexible_withdrawal',
    });
    expect(
      contributionForTransfer(
        { ...input, fromAccountId: 'cash' },
        'cash',
        false,
        false,
        cash
      )
    ).toMatchObject({ kind: 'transfer_out', isaTreatment: 'none' });
  });
});
