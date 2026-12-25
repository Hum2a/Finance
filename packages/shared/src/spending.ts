import { z } from 'zod';
import { addCalendarMonths } from './calendar';
import { calendarDateSchema } from './savings';
import { londonDate } from './tax-year';
import type { CreditEntry } from './credit';

/**
 * Spending from imported current-account CSVs (Emma, Monzo). This is separate
 * from savings activity: an import never creates a contribution or an ISA
 * subscription (see docs/decisions/2026-10-01-open-banking-ais.md). A
 * transfer-kind transaction can be linked to an existing savings movement,
 * never used to create one.
 *
 * Amounts are integer pence; negative is money out.
 */

export const TRANSACTION_SOURCES = ['emma_csv', 'monzo_csv', 'manual', 'emma'] as const;
export const CATEGORY_KINDS = ['spending', 'income', 'transfer'] as const;
export const RULE_MATCHES = ['contains', 'equals', 'regex'] as const;
export const RULE_FIELDS = ['description', 'merchant'] as const;

/** Rows per import request. Larger files are sent in batches. */
export const IMPORT_BATCH_SIZE = 500;

export const transactionSourceSchema = z.enum(TRANSACTION_SOURCES);
export const categoryKindSchema = z.enum(CATEGORY_KINDS);

const id = z.string().min(1);
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const categorySchema = z.object({
  id,
  userId: id,
  name: z.string().trim().min(1).max(60),
  colour: z.string().min(1).max(20),
  parentId: id.nullable(),
  kind: categoryKindSchema,
});
export const categoryInputSchema = categorySchema.omit({ id: true, userId: true }).extend({
  parentId: id.nullable().default(null),
});

export const categoryRuleSchema = z.object({
  id,
  userId: id,
  match: z.enum(RULE_MATCHES),
  pattern: z.string().trim().min(1).max(200),
  field: z.enum(RULE_FIELDS),
  categoryId: id,
  priority: z.number().int().min(0).max(10_000),
});
export const categoryRuleInputSchema = categoryRuleSchema
  .omit({ id: true, userId: true })
  .extend({ priority: z.number().int().min(0).max(10_000).default(100) })
  .superRefine((value, ctx) => {
    if (value.match === 'regex' && safeRegex(value.pattern) == null)
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['pattern'], message: 'Enter a valid regular expression' });
  });

export const transactionSchema = z.object({
  id,
  userId: id,
  accountId: id,
  postedOn: calendarDateSchema,
  amountPence: z.number().int(),
  description: z.string(),
  merchant: z.string().nullable(),
  categoryId: id.nullable(),
  source: transactionSourceSchema,
  externalRef: z.string().nullable(),
  importId: id.nullable(),
  contributionId: id.nullable(),
  notes: z.string().nullable(),
  pending: z.boolean().default(false),
});
export const transactionUpdateSchema = z
  .object({
    categoryId: id.nullable(),
    notes: z.string().max(2000).nullable(),
    contributionId: id.nullable(),
    pending: z.boolean(),
  })
  .partial()
  .refine((value) => Object.values(value).some((item) => item !== undefined), { message: 'No fields to update' });

/** Structured JSON transaction upsert item spanning bank accounts and credit cards. */
export const transactionBulkItemSchema = z
  .object({
    externalId: z.string().trim().min(1).max(200).optional(),
    accountId: id.optional(),
    creditCardId: id.optional(),
    postedOn: calendarDateSchema,
    amountPence: z.number().int().min(-2_147_483_647).max(2_147_483_647),
    description: z.string().trim().min(1).max(500),
    merchant: z.string().trim().max(200).nullable().optional(),
    categoryId: id.nullable().optional(),
    pending: z.boolean().default(false),
    notes: z.string().max(2000).nullable().optional(),
  })
  .refine((item) => Boolean(item.accountId) !== Boolean(item.creditCardId), {
    message: 'Specify exactly one of accountId or creditCardId.',
  });

