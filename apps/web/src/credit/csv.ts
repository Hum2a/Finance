import { creditEntryInputSchema, parsePoundsToPence, type CreditOverview } from '@finance/shared';
import { readCsv } from '../activity/csv';
export function previewCreditImport(text: string, cardId: string, data: CreditOverview) {
  const rows = readCsv(text.replace(/^\uFEFF/, ''));
  const headers = rows.shift()?.map((value) => value.trim().toLowerCase()) ?? [];
  if (!headers.includes('date') || !headers.includes('amount'))
    throw new Error('Include date and amount columns, with amounts in pounds.');
  if (!rows.length || rows.length > 200)
    throw new Error('Import between 1 and 200 movements at a time.');
  const card = data.cards.find((row) => row.id === cardId);
  if (!card || card.archivedAt) throw new Error('Choose an active, unarchived card.');
  const seen = new Set<string>();
  return rows.map((cells, index) => {
    const value = (key: string) => cells[headers.indexOf(key)]?.trim() ?? '';
    const bad = (error: string) => ({ row: index + 2, entry: null, error, duplicate: false });
    if (value('card_id') && value('card_id') !== cardId)
      return bad('This movement belongs to a different card.');
    if (value('transfer_id') || value('funding_account_id'))
      return bad('Linked repayments and balance transfers must use their forms.');
    const kind = value('type') || 'purchase';
    const amount = parsePoundsToPence(value('amount'));
    if (kind.startsWith('transfer_')) return bad('Use the paired balance transfer form.');
    const parsed = creditEntryInputSchema.safeParse({
      cardId,
      kind,
      amountPence:
        amount == null ? null : ['payment', 'refund'].includes(kind) ? -Math.abs(amount) : amount,
      postedOn: value('date'),
      status: value('status') || 'posted',
      merchant: value('merchant') || null,
      category: value('category') || null,
      note: value('note') || null,
      statementId: value('statement_id') || null,
    });
    if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? 'Invalid row');
    if (parsed.data.postedOn < card.openedOn) return bad('Date is before the card opened.');
    if (parsed.data.status !== 'planned' && parsed.data.postedOn > data.asOf)
      return bad('Future movements must be planned.');
    if (
      parsed.data.statementId &&
      !data.statements.some(
        (statement) =>
          statement.id === parsed.data.statementId &&
          statement.cardId === cardId &&
          statement.statementOn < parsed.data.postedOn
      )
    )
      return bad('Choose a statement from this card closing before the repayment.');
    const key = JSON.stringify([
      cardId,
      parsed.data.postedOn,
      parsed.data.amountPence,
      kind,
      parsed.data.merchant,
      parsed.data.status,
    ]);
    const duplicate =
      seen.has(key) ||
      data.entries.some(
        (entry) =>
          entry.cardId === cardId &&
          entry.postedOn === parsed.data.postedOn &&
          entry.amountPence === parsed.data.amountPence &&
          entry.kind === kind &&
          entry.merchant === parsed.data.merchant &&
          entry.status === parsed.data.status
      );
    seen.add(key);
    return { row: index + 2, entry: parsed.data, error: '', duplicate };
  });
}
