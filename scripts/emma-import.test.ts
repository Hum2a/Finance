import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { accountSchema, type Category, type CategoryRule, type ImportRequest, type Transaction } from '@finance/shared';
import {
  FinanceClient, PRODUCTION_ORIGIN, existingTransactions, financeOrigin, importOptions,
  prepareImport, readEmma, readMapping, saveImport, terminalText, validateDestinations,
  type SavedMapping,
} from './lib/emma-import';

const fixturePath = fileURLToPath(new URL('../packages/shared/src/__fixtures__/emma-full-export.csv', import.meta.url));
const fixture = readFileSync(fixturePath, 'utf8');
const header = 'ID,Date,Amount,Account,Bank,Currency,Category,Merchant';
const csv = (...rows: string[]) => [header, ...rows].join('\r\n');
const key = (bank = 'Example Bank', account = 'Everyday') => JSON.stringify([bank, account]);
const mappings = [{ sourceKey: key(), accountId: 'cash' }];
const categories: Category[] = [
  { id: 'eating', userId: 'owner', name: 'Eating out', colour: 'green', parentId: null, kind: 'spending' },
  { id: 'transfers', userId: 'owner', name: 'Transfers', colour: 'blue', parentId: null, kind: 'transfer' },
];
const tx = (patch: Partial<Transaction> = {}): Transaction => ({
  id: 'prior', userId: 'owner', accountId: 'cash', postedOn: '2026-10-01', amountPence: -125,
  description: 'Cafe', merchant: 'Cafe', categoryId: null, source: 'emma_csv', externalRef: 'tx1',
  importId: 'previous', contributionId: null, notes: null, ...patch,
});
const account = accountSchema.parse({
  id: 'cash', userId: 'owner', providerId: 'provider', name: 'Current account', type: 'current_account',
  isIsa: false, isaType: null, isFlexibleIsa: false, openedOn: '2020-01-01', maturesOn: null,
  noticeDays: null, monthlyLimitPence: null, depositDay: null, status: 'active', source: 'manual',
  externalId: null, sortOrder: 0, notes: null, createdAt: '2020-01-01T00:00:00Z', archivedAt: null,
});
const saved: SavedMapping = { version: 1, origin: PRODUCTION_ORIGIN, userId: 'owner', accounts: mappings };