export const transactionBulkRequestSchema = z.object({
  source: transactionSourceSchema.default('emma'),
  dryRun: z.boolean().default(false),
  overwriteCategory: z.boolean().default(false),
  filename: z.string().trim().min(1).max(200).optional(),
  items: z.array(transactionBulkItemSchema).min(1).max(IMPORT_BATCH_SIZE),
});

export const transactionBulkItemResultSchema = z.object({
  index: z.number().int().min(0),
  externalId: z.string().nullable(),
  action: z.enum(['inserted', 'updated', 'unchanged', 'duplicate', 'rejected']),
  id: id.optional(),
  target: z.enum(['account', 'card']).optional(),
  error: z.string().optional(),
});

export const transactionBulkResponseSchema = z.object({
  dryRun: z.boolean(),
  importId: id.nullable().optional(),
  summary: z.object({
    received: z.number().int(),
    inserted: z.number().int(),
    updated: z.number().int(),
    unchanged: z.number().int(),
    duplicates: z.number().int(),
    rejected: z.number().int(),
  }),
  results: z.array(transactionBulkItemResultSchema),
});

/** One validated row sent to the API. */
export const importRowSchema = z.object({
  postedOn: calendarDateSchema,
  amountPence: z.number().int().min(-2_147_483_647).max(2_147_483_647),
  description: z.string().trim().min(1).max(500),
  merchant: z.string().trim().max(200).nullable(),
  categoryId: id.nullable(),
  externalRef: z.string().trim().min(1).max(200).nullable(),
  /** Import even though it looks like a duplicate of an existing row without a reference. */
  force: z.boolean().default(false),
});
export const importRequestSchema = z.object({
  importId: id.nullable().default(null),
  accountId: id,
  source: z.enum(['emma_csv', 'monzo_csv']),
  filename: z.string().trim().min(1).max(200),
  rowCount: z.number().int().min(0).max(1_000_000),
  rows: z.array(importRowSchema).max(IMPORT_BATCH_SIZE),
});
export const importResponseSchema = z.object({
  importId: id,
  imported: z.number().int(),
  duplicates: z.number().int(),
});

export const importRecordSchema = z.object({
  id,
  userId: id,
  filename: z.string(),
  source: transactionSourceSchema,
  rowCount: z.number().int(),
  importedCount: z.number().int(),
  createdAt: z.string().datetime(),
});

export const budgetSchema = z.object({
  id,
  userId: id,
  categoryId: id,
  month: monthSchema,
  amountPence: z.number().int().min(0),
});
export const budgetInputSchema = budgetSchema.omit({ id: true, userId: true });

export const columnMappingSchema = z.object({
  date: z.string().nullable(),
  amount: z.string().nullable(),
  moneyIn: z.string().nullable(),
  moneyOut: z.string().nullable(),
  description: z.string().nullable(),
  merchant: z.string().nullable(),
  category: z.string().nullable(),
  reference: z.string().nullable(),
  currency: z.string().nullable(),
  counterparty: z.string().nullable().default(null),
  details: z.string().nullable().default(null),
  account: z.string().nullable().default(null),
  bank: z.string().nullable().default(null),
});
export const importPresetSchema = z.object({
  id,
  userId: id,
  name: z.string().trim().min(1).max(60),
  source: z.enum(['emma_csv', 'monzo_csv']),
  mapping: columnMappingSchema,
});
export const importPresetInputSchema = importPresetSchema.omit({ id: true, userId: true });

