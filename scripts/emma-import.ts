import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import {
  accountSchema, categoryRuleSchema, categorySchema, loginRequestSchema,
  type SavingsAccount,
} from '@finance/shared';
import {
  FinanceClient, existingTransactions, importOptions, prepareImport, readEmma,
  readMapping, saveImport, terminalText, validateDestinations,
  type EmmaFile, type SavedMapping,
} from './lib/emma-import';

const HELP = `Emma CSV import

npm run emma:import                         Preview locally; no sign-in or writes
npm run emma:import -- --setup              Sign in and save account choices
npm run emma:import -- --apply              Review and save transactions

Options:
  --file <path>            CSV path (default: imports/private/emma.csv)
  --mapping <path>         Local choices (default: imports/private/emma-mapping.json)
  --email <address>        Your usual Finance email; otherwise prompted
  --origin <url>           Finance site (default: https://finance.humza.website)
  --include-excluded      Include Emma's Excluded category
  --skip-invalid          Explicitly allow valid rows despite record errors
  --setup                 Choose a destination or skip each source account
  --apply                 Save after sign-in and final review
  --help                  Show this help

Imports add Spending history, without changing balances, card debt or savings.
Known duplicates and possible duplicates without IDs are held back.
No database/deployment secrets needed. Email codes/cookies are never saved.`;

async function savedMapping(path: string): Promise<SavedMapping | null> {
  let text: string;
  try { text = await readFile(path, 'utf8'); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw new Error('Could not read the account mapping file.');
  }
  try { return readMapping(JSON.parse(text)); }
  catch { throw new Error('Invalid account mapping file. Remove it or run --setup to replace it.'); }
}

function preview(file: EmmaFile, mapping: SavedMapping | null) {
  console.log(`\n${file.records} records across ${file.groups.length} exported accounts.`);
  console.log('Columns: ' + Object.entries(file.columns).filter(([, column]) => column).map(([field, column]) => `${field}=${terminalText(column!)}`).join(', '));
  const errors = new Map<number, string>();
  let valid = 0, excluded = 0;
  for (const group of file.groups) {
    valid += group.rows.length;
    excluded += group.skipped.excluded;
    group.errors.forEach((error) => errors.set(error.line, error.message));
    const choice = mapping?.accounts.find((item) => item.sourceKey === group.key);
    const destination = !choice ? 'not mapped' : choice.accountId === null ? 'skip' : 'destination saved';
    console.log(`  ${terminalText(group.label)}: ${group.rows.length} valid, ${group.skipped.excluded} excluded, ${group.errors.length} errors (${destination})`);
  }
  console.log(`\n${valid} valid GBP records; ${excluded} Excluded records skipped; ${errors.size} invalid records.`);
  for (const [line, message] of [...errors].sort(([a], [b]) => a - b).slice(0, 20)) console.log(`  Record ${line}: ${terminalText(message)}`);
  if (errors.size > 20) console.log(`  ${errors.size - 20} more errors. Filter or correct the CSV before importing, or explicitly use --skip-invalid.`);
}

