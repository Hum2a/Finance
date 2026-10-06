import {
  accountSchema,
  balanceSnapshotSchema,
  overviewResponseSchema,
  providerSchema,
  rateHistorySchema,
  type AccountOverviewRow,
  type OverviewResponse,
  type Provider,
  type SavingsAccountCreate,
  type SavingsAccountUpdate,
} from '@finance/shared';
import { loginPath } from '../auth/navigation';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function request(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  if (response.status === 401) {
    window.location.assign(loginPath(`${window.location.pathname}${window.location.search}${window.location.hash}`));
    throw new ApiError(401, 'Unauthorized');
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : 'Request failed';
    throw new ApiError(response.status, message);
  }
  return body;
}

/** `includeMatured` adds matured accounts for the sheet's history; totals use active accounts only. */
export function loadOverview(includeMatured = false): Promise<OverviewResponse> {
  return request(`/api/accounts/overview${includeMatured ? '?include=matured' : ''}`).then((body) =>
    overviewResponseSchema.parse(body),
  );
}

export function loadProviders(): Promise<Provider[]> {
  return request('/api/providers').then((body) => providerSchema.array().parse(body));
}

export function saveBalances(
  items: { account_id: string; balance_pence: number; recorded_on: string }[],
): Promise<void> {
  return request('/api/balances/bulk', {
    method: 'POST',
    body: JSON.stringify(items),
  }).then((body) => {
    balanceSnapshotSchema.array().parse(body);
  });
}

export function updateAccount(
  id: string,
  patch: SavingsAccountUpdate,
): Promise<AccountOverviewRow['account']> {
  return request(`/api/accounts/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  }).then((body) => accountSchema.parse(body));
}

export function deleteAccount(id: string): Promise<void> {
  return request(`/api/accounts/${id}`, { method: 'DELETE' }).then(() => undefined);
}

export function createRate(input: {
  accountId: string;
  aerBps: number;
  effectiveFrom: string;
}): Promise<void> {
  return request('/api/rates', {
    method: 'POST',
    body: JSON.stringify({ ...input, isBonus: false, bonusEndsOn: null }),
  }).then((body) => {
    rateHistorySchema.parse(body);
  });
}

export function createProvider(input: { name: string; colour: string; notes: null }): Promise<Provider> {
  return request('/api/providers', {
    method: 'POST',
    body: JSON.stringify(input),
  }).then((body) => providerSchema.parse(body));
}

export function createAccount(input: SavingsAccountCreate): Promise<AccountOverviewRow['account']> {
  return request('/api/accounts', {
    method: 'POST',
    body: JSON.stringify(input),
  }).then((body) => accountSchema.parse(body));
}
