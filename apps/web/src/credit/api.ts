import {
  creditOverviewSchema,
  type CreditCardInput,
  type CreditEntryInput,
  type CreditStatementInput,
  type CreditTransferInput,
  type CreditRepaymentPlanning,
} from '@finance/shared';
import { request } from '../sheet/api';
import { refreshFinancialData } from '../activity/api';
export const loadCredit = () =>
  request('/api/credit').then((body) => creditOverviewSchema.parse(body));
/** Manual balance checkpoints from Quick Update; a same-day checkpoint is replaced. */
export const saveCardBalances = (
  items: { card_id: string; recorded_on: string; balance_pence: number; source: 'manual' }[]
) =>
  request('/api/credit/balances/bulk', { method: 'POST', body: JSON.stringify(items) });
export const saveCreditPlanning = (
  id: string,
  version: number,
  planning: CreditRepaymentPlanning | null
) =>
  request(`/api/credit/cards/${id}/planning`, {
    method: 'PUT',
    body: JSON.stringify({ version, planning }),
  });
export const saveCard = (id: string, card: CreditCardInput, edit: boolean) =>
  request(edit ? `/api/credit/cards/${id}` : '/api/credit/cards', {
    method: edit ? 'PATCH' : 'POST',
    body: JSON.stringify(edit ? card : { id, card }),
  });
export const archiveCard = (id: string) => request(`/api/credit/cards/${id}`, { method: 'DELETE' });
export const restoreCard = (id: string) =>
  request(`/api/credit/cards/${id}/restore`, { method: 'POST' });
export const saveCreditEntries = (entries: { id: string; entry: CreditEntryInput }[]) =>
  request('/api/credit/entries/bulk', { method: 'POST', body: JSON.stringify({ entries }) });
export const editCreditEntry = (id: string, entry: CreditEntryInput) =>
  request(`/api/credit/entries/${id}`, { method: 'PATCH', body: JSON.stringify(entry) });
export const removeCreditEntry = (id: string) =>
  request(`/api/credit/entries/${id}`, { method: 'DELETE' });
export const saveStatement = (id: string, statement: CreditStatementInput, edit: boolean) =>
  request(edit ? `/api/credit/statements/${id}` : '/api/credit/statements', {
    method: edit ? 'PATCH' : 'POST',
    body: JSON.stringify(edit ? statement : { id, statement }),
  });
export const removeStatement = (id: string) =>
  request(`/api/credit/statements/${id}`, { method: 'DELETE' });
export const saveCreditTransfer = (entry: CreditTransferInput, edit: boolean) =>
  request(edit ? `/api/credit/transfers/${entry.id}` : '/api/credit/transfers', {
    method: edit ? 'PATCH' : 'POST',
    body: JSON.stringify(entry),
  });
export const removeCreditTransfer = (id: string) =>
  request(`/api/credit/transfers/${id}`, { method: 'DELETE' });
export async function refreshCredit(client: Parameters<typeof refreshFinancialData>[0]) {
  await refreshFinancialData(client);
  await client.invalidateQueries({ queryKey: ['credit'] });
}
