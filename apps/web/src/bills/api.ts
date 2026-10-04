import { billsWorkspaceSchema } from '@finance/shared';
import { request } from '../sheet/api';
export const loadBills = (from?: string) =>
  request(`/api/bills${from ? `?from=${encodeURIComponent(from)}` : ''}`).then((r) =>
    billsWorkspaceSchema.parse(r),
  );
export const billWrite = (path: string, body?: unknown, method = 'POST') =>
  request(`/api/bills${path}`, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