async function main() {
  const options = importOptions(process.argv.slice(2));
  if (options.help) { console.log(HELP); return; }
  const filePath = resolve(options.file), mappingPath = resolve(options.mapping);
  let text: string;
  try {
    if ((await stat(filePath)).size > 10_000_000) throw new Error('size');
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error instanceof Error && error.message === 'size') throw new Error('The file is over 10 MB. Export a shorter date range.');
    throw new Error('Could not read the CSV. Put it at imports/private/emma.csv or pass --file "path/to/export.csv".');
  }
  const file = readEmma(text, options.includeExcluded);
  let mapping = options.setup ? null : await savedMapping(mappingPath);
  preview(file, mapping);
  if (!options.setup && !options.apply) {
    console.log('\nPreview only. Run with --setup to choose accounts, or --apply to sign in and import.');
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Run --setup/--apply in an interactive terminal to enter your email code and review accounts. Preview works without a terminal.');

  // Keep the code out of terminal echo/history; cookies belong only to this run.
  let hidden = false;
  const output = new Writable({ write(chunk, encoding, done) { if (!hidden) process.stdout.write(chunk, encoding); done(); } });
  const input = createInterface({ input: process.stdin, output, terminal: true });
  const client = new FinanceClient(options.origin);
  let signedIn = false;
  try {
    const emailInput = options.email ?? await input.question('\nYour Finance email: ');
    const parsed = loginRequestSchema.safeParse({ email: emailInput });
    if (!parsed.success) throw new Error('Enter a valid email address.');
    const email = parsed.data.email.toLowerCase();
    await client.request('/api/auth/login/request', { email });
    process.stdout.write('Enter the six-digit code from your email (hidden): ');
    hidden = true;
    let otp: string;
    try { otp = (await input.question('')).trim(); }
    finally { hidden = false; process.stdout.write('\n'); }
    if (!/^\d{6}$/.test(otp)) throw new Error('Enter the six-digit email code.');
    await client.request('/api/auth/sign-in/email-otp', { email, otp });
    signedIn = true;
    const session: unknown = await client.request('/api/me');
    if (!session || typeof session !== 'object' || !('user' in session) || !session.user || typeof session.user !== 'object' ||
        !('id' in session.user) || typeof session.user.id !== 'string' || !('email' in session.user) || session.user.email !== email) {
      throw new Error('Could not verify the signed-in account. Nothing was imported.');
    }
    const userId = session.user.id;
    const accounts = accountSchema.array().parse(await client.request('/api/accounts')).filter((account) => !account.archivedAt);
    if (!accounts.length) throw new Error('Add destination accounts on the Finance Accounts page, then run this command again.');

    if (!mapping) {
      console.log('\nChoose where each exported account belongs. 0 skips it.');
      accounts.forEach((account, index) => console.log(`  ${index + 1}. ${terminalText(account.name)} (${account.type})`));
      const selections: SavedMapping['accounts'] = [];
      for (const group of file.groups) {
        let selection: number;
        while (true) {
          const answer = (await input.question(`${terminalText(group.label)} (${group.rows.length} valid rows) → destination number or 0: `)).trim();
          selection = /^\d+$/.test(answer) ? Number(answer) : -1;
          if (Number.isSafeInteger(selection) && selection >= 0 && selection <= accounts.length) break;
          console.log(`Enter a number from 0 to ${accounts.length}.`);
        }
        selections.push({ sourceKey: group.key, accountId: selection === 0 ? null : accounts[selection - 1]!.id });
      }
      mapping = { version: 1, origin: options.origin, userId, accounts: selections };
      await mkdir(dirname(mappingPath), { recursive: true });
      await writeFile(mappingPath, JSON.stringify(mapping, null, 2) + '\n', { mode: 0o600 });
      console.log(`Saved account choices to ${terminalText(options.mapping)}.`);
    }
    validateDestinations(file, mapping, accounts, userId, options.origin);
    reviewDestinations(file, mapping, accounts);
    if (!options.apply) { console.log('\nSetup complete. Run with --apply to review and save.'); return; }

    const [categories, rules, existing] = await Promise.all([
      client.request('/api/categories').then((body) => categorySchema.array().parse(body)),
      client.request('/api/category-rules').then((body) => categoryRuleSchema.array().parse(body)),
      existingTransactions(client.request, file),
    ]);
    const plan = prepareImport(file, mapping.accounts, existing, categories, rules);
    const count = plan.groups.reduce((sum, group) => sum + group.rows.length, 0);
    console.log(`\n${count} transactions ready; ${plan.duplicates} known duplicates; ${plan.possibleDuplicates} possible duplicates held back.`);
    console.log(`${plan.excluded} Excluded records skipped; ${plan.skippedAccounts} source accounts skipped; ${plan.errors.length} invalid records in selected accounts.`);
    for (const error of plan.errors.slice(0, 20)) console.log(`  Record ${error.line}: ${terminalText(error.message)}`);
    if (plan.errors.length && !options.skipInvalid) throw new Error('Fix these records, or rerun with --skip-invalid to save only valid rows. Nothing was imported.');
    if (!count) { console.log('No new valid transactions to import.'); return; }
    console.log(`Target: ${options.origin}, signed in as ${email}. Spending history only.`);
    if ((await input.question(`Save ${count} transactions? Type IMPORT to continue: `)).trim() !== 'IMPORT') {
      console.log('Cancelled. No transactions were imported.'); return;
    }
    const result = await saveImport(client.request, plan, basename(filePath), options.skipInvalid,
      (imported, duplicates) => console.log(`Saved ${imported}; ${duplicates} additional duplicates skipped by Finance.`));
    console.log(`Done. Imported ${result.imported} transactions; skipped ${plan.duplicates + result.duplicates} known duplicates.`);
  } finally {
    hidden = false;
    input.close();
    output.end();
    if (signedIn) await client.request('/api/auth/sign-out', {}).catch(() => {});
  }
}

function reviewDestinations(file: EmmaFile, mapping: SavedMapping, accounts: readonly SavingsAccount[]) {
  console.log('\nAccount choices:');
  for (const group of file.groups) {
    const selected = mapping.accounts.find((item) => item.sourceKey === group.key)!;
    const destination = selected.accountId === null ? 'skip' : accounts.find((account) => account.id === selected.accountId)!.name;
    console.log(`  ${terminalText(group.label)} → ${terminalText(destination)}`);
  }
}

main().catch((error: unknown) => {
  // Parser/schema/provider errors can contain financial rows. Only expose our own messages.
  const message = error instanceof Error && error.name === 'Error' ? terminalText(error.message) : 'Could not validate the input or Finance response. Nothing more was imported.';
  console.error(message);
  process.exitCode = 1;
});
