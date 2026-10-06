import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  budgetProgress,
  cardSpendingEvidence,
  categoriseByRules,
  categoryRuleInputSchema,
  checkDuplicates,
  detectSource,
  guessMapping,
  mapRows,
  parseCsv,
  parseExportDate,
  parseMoneyText,
  summariseMonth,
} from './spending';
import { creditEntrySchema } from './credit';

it('counts posted card purchases and refunds once and excludes repayment, transfer and pending entries', () => {
  const entries = [
    ['purchase', 'posted', 1200], ['refund', 'posted', -200], ['payment', 'posted', -1200], ['purchase', 'pending', 800], ['purchase', 'planned', 500], ['transfer_in', 'posted', 500],
  ].map(([kind, status, amountPence], i) => creditEntrySchema.parse({ id: `entry-${i}`, userId: 'u', cardId: 'c', kind, status, amountPence, postedOn: '2026-10-04', merchant: 'Service', createdAt: '2026-10-04T00:00:00.000Z' }));
  expect(cardSpendingEvidence(entries, [], '2026-10-04').map((e) => e.amountPence)).toEqual([-1200, 200]);
});

const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8');

describe('Monzo export', () => {
  const table = parseCsv(fixture('monzo-sample.csv'));
  const headers = table[0]!;

  it('is detected and mapped, with Name as merchant', () => {
    expect(detectSource(headers)).toBe('monzo_csv');
    expect(guessMapping(headers, 'monzo_csv')).toEqual({
      date: 'Date',
      amount: 'Amount',
      moneyIn: null,
      moneyOut: null,
      description: 'Description',
      merchant: 'Name',
      category: 'Category',
      reference: 'Transaction ID',
      currency: 'Currency',
      counterparty: null,
      details: null,
      account: null,
      bank: null,
    });
  });

  it('maps rows to pence and London dates, rejecting non-GBP rows', () => {
    const { rows, errors } = mapRows(table, guessMapping(headers, 'monzo_csv'));
    expect(rows).toHaveLength(5);
    expect(rows[0]).toEqual({
      line: 2,
      postedOn: '2026-09-01',
      amountPence: -425,
      description: 'PRET A MANGER LONDON',
      merchant: 'Pret A Manger',
      sourceCategory: 'Eating out',
      externalRef: 'tx_0001',
    });
    expect(rows[1]!.amountPence).toBe(250_000);
    expect(errors).toEqual([{ line: 6, message: 'This row is in USD. Only GBP rows can be imported.' }]);
  });
});

describe('Emma export', () => {
  const table = parseCsv(fixture('emma-sample.csv'));

  it('is detected and mapped without a reference column', () => {
    const mapping = guessMapping(table[0]!, detectSource(table[0]!));
    expect(detectSource(table[0]!)).toBe('emma_csv');
    expect(mapping).toMatchObject({ date: 'Date', amount: 'Amount', merchant: 'Merchant', description: 'Description', reference: null });
    const { rows } = mapRows(table, mapping);
    expect(rows.map((row) => row.amountPence)).toEqual([-425, 250_000, -5_610, -5_610]);
  });

  it('flags the repeated row as a possible duplicate', () => {
    const { rows } = mapRows(table, guessMapping(table[0]!, 'emma_csv'));
    expect(checkDuplicates(rows, [], 'monzo-account', 'emma_csv')).toEqual(['new', 'new', 'new', 'possible_duplicate']);
  });
});

describe('money and dates', () => {
  it('parses decimal strings to pence without floats', () => {
    expect(parseMoneyText('£1,234.56')).toBe(123_456);
    expect(parseMoneyText('-12.5')).toBe(-1_250);
    expect(parseMoneyText('(12.50)')).toBe(-1_250);
    expect(parseMoneyText('−3.00')).toBe(-300);
    expect(parseMoneyText('0.1')).toBe(10);
    expect(parseMoneyText('19.999')).toBeNull();
    expect(parseMoneyText('abc')).toBeNull();
    expect(parseMoneyText('')).toBeNull();
  });

  it('parses UK and ISO dates to calendar dates in London', () => {
    expect(parseExportDate('06/02/2026')).toBe('2026-02-06');
    expect(parseExportDate('06/02/26 14:00')).toBe('2026-02-06');
    expect(parseExportDate('2026-02-06')).toBe('2026-02-06');
    expect(parseExportDate('6 Feb 2026')).toBe('2026-02-06');
    // 23:30 UTC on 30 June is 00:30 on 1 July in London (BST).
    expect(parseExportDate('2026-06-30T23:30:00Z')).toBe('2026-07-01');
    expect(parseExportDate('31/02/2026')).toBeNull();
  });

  it('combines money-in and money-out columns', () => {
    const table = [
      ['Date', 'Details', 'Paid in', 'Paid out'],
      ['01/09/2026', 'Salary', '100.00', ''],
      ['02/09/2026', 'Shop', '', '20.00'],
    ];
    const mapping = guessMapping(table[0]!, null);
    expect(mapping).toMatchObject({ moneyIn: 'Paid in', moneyOut: 'Paid out', amount: null });
    expect(mapRows(table, mapping).rows.map((row) => row.amountPence)).toEqual([10_000, -2_000]);
  });
});

