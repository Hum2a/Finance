import {
  activityEntrySchema,
  activityWarnings,
  calendarDateSchema,
  parsePoundsToPence,
  ukTaxYear,
  type ActivityEntryInput,
  type ActivityResponse,
  type SavingsAccount,
} from '@finance/shared';
/** Quoted CSV, including embedded commas, doubled quotes and line breaks. */
export function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (quoted || field === '') quoted = !quoted;
      else throw new Error('Unexpected quote in CSV.');
    } else if (c === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw new Error('A quoted CSV field was not closed.');
  row.push(field);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}
export function previewImport(text: string, account: SavingsAccount, data: ActivityResponse) {
  const rows = readCsv(text.replace(/^\uFEFF/, ''));
  const headers = rows.shift()?.map((value) => value.trim().toLowerCase()) ?? [];
  if (!headers.includes('date') || !headers.includes('amount'))
    throw new Error(
      'Include a header row with date and amount columns. Optional: type, note, isa_treatment.'
    );
  if (rows.length === 0 || rows.length > 200)
    throw new Error('Import between 1 and 200 payments at a time.');
  const seen = new Set<string>();
  return rows.map((cells, index) => {
    const value = (name: string) => cells[headers.indexOf(name)]?.trim() ?? '';
    const invalid = (error: string) => ({ row: index + 2, entry: null, error, duplicate: false });
    if (value('account_id') && value('account_id') !== account.id)
      return invalid('This row belongs to a different account. Import each account separately.');
    if (value('transfer_id') || value('type').startsWith('transfer_'))
      return invalid(
        'Record linked transfers with the transfer form so both accounts stay in sync.'
      );
    for (const flag of ['planned', 'affects_balance'])
      if (value(flag) && !['true', 'false'].includes(value(flag).toLowerCase()))
        return invalid(`${flag} must be true or false.`);
    const date = value('date');
    const kind = value('type') || 'deposit';
    if (kind === 'card_payment') return invalid('Manage linked repayments in Credit cards.');
    const amount = parsePoundsToPence(value('amount'));
    const isaTreatment =
      value('isa_treatment') || (account.isIsa && kind === 'deposit' ? 'subscription' : 'none');
    const parsed = activityEntrySchema.safeParse({
      accountId: account.id,
      kind,
      contributedOn: date,
      amountPence:
        amount == null ? null : ['withdrawal', 'fee'].includes(kind) ? -Math.abs(amount) : amount,
      taxYear: calendarDateSchema.safeParse(date).success ? ukTaxYear(date) : '',
      note: value('note') || null,
      isaTreatment,
      isIsaSubscription: isaTreatment === 'subscription',
      affectsBalance: value('affects_balance').toLowerCase() !== 'false',
      isPlanned: value('planned').toLowerCase() === 'true',
      transferId: null,
      bonusForTaxYear: kind === 'government_bonus' ? value('bonus_for_tax_year') || (calendarDateSchema.safeParse(date).success ? ukTaxYear(date) : null) : null,
    });
    if (!parsed.success)
      return {
        row: index + 2,
        entry: null,
        error: parsed.error.issues[0]?.message ?? 'Invalid row',
        duplicate: false,
      };
    const warnings = activityWarnings(account, parsed.data, data.asOf);
    const key = JSON.stringify([account.id, date, parsed.data.amountPence, kind, parsed.data.note]);
    const duplicate =
      seen.has(key) ||
      data.entries.some(
        (entry) =>
          entry.accountId === account.id &&
          entry.contributedOn === date &&
          entry.amountPence === parsed.data.amountPence &&
          entry.kind === kind &&
          entry.note === parsed.data.note &&
          !entry.isPlanned
      );
    seen.add(key);
    return {
      row: index + 2,
      entry: parsed.data as ActivityEntryInput | null,
      error: warnings[0] ?? '',
      duplicate,
    };
  });
}
export function csvCell(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
