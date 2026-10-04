import {
  contributionSchema,
  forecastSettingsSchema,
  goalSchema,
  rateHistorySchema,
  type AccountOverviewRow,
  type Contribution,
  type ForecastAccount,
  type ForecastEntry,
  type ForecastSettings,
  type Goal,
  type GoalInput,
  type GoalUpdate,
  type RateHistory,
} from '@finance/shared';
import { request } from '../sheet/api';

export const GOALS_KEY = ['goals'] as const;
export const FORECAST_SETTINGS_KEY = ['forecast-settings'] as const;

export function loadGoals(): Promise<Goal[]> {
  return request('/api/goals').then((body) => goalSchema.array().parse(body));
}

export function createGoal(input: GoalInput): Promise<Goal> {
  return request('/api/goals', { method: 'POST', body: JSON.stringify(input) }).then((body) => goalSchema.parse(body));
}

export function updateGoal(id: string, input: GoalUpdate): Promise<Goal> {
  return request(`/api/goals/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }).then((body) =>
    goalSchema.parse(body),
  );
}

export function archiveGoal(id: string): Promise<void> {
  return request(`/api/goals/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(() => undefined);
}

export function loadForecastSettings(): Promise<ForecastSettings> {
  return request('/api/forecast/settings').then((body) => forecastSettingsSchema.parse(body));
}

export function saveForecastSettings(input: ForecastSettings): Promise<ForecastSettings> {
  return request('/api/forecast/settings', { method: 'PUT', body: JSON.stringify(input) }).then((body) =>
    forecastSettingsSchema.parse(body),
  );
}

export function loadRates(): Promise<RateHistory[]> {
  return request('/api/rates').then((body) => rateHistorySchema.array().parse(body));
}

export function loadContributions(): Promise<Contribution[]> {
  return request('/api/contributions').then((body) => contributionSchema.array().parse(body));
}

/** Overview rows plus rate history, shaped for `forecastSavings`. */
export function forecastAccounts(rows: readonly AccountOverviewRow[], rates: readonly RateHistory[]): ForecastAccount[] {
  return rows.map((row) => ({
    id: row.account.id,
    name: `${row.provider.name} ${row.account.name}`,
    type: row.account.type,
    status: row.account.status,
    balancePence: row.latestBalancePence,
    openedOn: row.account.openedOn,
    maturesOn: row.account.maturesOn,
    monthlyLimitPence: row.account.monthlyLimitPence,
    depositDay: row.account.depositDay,
    rates: rates
      .filter((rate) => rate.accountId === row.account.id)
      .map((rate) => ({
        aerBps: rate.aerBps,
        effectiveFrom: rate.effectiveFrom,
        isBonus: rate.isBonus,
        bonusEndsOn: rate.bonusEndsOn,
      })),
  }));
}

export function forecastEntries(entries: readonly Contribution[]): ForecastEntry[] {
  return entries.map((entry) => ({
    accountId: entry.accountId,
    contributedOn: entry.contributedOn,
    amountPence: entry.amountPence,
    isPlanned: entry.isPlanned,
    kind: entry.kind,
    bonusForTaxYear: entry.bonusForTaxYear ?? null,
  }));
}