export type TransactionSource = z.infer<typeof transactionSourceSchema>;
export type CategoryKind = z.infer<typeof categoryKindSchema>;
export type Category = z.infer<typeof categorySchema>;
export type CategoryInput = z.infer<typeof categoryInputSchema>;
export type CategoryRule = z.infer<typeof categoryRuleSchema>;
export type CategoryRuleInput = z.infer<typeof categoryRuleInputSchema>;
export type Transaction = z.infer<typeof transactionSchema>;
export type TransactionUpdate = z.infer<typeof transactionUpdateSchema>;
export type ImportRow = z.infer<typeof importRowSchema>;
export type ImportRequest = z.infer<typeof importRequestSchema>;
export type ImportResponse = z.infer<typeof importResponseSchema>;
export type ImportRecord = z.infer<typeof importRecordSchema>;
export type Budget = z.infer<typeof budgetSchema>;
export type BudgetInput = z.infer<typeof budgetInputSchema>;
/** Read-only adapter: a card purchase and its cash repayment are different events. */
export function cardSpendingEvidence(entries: readonly CreditEntry[], categories: readonly Category[], asOf: string) {
  return entries.filter((e) => e.status === 'posted' && e.postedOn <= asOf && ['purchase', 'refund', 'fee', 'interest'].includes(e.kind)).map((e) => ({ id: `card:${e.id}`, postedOn: e.postedOn, amountPence: -e.amountPence, merchant: e.merchant, description: e.kind, categoryId: categories.find((c) => c.name === e.category)?.id ?? null }));
}
export type ColumnMapping = z.infer<typeof columnMappingSchema>;
export type ImportPreset = z.infer<typeof importPresetSchema>;

/** Seeded once per user, then editable. */
export const DEFAULT_CATEGORIES: readonly { name: string; colour: string; kind: CategoryKind }[] = [
  { name: 'Groceries', colour: '#22c55e', kind: 'spending' },
  { name: 'Eating out', colour: '#f97316', kind: 'spending' },
  { name: 'Transport', colour: '#3b82f6', kind: 'spending' },
  { name: 'Bills', colour: '#a855f7', kind: 'spending' },
  { name: 'Housing', colour: '#64748b', kind: 'spending' },
  { name: 'Shopping', colour: '#ec4899', kind: 'spending' },
  { name: 'Entertainment', colour: '#eab308', kind: 'spending' },
  { name: 'Health', colour: '#14b8a6', kind: 'spending' },
  { name: 'Personal care', colour: '#f43f5e', kind: 'spending' },
  { name: 'Holidays', colour: '#0ea5e9', kind: 'spending' },
  { name: 'General', colour: '#a8a29e', kind: 'spending' },
  { name: 'Income', colour: '#16a34a', kind: 'income' },
  { name: 'Savings transfers', colour: '#386b52', kind: 'transfer' },
  { name: 'Transfers', colour: '#94a3b8', kind: 'transfer' },
];

// CSV ------------------------------------------------------------------------

/** RFC 4180: quoted fields, doubled quotes, CRLF or LF, and a leading BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^﻿/, '');
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== '')) rows.push(row);
  if (quoted) throw new Error('The CSV has an unfinished quoted field. Export it again as CSV (UTF-8).');
  return rows;
}

const MONZO_MARKERS = ['transaction id', 'emoji', 'local amount', 'notes and #tags'];

/** Guess the exporter from its headers. Always confirm with the user. */
export function detectSource(headers: readonly string[]): 'monzo_csv' | 'emma_csv' | null {
  const names = headers.map(normalHeader);
  if (MONZO_MARKERS.filter((marker) => names.includes(marker)).length >= 2) return 'monzo_csv';
  const has = (...options: string[]) => options.some((option) => names.includes(option));
  if (has('date') && has('amount') && has('category') && has('account', 'merchant', 'counterparty', 'payee'))
    return 'emma_csv';
  return null;
}

const SYNONYMS: Record<keyof ColumnMapping, string[]> = {
  date: ['date', 'transaction date', 'posted date', 'created', 'date posted'],
  amount: ['amount', 'value', 'amount (gbp)', 'gbp amount'],
  moneyIn: ['money in', 'paid in', 'credit', 'in'],
  moneyOut: ['money out', 'paid out', 'debit', 'out'],
  description: ['description', 'name', 'payment reference', 'details', 'memo', 'reference'],
  merchant: ['merchant', 'name', 'counterparty', 'payee', 'merchant name'],
  category: ['category', 'emma category', 'monzo category'],
  reference: ['transaction id', 'id', 'reference id', 'transaction reference'],
  currency: ['currency', 'currency code'],
  counterparty: ['counterparty', 'payee'],
  details: ['additional details'],
  account: ['account', 'account name'],
  bank: ['bank', 'bank name'],
};

