import {
  IMPORT_BATCH_SIZE, categoriseByRules, categoryFromSource, checkDuplicates,
  detectSource, guessMapping, importAccountOptions, importRequestSchema,
  importResponseSchema, mapRows, parseCsv, transactionSchema,
  type Category, type CategoryRule, type ImportRequest, type ImportRow,
  type MappedRow, type SavingsAccount, type Transaction,
} from '@finance/shared';

export const PRODUCTION_ORIGIN = 'https://finance.humza.website';

export function financeOrigin(value: string): string {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      (url.origin !== PRODUCTION_ORIGIN && !(local && ['http:', 'https:'].includes(url.protocol)))) {
    throw new Error('Use https://finance.humza.website or a localhost origin.');
  }
  return url.origin;
}

export type Options = {
  file: string; mapping: string; origin: string; email: string | undefined;
  setup: boolean; apply: boolean; includeExcluded: boolean; skipInvalid: boolean; help: boolean;
};

export function importOptions(args: readonly string[]): Options {
  const result: Options = {
    file: 'imports/private/emma.csv', mapping: 'imports/private/emma-mapping.json',
    origin: PRODUCTION_ORIGIN, email: undefined,
    setup: false, apply: false, includeExcluded: false, skipInvalid: false, help: false,
  };
  for (let at = 0; at < args.length; at++) {
    const flag = args[at];
    switch (flag) {
      case '--file': case '--mapping': case '--origin': case '--email': {
        const value = args[++at];
        if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value.`);
        if (flag === '--file') result.file = value;
        else if (flag === '--mapping') result.mapping = value;
        else if (flag === '--origin') result.origin = financeOrigin(value);
        else result.email = value;
        break;
      }
      case '--setup': result.setup = true; break;
      case '--apply': result.apply = true; break;
      case '--include-excluded': result.includeExcluded = true; break;
      case '--skip-invalid': result.skipInvalid = true; break;
      case '--help': case '-h': result.help = true; break;
      default: throw new Error(`Unknown option: ${flag}. Use --help.`);
    }
  }
  return result;
}

/** Strip terminal control characters from untrusted names and parser messages. */
export function terminalText(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
}

export function readEmma(text: string, includeExcluded = false) {
  if (text.startsWith('PK\u0003\u0004')) throw new Error('This is an Excel workbook. Save it as CSV UTF-8 first.');
  const table = parseCsv(text);
  if (table.length < 2) throw new Error('The CSV has no transaction rows.');
  const headers = table[0]!;
  if (new Set(headers).size !== headers.length) throw new Error('The CSV has duplicate column headings.');
  if (detectSource(headers) !== 'emma_csv') throw new Error('This is not a recognised Emma CSV. Use the site to map other layouts.');
  const mapping = guessMapping(headers, 'emma_csv');
  const accounts = importAccountOptions(table, mapping);
  return {
    records: table.length - 1,
    columns: mapping,
    groups: (accounts.length ? accounts : [{ key: '', label: 'All records (no Account column)' }]).map((account) => ({
      ...account,
      ...mapRows(table, mapping, {
        ...(accounts.length ? { sourceAccount: account.key } : {}),
        skipExcluded: !includeExcluded,
      }),
    })),
  };
}

export type EmmaFile = ReturnType<typeof readEmma>;
export type AccountMapping = { sourceKey: string; accountId: string | null };
export type SavedMapping = { version: 1; origin: string; userId: string; accounts: AccountMapping[] };

export function readMapping(value: unknown): SavedMapping {
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1 ||
      !('origin' in value) || typeof value.origin !== 'string' ||
      !('userId' in value) || typeof value.userId !== 'string' || !value.userId ||
      !('accounts' in value) || !Array.isArray(value.accounts)) throw new Error('Invalid mapping file. Run --setup again.');
  const seen = new Set<string>();
  const accounts: AccountMapping[] = value.accounts.map((item: unknown) => {
    if (!item || typeof item !== 'object' || !('sourceKey' in item) || typeof item.sourceKey !== 'string' ||
        !('accountId' in item) || (item.accountId !== null && (typeof item.accountId !== 'string' || !item.accountId)) ||
        seen.has(item.sourceKey)) throw new Error('Invalid or repeated account mapping. Run --setup again.');
    seen.add(item.sourceKey);
    return { sourceKey: item.sourceKey, accountId: item.accountId };
  });
  return { version: 1, origin: financeOrigin(value.origin), userId: value.userId, accounts };
}

export function validateDestinations(file: EmmaFile, mapping: SavedMapping, accounts: readonly SavingsAccount[], userId: string, origin: string) {
  if (mapping.userId !== userId || mapping.origin !== origin) throw new Error('This mapping belongs to another account or site. Run --setup again.');
  for (const group of file.groups) {
    const selected = mapping.accounts.find((item) => item.sourceKey === group.key);
    if (!selected) throw new Error('The CSV contains an unmapped account. Run --setup again.');
    if (selected.accountId !== null && !accounts.some((account) => account.id === selected.accountId && account.userId === userId && !account.archivedAt)) {
      throw new Error('A destination account is missing or archived. Run --setup again.');
    }
  }
}

export function prepareImport(file: EmmaFile, mappings: readonly AccountMapping[], existing: readonly Transaction[], categories: readonly Category[], rules: readonly CategoryRule[]) {
  const errors = new Map<number, string>();
  const byAccount = new Map<string, MappedRow[]>();
  let excluded = 0;
  let skippedAccounts = 0;
  for (const group of file.groups) {
    const selection = mappings.find((item) => item.sourceKey === group.key);
    if (!selection) throw new Error('Choose a destination or explicitly skip every source account.');
    if (selection.accountId === null) { skippedAccounts++; continue; }
    excluded += group.skipped.excluded;
    group.errors.forEach((error) => errors.set(error.line, error.message));
    const rows = byAccount.get(selection.accountId) ?? [];
    rows.push(...group.rows);
    byAccount.set(selection.accountId, rows);
  }
  const refs = new Set<string>();
  let duplicates = 0;
  let possibleDuplicates = 0;
  const groups = [...byAccount].map(([accountId, rows]) => {
    rows.sort((a, b) => a.line - b.line);
    const checks = checkDuplicates(rows, existing, accountId, 'emma_csv');
    const ready: ImportRow[] = [];
    rows.forEach((row, index) => {
      if (checks[index] === 'same_reference' || (row.externalRef !== null && refs.has(row.externalRef))) { duplicates++; return; }
      if (checks[index] === 'possible_duplicate') { possibleDuplicates++; return; }
      if (row.externalRef !== null) refs.add(row.externalRef);
      ready.push({
        postedOn: row.postedOn, amountPence: row.amountPence, description: row.description,
        merchant: row.merchant, externalRef: row.externalRef, force: false,
        categoryId: categoriseByRules(row, rules) ?? categoryFromSource(row.sourceCategory, categories),
      });
    });
    return { accountId, rows: ready };
  });
  return { groups, errors: [...errors].map(([line, message]) => ({ line, message })).sort((a, b) => a.line - b.line), excluded, skippedAccounts, duplicates, possibleDuplicates };
}

export type ImportPlan = ReturnType<typeof prepareImport>;
type ApiRequest = (path: string, body?: unknown) => Promise<unknown>;

/** Fetch the entire date range across accounts: reference IDs are unique per user/source. */
export async function existingTransactions(request: ApiRequest, file: EmmaFile): Promise<Transaction[]> {
  const dates = file.groups.flatMap((group) => group.rows.map((row) => row.postedOn)).sort();
  if (!dates.length) return [];
  const query = new URLSearchParams({ from: dates[0]!, to: dates.at(-1)!, limit: '1000' });
  const result: Transaction[] = [];
  const cursors = new Set<string>();
  for (let page = 0; page < 200; page++) {
    const rows = transactionSchema.array().parse(await request(`/api/transactions?${query}`));
    result.push(...rows);
    if (rows.length < 1000) return result;
    const last = rows.at(-1)!;
    const cursor = `${last.postedOn}|${last.id}`;
    if (cursors.has(cursor)) break;
    cursors.add(cursor);
    query.set('cursorDate', last.postedOn);
    query.set('cursorId', last.id);
  }
  throw new Error('Could not load complete transaction history. Nothing was imported.');
}

export async function saveImport(request: ApiRequest, plan: ImportPlan, filename: string, skipInvalid: boolean, progress: (imported: number, duplicates: number) => void = () => {}) {
  if (plan.errors.length && !skipInvalid) throw new Error('Invalid records found. Fix the CSV, or use --skip-invalid to save only valid rows. Nothing was imported.');
  let imported = 0;
  let duplicates = 0;
  for (const group of plan.groups) {
    let importId: string | null = null;
    for (let start = 0; start < group.rows.length; start += IMPORT_BATCH_SIZE) {
      const input: ImportRequest = importRequestSchema.parse({
        importId, accountId: group.accountId, source: 'emma_csv', filename,
        rowCount: group.rows.length, rows: group.rows.slice(start, start + IMPORT_BATCH_SIZE),
      });
      try {
        const result = importResponseSchema.parse(await request('/api/imports', input));
        importId = result.importId;
        imported += result.imported;
        duplicates += result.duplicates;
      } catch {
        throw new Error(`Import stopped after ${imported} confirmed saves (${duplicates} server duplicates). Earlier batches remain saved; an interrupted batch may also have saved. Rerun to skip existing Emma IDs.`);
      }
      progress(imported, duplicates);
    }
  }
  return { imported, duplicates };
}

/** Dedicated, memory-only session. Never follow redirects carrying a code/cookie. */
export class FinanceClient {
  private cookies = new Map<string, string>();
  readonly origin: string;
  constructor(origin: string, private fetcher: typeof fetch = fetch) { this.origin = financeOrigin(origin); }

  request = async (path: string, body?: unknown): Promise<unknown> => {
    if (!path.startsWith('/api/') || path.includes('\\') || new URL(path, this.origin).origin !== this.origin) throw new Error('Invalid API path.');
    const headers = new Headers({ origin: this.origin, 'Content-Type': 'application/json' });
    if (this.cookies.size) headers.set('cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    let response: Response;
    try {
      response = await this.fetcher(`${this.origin}${path}`, {
        method: body === undefined ? 'GET' : 'POST', headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: 'error', signal: AbortSignal.timeout(45_000),
      });
    } catch { throw new Error('Could not reach Finance. Check the site and your connection.'); }
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0]!;
      const equals = pair.indexOf('=');
      if (equals < 1) continue;
      const name = pair.slice(0, equals), value = pair.slice(equals + 1);
      if (/;\s*max-age=0(?:;|$)/i.test(cookie) || !value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    if (!response.ok) {
      if (response.status === 401) throw new Error('Sign-in expired or the email code was invalid. Run the command again.');
      if (response.status === 429) throw new Error('Too many sign-in attempts. Try again later.');
      throw new Error(`Finance refused the request (${response.status}). Check your inputs and try again.`);
    }
    return response.json();
  };
}
