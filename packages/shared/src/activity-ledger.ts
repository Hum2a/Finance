import type { TransferInput } from './activity';
import { daysInCalendarMonth } from './calendar';
import type { Contribution, SavingsAccount } from './savings';

export type LedgerEntryRow = { type: 'entry'; id: string; date: string; isPlanned: boolean; entry: Contribution };
export type LedgerTransferRow = {
  type: 'transfer';
  id: string;
  date: string;
  isPlanned: boolean;
  transfer: TransferInput;
  sent: Contribution;
  received: Contribution;
};
export type LedgerRow = LedgerEntryRow | LedgerTransferRow;

/**
 * One row per entry, except linked transfers, which collapse into a single row keyed by `transferId`.
 * A transfer missing either side stays as separate entry rows so nothing is hidden. Newest first.
 */
export function groupActivityLedger(
  entries: readonly Contribution[],
  accounts: readonly Pick<SavingsAccount, 'id' | 'isIsa'>[],
): LedgerRow[] {
  const linked = new Map<string, Contribution[]>();
  for (const entry of entries) {
    if (entry.transferId) linked.set(entry.transferId, [...(linked.get(entry.transferId) ?? []), entry]);
  }
  const rows: LedgerRow[] = [];
  const grouped = new Set<string>();
  for (const entry of entries) {
    if (entry.transferId) {
      if (grouped.has(entry.transferId)) continue;
      const pair = linked.get(entry.transferId) ?? [];
      const sent = pair.find((item) => item.amountPence < 0);
      const received = pair.find((item) => item.amountPence > 0);
      if (pair.length === 2 && sent && received) {
        grouped.add(entry.transferId);
        const transfer = transferFromPair(entry.transferId, sent, received, accounts);
        rows.push({ type: 'transfer', id: entry.transferId, date: transfer.sentOn, isPlanned: transfer.isPlanned, transfer, sent, received });
        continue;
      }
    }
    rows.push({ type: 'entry', id: entry.id, date: entry.contributedOn, isPlanned: entry.isPlanned, entry });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}

/** Rebuild the transfer form input from its two linked entries. */
function transferFromPair(
  id: string,
  sent: Contribution,
  received: Contribution,
  accounts: readonly Pick<SavingsAccount, 'id' | 'isIsa'>[],
): TransferInput {
  const destinationIsIsa = accounts.find((account) => account.id === received.accountId)?.isIsa === true;
  return {
    id,
    fromAccountId: sent.accountId,
    toAccountId: received.accountId,
    amountPence: received.amountPence,
    sentOn: sent.contributedOn,
    receivedOn: received.contributedOn,
    isPlanned: sent.isPlanned || received.isPlanned,
    // `contributionForTransfer` marks a personal move into an ISA as a subscription; a formal ISA transfer is not.
    isIsaTransfer: destinationIsIsa && received.isaTreatment === 'none',
    note: sent.note,
  };
}

/** This month's deposit day, clamped to the month's length. Falls back to the day the account opened. */
export function paydayDepositDate(account: Pick<SavingsAccount, 'depositDay' | 'openedOn'>, asOf: string): string {
  const day = Math.min(account.depositDay ?? Number(account.openedOn.slice(8, 10)), daysInCalendarMonth(asOf));
  return `${asOf.slice(0, 7)}-${String(day).padStart(2, '0')}`;
}

export type PaydayDraft = {
  accountId: string;
  amountPence: number | null;
  contributedOn: string;
  isPlanned: boolean;
  fundedThisMonthPence: number;
};

/** One prefilled deposit per open regular saver, using its monthly limit and deposit day. */
export function paydayDrafts(
  accounts: readonly SavingsAccount[],
  entries: readonly Pick<Contribution, 'accountId' | 'amountPence' | 'contributedOn' | 'kind' | 'isPlanned'>[],
  asOf: string,
): PaydayDraft[] {
  const month = asOf.slice(0, 7);
  return accounts
    .filter((account) => account.type === 'regular_saver' && !account.archivedAt && account.status === 'active' && account.openedOn <= asOf && (!account.maturesOn || account.maturesOn >= asOf))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((account) => {
      const contributedOn = paydayDepositDate(account, asOf);
      const fundedThisMonthPence = entries
        .filter((entry) => entry.accountId === account.id && !entry.isPlanned && entry.contributedOn.startsWith(month) && (entry.kind === 'deposit' || entry.kind === 'transfer_in'))
        .reduce((sum, entry) => sum + Math.max(0, entry.amountPence), 0);
      return { accountId: account.id, amountPence: account.monthlyLimitPence, contributedOn, isPlanned: contributedOn > asOf, fundedThisMonthPence };
    });
}