/** A first guess at the column mapping. Monzo's "Name" is the merchant; its description wins. */
export function guessMapping(headers: readonly string[], source: 'monzo_csv' | 'emma_csv' | null): ColumnMapping {
  const used = new Set<string>();
  const find = (field: keyof ColumnMapping, preferred: string[] = []): string | null => {
    for (const option of [...preferred, ...SYNONYMS[field]]) {
      const match = headers.find((header) => normalHeader(header) === option && !used.has(header));
      if (match) {
        used.add(match);
        return match;
      }
    }
    return null;
  };
  const date = find('date');
  const reference = find('reference');
  const currency = find('currency');
  const amount = find('amount');
  const moneyIn = amount ? null : find('moneyIn');
  const moneyOut = amount ? null : find('moneyOut');
  const merchant = find('merchant', source === 'monzo_csv' ? ['name'] : []);
  const counterparty = find('counterparty');
  const details = find('details');
  const description = find('description', source === 'emma_csv' ? ['description', 'custom name'] : ['description']) ?? merchant ?? counterparty ?? details;
  const category = find('category');
  const account = find('account');
  const bank = find('bank');
  return { date, amount, moneyIn, moneyOut, description, merchant, category, reference, currency, counterparty, details, account, bank };
}

/**
 * Calendar date from the formats exporters use: dd/mm/yyyy, dd/mm/yy,
 * yyyy-mm-dd, "06 Feb 2026", optionally followed by a time. An ISO instant
 * with a zone becomes its Europe/London calendar date.
 */
export function parseExportDate(input: string): string | null {
  const text = input.trim();
  if (/^\d{4}-\d{2}-\d{2}T.+(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const instant = new Date(text);
    return Number.isNaN(instant.getTime()) ? null : londonDate(instant);
  }
  let year: number;
  let month: number;
  let day: number;
  let match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/.exec(text);
  if (match) [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:[ T].*)?$/.exec(text))) {
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
    if (year < 100) year += 2000;
  } else if ((match = /^(\d{1,2})[ -]([A-Za-z]{3})[A-Za-z]*[ -](\d{4})(?:[ T].*)?$/.exec(text))) {
    day = Number(match[1]);
    month = MONTHS.indexOf(match[2]!.toLowerCase()) + 1;
    year = Number(match[3]);
  } else return null;
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return calendarDateSchema.safeParse(iso).success ? iso : null;
}

/**
 * Decimal pounds to integer pence without floats: "£1,234.56", "-12.5",
 * "(12.50)", "−3.00", "12.50 GBP". Up to two decimal places.
 */
export function parseMoneyText(input: string): number | null {
  let text = input.trim().replace(/−/g, '-').replace(/[£,\s]/g, '').replace(/GBP$/i, '');
  if (!text) return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith('+')) text = text.slice(1);
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1);
  }
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const pence = BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0') || '0');
  if (pence > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return negative ? -Number(pence) : Number(pence);
}

export type MappedRow = {
  line: number;
  postedOn: string;
  amountPence: number;
  description: string;
  merchant: string | null;
  sourceCategory: string | null;
  externalRef: string | null;
};

export type RowError = { line: number; message: string };

function sourceAccountKey(cells: readonly string[], account: number, bank: number): string {
  return JSON.stringify([bank < 0 ? '' : (cells[bank] ?? '').trim(), (cells[account] ?? '').trim()]);
}

/** Bank and account together distinguish identically named accounts at different banks. */
export function importAccountOptions(table: readonly string[][], mapping: ColumnMapping): { key: string; label: string }[] {
  const header = table[0];
  const account = mapping.account == null ? -1 : (header?.indexOf(mapping.account) ?? -1);
  const bank = mapping.bank == null ? -1 : (header?.indexOf(mapping.bank) ?? -1);
  if (account < 0) return [];
  const options = new Map<string, string>();
  for (const cells of table.slice(1)) {
    const key = sourceAccountKey(cells, account, bank);
    const label = [bank < 0 ? '' : cells[bank]?.trim(), cells[account]?.trim()].filter(Boolean).join(' · ') || 'Unnamed account';
    options.set(key, label);
  }
  return [...options].map(([key, label]) => ({ key, label }));
}

