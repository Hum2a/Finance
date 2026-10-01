import { describe, expect, it } from 'vitest';
import { carryForwardBalances } from './carry-forward';

describe('carryForwardBalances', () => {
  it('carries the last known balance across days with no snapshot', () => {
    const result = carryForwardBalances({
      from: '2026-04-01',
      to: '2026-04-04',
      totalAccountIds: ['a', 'b'],
      snapshots: [
        { accountId: 'a', recordedOn: '2026-04-01', balancePence: 100 },
        { accountId: 'a', recordedOn: '2026-04-03', balancePence: 300 },
        { accountId: 'b', recordedOn: '2026-04-01', balancePence: 40 },
      ],
    });

    expect(result.account).toBeNull();
    expect(result.total).toEqual([
      { date: '2026-04-01', balancePence: 140 },
      { date: '2026-04-02', balancePence: 140 },
      { date: '2026-04-03', balancePence: 340 },
      { date: '2026-04-04', balancePence: 340 },
    ]);
  });

  it('uses a snapshot from before the range as the opening balance', () => {
    const result = carryForwardBalances({
      from: '2026-04-05',
      to: '2026-04-06',
      totalAccountIds: ['a'],
      snapshots: [
        { accountId: 'a', recordedOn: '2026-04-01', balancePence: 80 },
        { accountId: 'a', recordedOn: '2026-04-07', balancePence: 999 },
      ],
    });

    expect(result.total).toEqual([
      { date: '2026-04-05', balancePence: 80 },
      { date: '2026-04-06', balancePence: 80 },
    ]);
  });

  it('leaves an account out of the total until it has a snapshot', () => {
    const result = carryForwardBalances({
      from: '2026-04-01',
      to: '2026-04-03',
      totalAccountIds: ['a', 'b'],
      snapshots: [
        { accountId: 'a', recordedOn: '2026-04-03', balancePence: 300 },
        { accountId: 'b', recordedOn: '2026-04-01', balancePence: 50 },
      ],
    });

    expect(result.total).toEqual([
      { date: '2026-04-01', balancePence: 50 },
      { date: '2026-04-02', balancePence: 50 },
      { date: '2026-04-03', balancePence: 350 },
    ]);
  });

  it('returns a null total when nobody has a balance yet', () => {
    const result = carryForwardBalances({
      from: '2026-04-01',
      to: '2026-04-01',
      totalAccountIds: ['a'],
      snapshots: [],
    });

    expect(result.total).toEqual([{ date: '2026-04-01', balancePence: null }]);
  });

  it('builds one account series without adding that account to the total', () => {
    const result = carryForwardBalances({
      from: '2026-04-01',
      to: '2026-04-02',
      accountId: 'archived',
      totalAccountIds: ['open'],
      snapshots: [
        { accountId: 'archived', recordedOn: '2026-04-01', balancePence: 10 },
        { accountId: 'open', recordedOn: '2026-04-01', balancePence: 70 },
      ],
    });

    expect(result.account).toEqual([
      { date: '2026-04-01', balancePence: 10 },
      { date: '2026-04-02', balancePence: 10 },
    ]);
    expect(result.total).toEqual([
      { date: '2026-04-01', balancePence: 70 },
      { date: '2026-04-02', balancePence: 70 },
    ]);
  });
});
