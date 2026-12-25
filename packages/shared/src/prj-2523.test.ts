import { describe, expect, it } from 'vitest';
import {
  accountBalanceSnapshotInputSchema,
  balanceBulkSchema,
  cardBalanceSnapshotInputSchema,
  creditBalanceSnapshotBulkSchema,
  transactionBulkRequestSchema,
  unwrapBulkBody,
} from './index';

describe('PRJ-2523 bulk body unwrapping and aliases', () => {
  it('unwraps raw arrays and envelope objects', () => {
    expect(unwrapBulkBody([1, 2])).toEqual([1, 2]);
    expect(unwrapBulkBody({ items: ['a'] })).toEqual(['a']);
    expect(unwrapBulkBody({ entries: ['b'] }, ['entries', 'items'])).toEqual(['b']);
    expect(unwrapBulkBody({ items: ['c'] }, ['entries', 'items'])).toEqual(['c']);
  });

  it('throws a descriptive error for invalid bulk bodies', () => {
    expect(() => unwrapBulkBody({ wrong: [1] }, ['items'])).toThrow(/JSON array.*items/);
    expect(() => unwrapBulkBody(null, ['entries', 'items'])).toThrow(/entries.*items/);
  });

  it('accepts camelCase and snake_case aliases for account balances bulk', () => {
    const parsed = balanceBulkSchema.parse([
      { account_id: 'acc-1', balance_pence: 12345, recorded_on: '2026-12-20' },
      { accountId: 'acc-2', balancePence: 67890, recordedOn: '2026-12-21', source: 'emma', note: 'sync' },
    ]);
    expect(parsed).toEqual([
      { account_id: 'acc-1', balance_pence: 12345, recorded_on: '2026-12-20' },
      { account_id: 'acc-2', balance_pence: 67890, recorded_on: '2026-12-21', source: 'emma', note: 'sync' },
    ]);
  });

  it('accepts camelCase and snake_case aliases for credit card balances bulk', () => {
    const parsed = creditBalanceSnapshotBulkSchema.parse([
      { card_id: 'card-1', balance_pence: 5000, recorded_on: '2026-12-20' },
      { cardId: 'card-2', balancePence: 9900, recordedOn: '2026-12-21', source: 'emma', note: 'check' },
    ]);
    expect(parsed).toEqual([
      { card_id: 'card-1', balance_pence: 5000, recorded_on: '2026-12-20' },
      { card_id: 'card-2', balance_pence: 9900, recorded_on: '2026-12-21', source: 'emma', note: 'check' },
    ]);
  });

  it('validates single balance snapshot inputs', () => {
    expect(
      accountBalanceSnapshotInputSchema.parse({
        recordedOn: '2026-12-24',
        balancePence: 123456,
        source: 'emma',
        note: 'Emma sync',
      })
    ).toEqual({
      recordedOn: '2026-12-24',
      balancePence: 123456,
      source: 'emma',
      note: 'Emma sync',
    });

    expect(
      cardBalanceSnapshotInputSchema.parse({
        recordedOn: '2026-12-24',
        balancePence: 54321,
      })
    ).toEqual({
      recordedOn: '2026-12-24',
      balancePence: 54321,
    });
  });

  it('validates JSON transaction bulk upsert items and requires exactly one target', () => {
    const valid = transactionBulkRequestSchema.parse({
      source: 'emma',
      dryRun: true,
      items: [
        {
          externalId: 'emma:tx_1',
          accountId: 'acc-1',
          postedOn: '2026-12-23',
          amountPence: -949,
          description: 'GOOGLE *AI PRO',
        },
        {
          externalId: 'emma:tx_2',
          creditCardId: 'card-1',
          postedOn: '2026-12-24',
          amountPence: 1299,
          description: 'HIGGSFIELD',
          pending: true,
        },
      ],
    });
    expect(valid.source).toBe('emma');
    expect(valid.dryRun).toBe(true);
    expect(valid.items[0]?.pending).toBe(false);
    expect(valid.items[1]?.pending).toBe(true);

    expect(() =>
      transactionBulkRequestSchema.parse({
        items: [
          {
            postedOn: '2026-12-24',
            amountPence: 100,
            description: 'Neither',
          },
        ],
      })
    ).toThrow(/exactly one/);

    expect(() =>
      transactionBulkRequestSchema.parse({
        items: [
          {
            accountId: 'acc-1',
            creditCardId: 'card-1',
            postedOn: '2026-12-24',
            amountPence: 100,
            description: 'Both',
          },
        ],
      })
    ).toThrow(/exactly one/);
  });
});