describe('Emma command preparation', () => {
  it('previews the full export with exact pence, fallbacks and separate bank/account groups', () => {
    const file = readEmma(fixture);
    expect(file.groups.length).toBeGreaterThan(1);
    expect(file.groups.flatMap((group) => group.rows).find((row) => row.externalRef === 'emma-001')).toMatchObject({ amountPence: -425, description: 'Corner Cafe' });
    expect(file.groups.reduce((count, group) => count + group.skipped.excluded, 0)).toBeGreaterThan(0);
    expect(readEmma(fixture, true).groups.reduce((count, group) => count + group.skipped.excluded, 0)).toBe(0);
  });

  it('refuses workbooks, duplicate headings and unrecognised files', () => {
    expect(() => readEmma('PK\u0003\u0004 workbook')).toThrow('Excel workbook');
    expect(() => readEmma('Date,Date\n2026-10-01,2026-10-01')).toThrow('duplicate column');
    expect(() => readEmma('a,b\nc,d')).toThrow('recognised Emma');
  });

  it('keeps records at different banks separate and demands explicit destinations/skips', () => {
    const file = readEmma(csv('one,2026-10-01,-1,Everyday,Example Bank,GBP,EatingOut,Cafe', 'two,2026-10-01,-2,Everyday,Other Bank,GBP,EatingOut,Cafe'));
    expect(file.groups.map((group) => group.key)).toEqual([key(), key('Other Bank')]);
    expect(() => prepareImport(file, mappings, [], [], [])).toThrow('every source');
    const plan = prepareImport(file, [...mappings, { sourceKey: key('Other Bank'), accountId: null }], [], categories, []);
    expect(plan.groups[0]?.rows).toHaveLength(1);
    expect(plan.skippedAccounts).toBe(1);
  });

  it('never converts foreign currency or fills missing descriptions, retaining record numbers', () => {
    const file = readEmma(csv('bad,2026-10-01,-1,Everyday,Example Bank,EUR,EatingOut,Cafe', 'blank,2026-10-01,-1,Everyday,Example Bank,GBP,EatingOut,', 'ok,2026-10-01,-1.25,Everyday,Example Bank,GBP,EatingOut,Cafe'));
    expect(file.groups[0]?.errors.map((error) => error.line)).toEqual([2, 3]);
    expect(file.groups[0]?.rows[0]).toMatchObject({ line: 4, amountPence: -125 });
  });

  it('applies category rules first, preserves transfer semantics and leaves custom categories unknown', () => {
    const file = readEmma(csv('one,2026-10-01,-1,Everyday,Example Bank,GBP,EatingOut,Cafe', 'two,2026-10-01,-2,Everyday,Example Bank,GBP,Transfer,Transfer', 'three,2026-10-01,-3,Everyday,Example Bank,GBP,Custom,Shop'));
    const rule: CategoryRule = { id: 'rule', userId: 'owner', field: 'merchant', match: 'equals', pattern: 'Cafe', categoryId: 'transfers', priority: 1 };
    const plan = prepareImport(file, mappings, [], categories, [rule]);
    expect(plan.groups[0]?.rows.map((row) => row.categoryId)).toEqual(['transfers', 'transfers', null]);
    expect(plan.groups[0]?.rows.every((row) => !row.force)).toBe(true);
  });

  it('holds back exact IDs across destinations and possible duplicates when sources share a destination', () => {
    const file = readEmma(csv('tx1,2026-10-01,-1.25,Everyday,Example Bank,GBP,EatingOut,Cafe', 'new,2026-10-01,-1.25,Everyday,Other Bank,GBP,EatingOut,Cafe', 'new,2026-10-01,-1.25,Everyday,Example Bank,GBP,EatingOut,Cafe', ',2026-10-01,-1.25,Everyday,Example Bank,GBP,EatingOut,Cafe', ',2026-10-01,-1.25,Everyday,Other Bank,GBP,EatingOut,Cafe'));
    const plan = prepareImport(file, [...mappings, { sourceKey: key('Other Bank'), accountId: 'cash' }], [tx({ accountId: 'different' })], categories, []);
    expect(plan.duplicates).toBe(2);
    expect(plan.possibleDuplicates).toBe(1);
    expect(plan.groups[0]?.rows).toHaveLength(2);
  });

  it('validates saved mappings and binds them to the person/site and owned nonarchived accounts', () => {
    const file = readEmma(csv('tx1,2026-10-01,-1.25,Everyday,Example Bank,GBP,EatingOut,Cafe'));
    expect(readMapping(saved)).toEqual(saved);
    expect(() => readMapping({ ...saved, accounts: [...mappings, ...mappings] })).toThrow('repeated');
    expect(() => readMapping({ ...saved, accounts: [{ sourceKey: key(), accountId: '' }] })).toThrow('Invalid');
    expect(() => validateDestinations(file, saved, [account], 'intruder', PRODUCTION_ORIGIN)).toThrow('another account');
    expect(() => validateDestinations(file, saved, [account], 'owner', 'http://localhost:8787')).toThrow('another account');
    expect(() => validateDestinations(file, saved, [{ ...account, userId: 'intruder' }], 'owner', PRODUCTION_ORIGIN)).toThrow('missing or archived');
    expect(() => validateDestinations(file, saved, [{ ...account, archivedAt: '2026-10-01T00:00:00Z' }], 'owner', PRODUCTION_ORIGIN)).toThrow('missing or archived');
    expect(() => validateDestinations(file, saved, [account], 'owner', PRODUCTION_ORIGIN)).not.toThrow();
  });

  it('uses an offline default and rejects typos/missing option values and unsafe origins', () => {
    expect(importOptions([])).toMatchObject({ file: 'imports/private/emma.csv', apply: false, setup: false, includeExcluded: false, skipInvalid: false });
    expect(() => importOptions(['--file'])).toThrow('needs a value');
    expect(() => importOptions(['--force'])).toThrow('Unknown option');
    for (const origin of ['https://evil.example', 'http://finance.humza.website', 'https://finance.humza.website/path', 'https://user:pass@finance.humza.website']) expect(() => financeOrigin(origin)).toThrow();
    expect(financeOrigin('http://localhost:8787')).toBe('http://localhost:8787');
    expect(terminalText('merchant\u001b[2J\ntext')).not.toContain('\u001b');
  });

  it('runs the actual preview command without requiring credentials or a reachable site', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/emma-import.ts', '--file', fixturePath, '--origin', 'http://localhost:1'], { encoding: 'utf8', timeout: 30_000 });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('Preview only');
    expect(result.stdout).toContain('invalid records');
  }, 35_000);
});