/** Apply a mapping to parsed CSV rows. `line` is the 1-based CSV record, including the header. */
export function mapRows(
  table: readonly string[][],
  mapping: ColumnMapping,
  options: { sourceAccount?: string; skipExcluded?: boolean } = {},
): { rows: MappedRow[]; errors: RowError[]; skipped: { accounts: number; excluded: number } } {
  const [header, ...body] = table;
  const skipped = { accounts: 0, excluded: 0 };
  if (!header) return { rows: [], errors: [{ line: 1, message: 'The file is empty.' }], skipped };
  const column = (name: string | null) => (name == null ? -1 : header.indexOf(name));
  const columns = {
    date: column(mapping.date),
    amount: column(mapping.amount),
    moneyIn: column(mapping.moneyIn),
    moneyOut: column(mapping.moneyOut),
    description: column(mapping.description),
    merchant: column(mapping.merchant),
    category: column(mapping.category),
    reference: column(mapping.reference),
    currency: column(mapping.currency),
    counterparty: column(mapping.counterparty),
    details: column(mapping.details),
    account: column(mapping.account),
    bank: column(mapping.bank),
  };
  const errors: RowError[] = [];
  if (columns.date < 0) errors.push({ line: 1, message: 'Choose the date column.' });
  if (columns.amount < 0 && columns.moneyIn < 0 && columns.moneyOut < 0)
    errors.push({ line: 1, message: 'Choose an amount column, or money in and money out.' });
  if (columns.description < 0) errors.push({ line: 1, message: 'Choose the description column.' });
  if (errors.length > 0) return { rows: [], errors, skipped };
  const rows: MappedRow[] = [];
  body.forEach((cells, index) => {
    const line = index + 2;
    if (cells.length !== header.length) {
      errors.push({ line, message: 'The row has a different number of columns from the header. Check CSV quoting.' });
      return;
    }
    const cell = (at: number) => (at < 0 ? '' : (cells[at] ?? '').trim());
    if (options.sourceAccount !== undefined && columns.account >= 0 && sourceAccountKey(cells, columns.account, columns.bank) !== options.sourceAccount) {
      skipped.accounts += 1;
      return;
    }
    if (options.skipExcluded && cell(columns.category).toLowerCase() === 'excluded') {
      skipped.excluded += 1;
      return;
    }
    const currency = cell(columns.currency).toUpperCase();
    if (currency && currency !== 'GBP') {
      errors.push({ line, message: `This row is in ${currency}. Only GBP rows can be imported.` });
      return;
    }
    const postedOn = parseExportDate(cell(columns.date));
    if (!postedOn) {
      errors.push({ line, message: `"${cell(columns.date)}" is not a date.` });
      return;
    }
    let amountPence: number | null;
    if (columns.amount >= 0) amountPence = parseMoneyText(cell(columns.amount));
    else {
      const moneyIn = cell(columns.moneyIn) ? parseMoneyText(cell(columns.moneyIn)) : 0;
      const moneyOut = cell(columns.moneyOut) ? parseMoneyText(cell(columns.moneyOut)) : 0;
      amountPence = moneyIn == null || moneyOut == null ? null : Math.abs(moneyIn) - Math.abs(moneyOut);
    }
    if (amountPence == null) {
      errors.push({ line, message: 'The amount is not a number of pounds.' });
      return;
    }
    if (!Number.isSafeInteger(amountPence) || Math.abs(amountPence) > 2_147_483_647) {
      errors.push({ line, message: 'The amount is too large to import.' });
      return;
    }
    const merchant = cell(columns.merchant) || null;
    const description = cell(columns.description) || merchant || cell(columns.counterparty) || cell(columns.details);
    if (!description) {
      errors.push({ line, message: 'The description is empty.' });
      return;
    }
    const externalRef = cell(columns.reference) || null;
    if (externalRef && externalRef.length > 200) {
      errors.push({ line, message: 'The reference / ID is over 200 characters.' });
      return;
    }
    rows.push({
      line,
      postedOn,
      amountPence,
      description: description.slice(0, 500),
      merchant: merchant?.slice(0, 200) ?? null,
      sourceCategory: cell(columns.category) || null,
      externalRef,
    });
  });
  return { rows, errors, skipped };
}

