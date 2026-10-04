import {
  baseRateRefreshResponseSchema,
  referenceRateSchema,
  type BaseRateRefreshResponse,
  type ReferenceRate,
  type ReferenceRateCreate,
} from '@finance/shared';
import { request } from '../sheet/api';

export const REFERENCE_RATES_KEY = ['reference-rates'] as const;

export function loadReferenceRates(): Promise<ReferenceRate[]> {
  return request('/api/reference-rates').then((body) => referenceRateSchema.array().parse(body));
}

export function saveReferenceRate(input: ReferenceRateCreate): Promise<ReferenceRate> {
  return request('/api/reference-rates', { method: 'POST', body: JSON.stringify(input) }).then((body) =>
    referenceRateSchema.parse(body),
  );
}

export function deleteReferenceRate(id: string): Promise<void> {
  return request(`/api/reference-rates/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(() => undefined);
}

export function refreshCpi(): Promise<BaseRateRefreshResponse> {
  return request('/api/reference-rates/refresh-cpi', { method: 'POST', body: '{}' }).then((body) =>
    baseRateRefreshResponseSchema.parse(body),
  );
}

export function refreshBaseRate(): Promise<BaseRateRefreshResponse> {
  return request('/api/reference-rates/refresh', { method: 'POST', body: '{}' }).then((body) =>
    baseRateRefreshResponseSchema.parse(body),
  );
}
