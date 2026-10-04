import { describe, expect, it } from 'vitest';
import {
  activityBalances,
  activityEntrySchema,
  activityIsaSubscriptions,
  activityTotals,
  contributionForTransfer,
  groupActivityEntries,
  paydayDefaults,
  reconcileStatements,
} from './activity';
import { contributionSchema } from './savings';
function entry(patch: Record<string, unknown> = {}) {
  return contributionSchema.parse({
    id: 'entry',
    userId: 'owner',
    accountId: 'account',
    amountPence: 25000,
    contributedOn: '2026-10-05',
    taxYear: '2026/27',
    isIsaSubscription: false,
    affectsBalance: true,
    note: null,
    ...patch,
  });
}
const account = { id: 'account', isIsa: true, isaType: 'cash' as const, isFlexibleIsa: true };
describe('dated financial activity', () => {
  it('groups transfers once by matching date, keeps both accounts under a partial filter and sorts dates newest first', () => {
    const sent = entry({
      id: 'sent',
      accountId: 'from',
      transferId: 'pair',
      kind: 'transfer_out',
      amountPence: -10000,
      contributedOn: '2026-10-02',
    });
    const received = entry({
      id: 'received',
      accountId: 'to',
      transferId: 'pair',
      kind: 'transfer_in',
      amountPence: 10000,
      contributedOn: '2026-10-04',
    });
    const deposit = entry({ id: 'deposit' });
    const grouped = groupActivityEntries([sent, received, deposit]);
    expect(grouped.map((group) => group.date)).toEqual(['2026-10-05', '2026-10-04']);
    expect(grouped[1]?.rows).toHaveLength(1);
    expect(grouped[1]?.rows[0]).toMatchObject({ id: 'transfer:pair', sent, received });
    expect(groupActivityEntries([sent], [sent, received])[0]).toMatchObject({
      date: '2026-10-02',
      rows: [{ sent, received }],
    });
    expect(groupActivityEntries([received], [sent, received])[0]?.rows).toHaveLength(1);
    expect(sent.contributedOn).toBe('2026-10-02');
  });
  it('keeps separate transfers on the same day distinct and represents incomplete pairs without losing entries', () => {
    const first = entry({
      id: 'first',
      transferId: 'one',
      kind: 'transfer_out',
      amountPence: -100,
    });
    const second = entry({
      id: 'second',
      transferId: 'two',
      kind: 'transfer_out',
      amountPence: -100,
    });
    const rows = groupActivityEntries([first, second])[0]!.rows;
    expect(rows).toHaveLength(2);
    expect(rows[0]?.received).toBeNull();
    expect(groupActivityEntries([])).toEqual([]);
  });
  it('prefills payday dates and integer amounts, clamps month ends and plans future deposit days', () => {
    expect(
      paydayDefaults(
        { monthlyLimitPence: 25000, depositDay: 31, openedOn: '2026-01-01' },
        '2026-02-10'
      )
    ).toEqual({ amountPence: 25000, contributedOn: '2026-02-28', isPlanned: true });
    expect(
      paydayDefaults(
        { monthlyLimitPence: null, depositDay: null, openedOn: '2026-01-01' },
        '2026-10-01'
      )
    ).toEqual({ amountPence: null, contributedOn: '2026-10-01', isPlanned: false });
    expect(
      paydayDefaults(
        { monthlyLimitPence: 10001, depositDay: 1, openedOn: '2026-10-05' },
        '2026-10-10'
      )
    ).toEqual({ amountPence: 10001, contributedOn: '2026-10-05', isPlanned: false });
  });
  it('applies posted movements between closing checkpoints without double counting same-day deposits', () => {
    const snapshots = [
      { accountId: 'account', recordedOn: '2026-10-01', balancePence: 100000 },
      { accountId: 'account', recordedOn: '2026-10-10', balancePence: 150000 },
    ];
    const entries = [
      entry(),
      entry({ id: 'same-day', contributedOn: '2026-10-10', amountPence: 25000 }),
      entry({ id: 'later', contributedOn: '2026-10-12', amountPence: -10000, kind: 'withdrawal' }),
    ];
    const result = activityBalances({
      from: '2026-10-04',
      to: '2026-10-12',
      snapshots,
      entries,
      accountIds: ['account'],
    });
    expect(result.total[0]?.balancePence).toBe(100000);
    expect(result.total[1]?.balancePence).toBe(125000);
    expect(result.total[6]?.balancePence).toBe(150000);
    expect(result.total.at(-1)?.balancePence).toBe(140000);
  });
  it('keeps unknown opening balances unknown and excludes plans and history-only entries', () => {
    const result = activityBalances({
      from: '2026-10-01',
      to: '2026-10-06',
      accountIds: ['account', 'unknown'],
      snapshots: [{ accountId: 'account', recordedOn: '2026-10-01', balancePence: 0 }],
      entries: [
        entry({ isPlanned: true }),
        entry({ affectsBalance: false }),
        entry({ accountId: 'unknown' }),
      ],
    });
    expect(result.total.at(-1)?.balancePence).toBe(0);
    expect(result.byAccount.unknown?.at(-1)?.balancePence).toBeNull();
  });
  it('recomputes dates and totals after a payment is corrected or removed', () => {
    const input = {
      from: '2026-10-01',
      to: '2026-10-06',
      accountIds: ['account'],
      snapshots: [{ accountId: 'account', recordedOn: '2026-10-01', balancePence: 10000 }],
    };
    expect(
      activityBalances({
        ...input,
        entries: [entry({ contributedOn: '2026-10-02', amountPence: 100 })],
      }).total[1]?.balancePence
    ).toBe(10100);
    expect(
      activityBalances({
        ...input,
        entries: [entry({ contributedOn: '2026-10-03', amountPence: 100 })],
      }).total[1]?.balancePence
    ).toBe(10000);
    expect(activityBalances({ ...input, entries: [] }).total.at(-1)?.balancePence).toBe(10000);
  });
  it('separates new funding, interest, fees, linked transfers and plans', () => {
    const entries = [
      entry(),
      entry({ kind: 'interest', amountPence: 51 }),
      entry({ kind: 'fee', amountPence: -5 }),
      entry({ kind: 'withdrawal', amountPence: -100 }),
      entry({ transferId: 'transfer', kind: 'deposit', amountPence: 500 }),
      entry({ transferId: 'transfer', kind: 'transfer_out', amountPence: -500 }),
      entry({ isPlanned: true, amountPence: 100000 }),
    ];
    expect(activityTotals(entries, '2026-10-01', '2026-10-31')).toMatchObject({
      depositsPence: 25000,
      withdrawalsPence: 100,
      interestPence: 51,
      feesPence: 5,
      netFundingPence: 24900,
      transfersPence: 0,
      count: 6,
    });
  });
  it('tracks flexible withdrawals and previous-year replacements in the same account and tax year', () => {
    const entries = [
      entry({
        id: '1',
        contributedOn: '2026-04-06',
        amountPence: 100000,
        isaTreatment: 'subscription',
      }),
      entry({
        id: '2',
        contributedOn: '2026-04-07',
        amountPence: -150000,
        kind: 'withdrawal',
        isaTreatment: 'flexible_withdrawal',
      }),
      entry({
        id: '3',
        contributedOn: '2026-04-08',
        amountPence: 30000,
        isaTreatment: 'flexible_replacement',
      }),
    ];
    expect(activityIsaSubscriptions([account], entries, '2026/27', '2026-10-01')[0]).toMatchObject({
      amountPence: 0,
      replacementRoomPence: 120000,
    });
    expect(
      activityIsaSubscriptions(
        [account],
        [
          ...entries,
          entry({
            id: '4',
            contributedOn: '2026-04-09',
            amountPence: 120000,
            isaTreatment: 'flexible_replacement',
          }),
        ],
        '2026/27',
        '2026-10-01'
      )[0]
    ).toMatchObject({ amountPence: 100000, replacementRoomPence: 0 });
    expect(
      activityIsaSubscriptions([account], entries, '2027/28', '2027-04-06')[0]?.amountPence
    ).toBe(0);
    expect(
      activityIsaSubscriptions([{ ...account, id: 'other' }], entries, '2026/27', '2026-10-01')[0]
        ?.amountPence
    ).toBe(0);
  });
  it('does not release a non-flexible ISA or Lifetime ISA allowance on withdrawal, and excludes plans', () => {
    const entries = [
      entry({ isaTreatment: 'subscription' }),
      entry({ kind: 'withdrawal', amountPence: -20000, isaTreatment: 'flexible_withdrawal' }),
      entry({ isaTreatment: 'subscription', isPlanned: true, amountPence: 100000 }),
    ];
    expect(
      activityIsaSubscriptions(
        [{ ...account, isFlexibleIsa: false }],
        entries,
        '2026/27',
        '2026-10-31'
      )[0]?.amountPence
    ).toBe(25000);
    expect(
      activityIsaSubscriptions(
        [{ ...account, isaType: 'lifetime' }],
        entries,
        '2026/27',
        '2026-10-31'
      )[0]?.amountPence
    ).toBe(25000);
    expect(
      activityIsaSubscriptions([account], entries, '2026/27', '2026-10-01')[0]?.amountPence
    ).toBe(0);
  });
  it('preserves old backups as history-only contributions with inferred treatment', () => {
    const legacy = entry({
      kind: undefined,
      isaTreatment: undefined,
      affectsBalance: undefined,
      amountPence: -100,
      isIsaSubscription: true,
    });
    expect(legacy).toMatchObject({
      kind: 'withdrawal',
      isaTreatment: 'flexible_withdrawal',
      affectsBalance: false,
      isPlanned: false,
      transferId: null,
    });
  });
  it('rejects mismatched amounts, zero, invalid dates, and interest tagged as an ISA subscription', () => {
    for (const patch of [
      { amountPence: 0 },
      { kind: 'withdrawal', amountPence: 100 },
      { kind: 'deposit', amountPence: -100 },
      { amountPence: 2_147_483_648 },
      { contributedOn: '2026-02-30' },
      { kind: 'interest', isaTreatment: 'subscription' },
    ])
      expect(activityEntrySchema.safeParse({ ...entry(), ...patch }).success).toBe(false);
  });
  it('links send and receipt dates and treats ordinary funding of an ISA as a new subscription', () => {
    const transfer = {
      id: 'transfer',
      fromAccountId: 'from',
      toAccountId: 'to',
      amountPence: 10000,
      sentOn: '2026-04-05',
      receivedOn: '2026-04-06',
      isPlanned: false,
      isIsaTransfer: false,
      note: null,
    };
    expect(contributionForTransfer(transfer, 'to', true, true)).toMatchObject({
      kind: 'deposit',
      taxYear: '2026/27',
      isaTreatment: 'subscription',
      transferId: 'transfer',
    });
    expect(contributionForTransfer(transfer, 'from', false, false)).toMatchObject({
      amountPence: -10000,
      contributedOn: '2026-04-05',
      taxYear: '2025/26',
    });
  });
  it('explains checkpoint differences without inventing interest', () => {
    const snapshots = [
      { id: 'first', accountId: 'account', recordedOn: '2026-10-01', balancePence: 100000 },
      { id: 'last', accountId: 'account', recordedOn: '2026-10-10', balancePence: 126000 },
    ];
    expect(reconcileStatements(snapshots, [entry()])).toEqual({
      first: null,
      last: { expectedPence: 125000, differencePence: 1000 },
    });
  });
});
