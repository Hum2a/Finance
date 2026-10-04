import {
  activityResponseSchema,
  contributionSchema,
  balanceSnapshotSchema,
  rateHistorySchema,
  type ActivityEntryInput,
  type TransferInput,
  type BalanceSnapshotCreate,
  type RateHistoryCreate,
} from '@finance/shared';
import { request } from '../sheet/api';
export const loadActivity = () =>
  request('/api/activity').then((body) => activityResponseSchema.parse(body));
export const saveEntries = (entries: { id: string; entry: ActivityEntryInput }[]) =>
  request('/api/contributions/bulk', { method: 'POST', body: JSON.stringify({ entries }) }).then(
    (body) => contributionSchema.array().parse(body)
  );
export const editEntry = (id: string, entry: ActivityEntryInput) =>
  request(`/api/contributions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(entry),
  }).then((body) => contributionSchema.parse(body));
export const removeEntry = (id: string) =>
  request(`/api/contributions/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const saveTransfer = (entry: TransferInput, edit: boolean) =>
  request(edit ? `/api/transfers/${entry.id}` : '/api/transfers', {
    method: edit ? 'PATCH' : 'POST',
    body: JSON.stringify(entry),
  });
export const removeTransfer = (id: string) =>
  request(`/api/transfers/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const saveCheckpoint = (entry: BalanceSnapshotCreate) =>
  request('/api/checkpoints', { method: 'POST', body: JSON.stringify(entry) }).then((body) =>
    balanceSnapshotSchema.parse(body)
  );
export const removeCheckpoint = (id: string) =>
  request(`/api/checkpoints/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const saveRate = (entry: RateHistoryCreate, id?: string) =>
  request(id ? `/api/rates/${encodeURIComponent(id)}` : '/api/rates', {
    method: id ? 'PATCH' : 'POST',
    body: JSON.stringify(entry),
  }).then((body) => rateHistorySchema.parse(body));
export const removeRate = (id: string) =>
  request(`/api/rates/${encodeURIComponent(id)}`, { method: 'DELETE' });
export async function refreshFinancialData(client: {
  invalidateQueries: (input: { queryKey: string[] }) => Promise<unknown>;
}) {
  await Promise.all(
    ['activity', 'overview', 'history', 'isa-allowance', 'contributions', 'rates', 'psa', 'income', 'bills', 'transactions'].map((key) =>
      client.invalidateQueries({ queryKey: [key] })
    )
  );
}
