import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  categoryFromSource, checkDuplicates, columnMappingSchema, detectSource, guessMapping,
  importAccountOptions, importRowSchema, mapRows, parseCsv, parseMoneyText, summariseMonth,
} from './spending';

// Synthetic records with the same 16 columns as Emma's Excel export; no personal data.
const csv = readFileSync(new URL('./__fixtures__/emma-full-export.csv', import.meta.url), 'utf8');
const table = parseCsv(csv);
const mapping = guessMapping(table[0]!, detectSource(table[0]!));
const options = importAccountOptions(table, mapping);
const everyday = options.find((item) => item.label === 'Example Bank · Everyday')!.key;

describe('current Emma export', () => {
  it('recognises the full export and uses ID rather than a linked transaction ID', () => {
    expect(detectSource(table[0]!)).toBe('emma_csv');
    expect(mapping).toMatchObject({ date: 'Date', amount: 'Amount', description: 'Custom Name',
      merchant: 'Merchant', reference: 'ID', currency: 'Currency', counterparty: 'Counterparty',
      details: 'Additional details', account: 'Account', bank: 'Bank' });
    expect(mapRows(table, mapping).rows[0]!.externalRef).toBe('emma-001');
  });

  it('retains cash inflows and outflows in exact pence, with per-row text fallbacks', () => {
    const result = mapRows(table, mapping, { sourceAccount: everyday, skipExcluded: true });
    expect(result.rows.map((row) => [row.externalRef, row.amountPence, row.description])).toEqual([
      ['emma-001', -425, 'Corner Cafe'],
      ['emma-002', 250_000, 'Example Employer'],
      ['emma-003', -1250, 'Example Broadband'],
      ['emma-005', -5000, 'Savings Pot'],
      ['emma-009', 10, 'Custom refund label'],
      ['emma-010', -375, 'Service "A", monthly'],
      ['emma-001', -425, 'Corner Cafe'],
    ]);
    expect(result.rows.find((row) => row.externalRef === 'emma-003')!.merchant).toBeNull();
    for (const row of result.rows) expect(importRowSchema.safeParse({ ...row, categoryId: null }).success).toBe(true);
    expect(result.errors).toEqual([{ line: 9, message: 'This row is in EUR. Only GBP rows can be imported.' }]);
    expect(result.skipped).toEqual({ accounts: 2, excluded: 1 });
  });

  it('distinguishes accounts with the same name at different banks', () => {
    expect(options.map((item) => item.label)).toEqual(['Example Bank · Everyday', 'Example Bank · Pay Later', 'Other Bank · Everyday']);
    const otherBank = options.find((item) => item.label === 'Other Bank · Everyday')!.key;
    expect(mapRows(table, mapping, { sourceAccount: otherBank }).rows.map((row) => row.externalRef)).toEqual(['emma-007']);
    const card = options.find((item) => item.label === 'Example Bank · Pay Later')!.key;
    expect(mapRows(table, mapping, { sourceAccount: card }).rows.map((row) => row.externalRef)).toEqual(['emma-006']);
  });

  it('does not offer any mixed-account rows while the source account is unselected', () => {
    const result = mapRows(table, mapping, { sourceAccount: '' });
    expect(result.rows).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.skipped.accounts).toBe(11);
  });

  it('lets the user explicitly include Emma Excluded rows', () => {
    const skipped = mapRows(table, mapping, { sourceAccount: everyday, skipExcluded: true });
    const included = mapRows(table, mapping, { sourceAccount: everyday, skipExcluded: false });
    expect(skipped.rows.some((row) => row.externalRef === 'emma-004')).toBe(false);
    expect(included.rows.find((row) => row.externalRef === 'emma-004')).toMatchObject({ sourceCategory: 'Excluded', amountPence: -3000 });
    expect(included.skipped.excluded).toBe(0);
  });

  it('preserves original record numbers after filtering and exact ID duplicate detection', () => {
    const rows = mapRows(table, mapping, { sourceAccount: everyday, skipExcluded: true }).rows;
    expect(rows.map((row) => row.line)).toEqual([2, 3, 4, 6, 10, 11, 12]);
    expect(checkDuplicates(rows, [], 'destination', 'emma_csv')).toEqual(['new', 'new', 'new', 'new', 'new', 'new', 'same_reference']);
    const existing = rows.slice(0, -1).map((row) => ({ ...row, accountId: 'destination', source: 'emma_csv' as const }));
    expect(checkDuplicates(rows, existing, 'destination', 'emma_csv')).toEqual(rows.map(() => 'same_reference'));
  });

  it('accepts a UTF-8 BOM, Windows newlines and quoted commas / quotes', () => {
    const windowsTable = parseCsv(`\uFEFF${csv.replace(/\r?\n/g, '\r\n')}`);
    expect(windowsTable).toEqual(table);
    expect(windowsTable[10]![13]).toBe('Service "A", monthly');
    expect(parseCsv('Date,Amount,Description\r\n2026-10-01,-1,"First line\r\nSecond line"')[1]![2]).toBe('First line\r\nSecond line');
  });

  it('rejects an unfinished quoted field instead of silently losing rows', () => {
    expect(() => parseCsv('Date,Amount,Description\n2026-10-01,-1,"Unfinished')).toThrow('unfinished quoted field');
  });

  it('does not import shifted fields from an incorrectly quoted CSV row', () => {
    const broken = parseCsv('Date,Amount,Description\n2026-10-01,-1,Coffee, pastry');
    const result = mapRows(broken, guessMapping(broken[0]!, null));
    expect(result.rows).toEqual([]);
    expect(result.errors).toEqual([{ line: 2, message: 'The row has a different number of columns from the header. Check CSV quoting.' }]);
  });

  it('preserves old saved mapping contracts and still supports older Emma exports', () => {
    const old = columnMappingSchema.parse({ date: 'Date', amount: 'Amount', moneyIn: null, moneyOut: null,
      description: 'Description', merchant: 'Merchant', category: 'Category', reference: null, currency: 'Currency' });
    expect(old).toMatchObject({ counterparty: null, details: null, account: null, bank: null });
    expect(mapRows([['Date', 'Amount', 'Description', 'Merchant', 'Category', 'Currency'],
      ['2026-10-01', '-0.01', 'Purchase', 'Shop', 'Shopping', 'GBP']], old).rows[0]!.amountPence).toBe(-1);
    expect(importAccountOptions(table, { ...mapping, account: null })).toEqual([]);
  });

  it('reports missing text and storage limits in the preview, leaving valid rows importable', () => {
    const minimal = [ ['ID', 'Date', 'Amount', 'Counterparty', 'Category'],
      ['ok', '2026-10-01', '-21474836.47', 'Valid', 'Bills'],
      ['too-large', '2026-10-01', '-21474836.48', 'Invalid', 'Bills'],
      ['no-text', '2026-10-01', '-1', '', 'Bills'],
      ['x'.repeat(201), '2026-10-01', '-1', 'Invalid ID', 'Bills'],
    ];
    const result = mapRows(minimal, guessMapping(minimal[0]!, 'emma_csv'));
    expect(result.rows.map((row) => row.amountPence)).toEqual([-2_147_483_647]);
    expect(result.errors).toEqual([
      { line: 3, message: 'The amount is too large to import.' },
      { line: 4, message: 'The description is empty.' },
      { line: 5, message: 'The reference / ID is over 200 characters.' },
    ]);
    expect(parseMoneyText('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseMoneyText('90071992547409.92')).toBeNull();
  });
});

describe('Emma category matching', () => {
  const categories = [
    { id: 'transfers', name: 'Transfers', colour: '#94a3b8', kind: 'transfer' as const },
    { id: 'eating', name: 'Eating out', colour: '#f97316', kind: 'spending' as const },
    { id: 'income', name: 'Income', colour: '#16a34a', kind: 'income' as const },
  ];

  it('maps Transfer and EatingOut to existing defaults, preserving unknown custom categories', () => {
    expect(categoryFromSource(' Transfer ', categories)).toBe('transfers');
    expect(categoryFromSource('EatingOut', categories)).toBe('eating');
    expect(categoryFromSource('Excluded', categories)).toBeNull();
    expect(categoryFromSource('My custom category', categories)).toBeNull();
    expect(categoryFromSource('Transfer', [{ ...categories[0]!, kind: 'spending' }])).toBeNull();
    expect(categoryFromSource('Transfer', [...categories, { ...categories[1]!, id: 'custom', name: 'Transfer' }])).toBe('custom');
  });

  it('keeps excluded rows and transfers out of spending totals by default', () => {
    const rows = mapRows(table, mapping, { sourceAccount: everyday, skipExcluded: true }).rows;
    const checks = checkDuplicates(rows, [], 'destination', 'emma_csv');
    const transactions = rows.filter((_, index) => checks[index] === 'new').map((row) => ({ ...row, categoryId: categoryFromSource(row.sourceCategory, categories) }));
    expect(summariseMonth(transactions, categories, '2026-10')).toMatchObject({ spendingPence: 2040, incomePence: 250_000, savedPence: 5000 });
  });
});