// Rules and duplicates ---------------------------------------------------------

/** Rules run in priority order (lowest number first); the first match wins. */
export function categoriseByRules(
  row: { description: string; merchant: string | null },
  rules: readonly Pick<CategoryRule, 'id' | 'match' | 'pattern' | 'field' | 'categoryId' | 'priority'>[],
): string | null {
  const ordered = [...rules].sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id));
  for (const rule of ordered) {
    const value = (rule.field === 'merchant' ? row.merchant : row.description) ?? '';
    if (ruleMatches(rule, value)) return rule.categoryId;
  }
  return null;
}

export function ruleMatches(rule: { match: string; pattern: string }, value: string): boolean {
  const text = value.trim().toLowerCase();
  const pattern = rule.pattern.trim().toLowerCase();
  if (rule.match === 'equals') return text === pattern;
  if (rule.match === 'contains') return pattern.length > 0 && text.includes(pattern);
  const regex = safeRegex(rule.pattern);
  return regex != null && regex.test(value);
}

/** A category from the source file, matched by name (case-insensitive). */
export function categoryFromSource(name: string | null, categories: readonly Pick<Category, 'id' | 'name' | 'kind'>[]): string | null {
  if (!name) return null;
  const key = name.trim().toLowerCase();
  const exact = categories.find((category) => category.name.trim().toLowerCase() === key);
  if (exact) return exact.id;
  if (key === 'transfer') return categories.find((category) => category.kind === 'transfer' && category.name.trim().toLowerCase() === 'transfers')?.id ?? null;
  // Emma exports compound names such as EatingOut without spaces.
  const compact = key.replace(/\s+/g, '');
  const matches = categories.filter((category) => category.name.toLowerCase().replace(/\s+/g, '') === compact);
  return matches.length === 1 ? matches[0]!.id : null;
}

/** De-duplication key for rows without an external reference. */
export function duplicateKey(row: { accountId: string; postedOn: string; amountPence: number; description: string }): string {
  return [row.accountId, row.postedOn, row.amountPence, row.description.trim().toLowerCase().replace(/\s+/g, ' ')].join('|');
}

export type DuplicateCheck = 'new' | 'same_reference' | 'possible_duplicate';

/**
 * Rows with a reference are exact duplicates when that reference exists for
 * the source (re-importing is idempotent). Rows without one are possible
 * duplicates when an existing row has the same account, date, amount and
 * description; they are shown for review.
 */
export function checkDuplicates(
  incoming: readonly { postedOn: string; amountPence: number; description: string; externalRef: string | null }[],
  existing: readonly { accountId: string; postedOn: string; amountPence: number; description: string; externalRef: string | null; source: string }[],
  accountId: string,
  source: TransactionSource,
): DuplicateCheck[] {
  const refs = new Set(existing.filter((row) => row.source === source && row.externalRef).map((row) => row.externalRef));
  const keys = new Set(existing.map((row) => duplicateKey(row)));
  const seen = new Set<string>();
  return incoming.map((row) => {
    if (row.externalRef) {
      if (refs.has(row.externalRef) || seen.has(`ref:${row.externalRef}`)) return 'same_reference';
      seen.add(`ref:${row.externalRef}`);
      return 'new';
    }
    const key = duplicateKey({ ...row, accountId });
    if (keys.has(key) || seen.has(key)) return 'possible_duplicate';
    seen.add(key);
    return 'new';
  });
}

// Analytics --------------------------------------------------------------------

export type MonthSummary = {
  month: string;
  spendingPence: number;
  incomePence: number;
  /** Money moved out to savings (transfer-kind outflows). */
  savedPence: number;
  /** savedPence ÷ incomePence in basis points, or null with no income. */
  savingsRateBps: number | null;
  byCategory: { categoryId: string | null; name: string; colour: string | null; spendingPence: number; previousPence: number }[];
  topMerchants: { merchant: string; spendingPence: number; count: number }[];
  previousSpendingPence: number;
};