describe('Emma API execution', () => {
  it('blocks invalid selected rows before any save and skips errors from deliberately skipped accounts', async () => {
    const file = readEmma(csv('one,2026-10-01,-1,Everyday,Example Bank,EUR,EatingOut,Cafe', 'two,2026-10-01,-2,Everyday,Other Bank,GBP,EatingOut,Cafe'));
    const both = [...mappings, { sourceKey: key('Other Bank'), accountId: 'cash' }];
    const request = vi.fn().mockResolvedValue({ importId: 'i', imported: 1, duplicates: 0 });
    const plan = prepareImport(file, both, [], categories, []);
    await expect(saveImport(request, plan, 'export.csv', false)).rejects.toThrow('Nothing was imported');
    expect(request).not.toHaveBeenCalled();
    await expect(saveImport(request, plan, 'export.csv', true)).resolves.toEqual({ imported: 1, duplicates: 0 });
    const skip = prepareImport(file, [{ sourceKey: key(), accountId: null }, both[1]!], [], categories, []);
    expect(skip.errors).toEqual([]);
  });

  it('batches large files and retains the import ID per destination', async () => {
    const file = readEmma(csv(...Array.from({ length: 1001 }, (_, i) => `tx${i},2026-10-01,-1.25,Everyday,Example Bank,GBP,EatingOut,Cafe`)));
    const plan = prepareImport(file, mappings, [], categories, []);
    const calls: ImportRequest[] = [];
    const request = vi.fn(async (_path: string, body?: unknown) => {
      const input = body as ImportRequest;
      calls.push(input);
      return { importId: 'record', imported: input.rows.length, duplicates: 0 };
    });
    await expect(saveImport(request, plan, 'export.csv', false)).resolves.toEqual({ imported: 1001, duplicates: 0 });
    expect(calls.map((input) => input.rows.length)).toEqual([500, 500, 1]);
    expect(calls.map((input) => input.importId)).toEqual([null, 'record', 'record']);
    expect(calls.every((input) => input.source === 'emma_csv' && input.rows.every((row) => !row.force))).toBe(true);
  });

  it('reports confirmed progress on failure and allows a duplicate-safe retry', async () => {
    const file = readEmma(csv(...Array.from({ length: 501 }, (_, i) => `tx${i},2026-10-01,-1.25,Everyday,Example Bank,GBP,EatingOut,Cafe`)));
    const plan = prepareImport(file, mappings, [], categories, []);
    const request = vi.fn().mockResolvedValueOnce({ importId: 'saved', imported: 500, duplicates: 0 }).mockRejectedValueOnce(new Error('sensitive provider body'));
    await expect(saveImport(request, plan, 'export.csv', false)).rejects.toThrow('after 500 confirmed saves');
    expect(request).toHaveBeenCalledTimes(2);
    const prior = Array.from({ length: 500 }, (_, i) => tx({ id: `saved${i}`, externalRef: `tx${i}` }));
    const retry = prepareImport(file, mappings, prior, categories, []);
    expect(retry.duplicates).toBe(500);
    expect(retry.groups[0]?.rows).toHaveLength(1);
    expect(retry.groups[0]?.rows[0]?.externalRef).toBe('tx500');
  });

  it('paginates existing history across accounts and fails closed on a repeated cursor', async () => {
    const file = readEmma(csv('tx1,2026-10-01,-1,Everyday,Example Bank,GBP,EatingOut,Cafe'));
    const page = Array.from({ length: 1000 }, (_, i) => tx({ id: `row${i}` }));
    const request = vi.fn().mockResolvedValueOnce(page).mockResolvedValueOnce([tx({ id: 'last' })]);
    expect(await existingTransactions(request, file)).toHaveLength(1001);
    expect(request.mock.calls[1]?.[0]).toContain('cursorId=row999');
    expect(request.mock.calls[0]?.[0]).not.toContain('account=');
    await expect(existingTransactions(vi.fn().mockResolvedValue(page), file)).rejects.toThrow('complete transaction history');
  });

  it('uses memory-only cookies with origin and redirect protections and never exposes raw API errors', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('{}', { headers: { 'set-cookie': '__Secure-better-auth.session_token=fixture; HttpOnly; Secure; Path=/' } })).mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(Response.json({ error: 'private database details' }, { status: 500 }));
    const client = new FinanceClient(PRODUCTION_ORIGIN, fetcher);
    await client.request('/api/auth/sign-in/email-otp', { email: 'test@example.com', otp: '123456' });
    await client.request('/api/me');
    const [, init] = fetcher.mock.calls[1]!;
    expect(new Headers(init?.headers).get('cookie')).toBe('__Secure-better-auth.session_token=fixture');
    expect(new Headers(init?.headers).get('origin')).toBe(PRODUCTION_ORIGIN);
    expect(init?.redirect).toBe('error');
    await expect(client.request('/api/imports', {})).rejects.toThrow('Finance refused the request (500)');
    await expect(client.request('//evil.example/api/me')).rejects.toThrow('Invalid API path');
  });
});