describe('rules', () => {
  const rules = [
    { id: 'b', match: 'contains' as const, pattern: 'tesco', field: 'description' as const, categoryId: 'groceries', priority: 100 },
    { id: 'a', match: 'equals' as const, pattern: 'Tesco', field: 'merchant' as const, categoryId: 'fuel', priority: 10 },
    { id: 'c', match: 'regex' as const, pattern: '^uber', field: 'merchant' as const, categoryId: 'transport', priority: 50 },
  ];

  it('applies the lowest priority number first', () => {
    expect(categoriseByRules({ description: 'TESCO STORES', merchant: 'Tesco' }, rules)).toBe('fuel');
    expect(categoriseByRules({ description: 'TESCO EXPRESS', merchant: 'Tesco Express' }, rules)).toBe('groceries');
    expect(categoriseByRules({ description: 'trip', merchant: 'Uber Eats' }, rules)).toBe('transport');
    expect(categoriseByRules({ description: 'Coffee', merchant: null }, rules)).toBeNull();
  });

  it('rejects an invalid regular expression', () => {
    expect(categoryRuleInputSchema.safeParse({ match: 'regex', pattern: '(', field: 'merchant', categoryId: 'x' }).success).toBe(false);
  });
});

describe('re-imports', () => {
  it('treats a known reference as the same row', () => {
    expect(
      checkDuplicates(
        [{ postedOn: '2026-09-01', amountPence: -425, description: 'Pret', externalRef: 'tx_0001' }],
        [{ accountId: 'monzo', postedOn: '2026-09-01', amountPence: -425, description: 'Pret', externalRef: 'tx_0001', source: 'monzo_csv' }],
        'monzo',
        'monzo_csv',
      ),
    ).toEqual(['same_reference']);
  });
});

describe('summariseMonth', () => {
  const categories = [
    { id: 'groceries', name: 'Groceries', colour: '#0f0', kind: 'spending' as const },
    { id: 'income', name: 'Income', colour: '#0a0', kind: 'income' as const },
    { id: 'savings', name: 'Savings transfers', colour: '#060', kind: 'transfer' as const },
  ];
  const tx = (postedOn: string, amountPence: number, categoryId: string | null, merchant: string | null = null) => ({
    postedOn,
    amountPence,
    categoryId,
    merchant,
    description: merchant ?? 'Payment',
  });

  it('excludes transfers from spending and works out the savings rate', () => {
    const summary = summariseMonth(
      [
        tx('2026-09-01', 250_000, 'income'),
        tx('2026-09-02', -5_610, 'groceries', 'Tesco'),
        tx('2026-09-05', -2_340, 'groceries', 'Tesco'),
        tx('2026-09-06', 1_000, 'groceries', 'Tesco'),
        tx('2026-09-03', -50_000, 'savings'),
        tx('2026-09-04', -425, null, 'Pret'),
        tx('2026-08-10', -4_000, 'groceries', 'Tesco'),
      ],
      categories,
      '2026-09',
    );
    expect(summary).toMatchObject({ spendingPence: 7_375, incomePence: 250_000, savedPence: 50_000, savingsRateBps: 2_000, previousSpendingPence: 4_000 });
    expect(summary.byCategory[0]).toMatchObject({ categoryId: 'groceries', spendingPence: 6_950, previousPence: 4_000 });
    expect(summary.byCategory[1]).toMatchObject({ categoryId: null, name: 'Uncategorised', spendingPence: 425 });
    expect(summary.topMerchants[0]).toEqual({ merchant: 'Tesco', spendingPence: 7_950, count: 2 });
    expect(budgetProgress([{ categoryId: 'groceries', month: '2026-09', amountPence: 6_000 }], summary)).toEqual([
      { categoryId: 'groceries', budgetPence: 6_000, spentPence: 6_950, remainingPence: -950, overBudget: true },
    ]);
  });
});