/**
 * Spending for a calendar month. Spending is money out in spending categories
 * (or uncategorised), less refunds in those categories. Transfer categories
 * never count as spending or income.
 */
export function summariseMonth(
  transactions: readonly Pick<Transaction, 'postedOn' | 'amountPence' | 'categoryId' | 'merchant' | 'description'>[],
  categories: readonly Pick<Category, 'id' | 'name' | 'colour' | 'kind'>[],
  month: string,
): MonthSummary {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const previous = addCalendarMonths(`${month}-01`, -1).slice(0, 7);
  const kindOf = (categoryId: string | null) => (categoryId ? (byId.get(categoryId)?.kind ?? 'spending') : 'spending');
  const totals = new Map<string, { current: number; previous: number }>();
  const merchants = new Map<string, { spendingPence: number; count: number }>();
  let spending = 0;
  let previousSpending = 0;
  let income = 0;
  let saved = 0;
  for (const row of transactions) {
    const rowMonth = row.postedOn.slice(0, 7);
    if (rowMonth !== month && rowMonth !== previous) continue;
    const kind = kindOf(row.categoryId);
    if (kind === 'transfer') {
      if (rowMonth === month && row.amountPence < 0) saved -= row.amountPence;
      continue;
    }
    if (kind === 'income') {
      if (rowMonth === month) income += row.amountPence;
      continue;
    }
    const spend = -row.amountPence;
    const key = row.categoryId ?? '';
    const bucket = totals.get(key) ?? { current: 0, previous: 0 };
    if (rowMonth === month) {
      bucket.current += spend;
      spending += spend;
      if (spend > 0) {
        const name = (row.merchant ?? row.description).trim();
        const merchant = merchants.get(name) ?? { spendingPence: 0, count: 0 };
        merchant.spendingPence += spend;
        merchant.count += 1;
        merchants.set(name, merchant);
      }
    } else {
      bucket.previous += spend;
      previousSpending += spend;
    }
    totals.set(key, bucket);
  }
  return {
    month,
    spendingPence: spending,
    incomePence: income,
    savedPence: saved,
    savingsRateBps: income > 0 ? Math.round((saved * 10_000) / income) : null,
    byCategory: [...totals.entries()]
      .map(([key, value]) => {
        const category = key ? byId.get(key) : undefined;
        return {
          categoryId: key || null,
          name: category?.name ?? 'Uncategorised',
          colour: category?.colour ?? null,
          spendingPence: value.current,
          previousPence: value.previous,
        };
      })
      .filter((row) => row.spendingPence !== 0 || row.previousPence !== 0)
      .sort((left, right) => right.spendingPence - left.spendingPence || left.name.localeCompare(right.name)),
    topMerchants: [...merchants.entries()]
      .map(([merchant, value]) => ({ merchant, ...value }))
      .sort((left, right) => right.spendingPence - left.spendingPence || left.merchant.localeCompare(right.merchant))
      .slice(0, 5),
    previousSpendingPence: previousSpending,
  };
}

/** Spent so far against each budget for the month. */
export function budgetProgress(
  budgets: readonly Pick<Budget, 'categoryId' | 'month' | 'amountPence'>[],
  summary: MonthSummary,
): { categoryId: string; budgetPence: number; spentPence: number; remainingPence: number; overBudget: boolean }[] {
  return budgets
    .filter((budget) => budget.month === summary.month)
    .map((budget) => {
      const spent = summary.byCategory.find((row) => row.categoryId === budget.categoryId)?.spendingPence ?? 0;
      return {
        categoryId: budget.categoryId,
        budgetPence: budget.amountPence,
        spentPence: spent,
        remainingPence: budget.amountPence - spent,
        overBudget: spent > budget.amountPence,
      };
    });
}

function safeRegex(pattern: string): RegExp | null {
  if (pattern.length > 200) return null;
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

function normalHeader(header: string): string {
  return header.replace(/^﻿/, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
