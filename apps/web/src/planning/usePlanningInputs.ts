import { useQuery } from '@tanstack/react-query';
import { DEFAULT_FORECAST_SETTINGS, isaAllowanceResponseSchema, type OverviewResponse } from '@finance/shared';
import { useMemo } from 'react';
import { request } from '../sheet/api';
import {
  FORECAST_SETTINGS_KEY,
  forecastAccounts,
  forecastEntries,
  loadContributions,
  loadForecastSettings,
  loadRates,
} from './api';
import type { Parameters } from './types';

/** Shared queries for the forecast and goals. Keys match the dashboard's so data is reused. */
export function usePlanningInputs(overview: OverviewResponse | undefined) {
  const rates = useQuery({ queryKey: ['rates'], queryFn: loadRates });
  const contributions = useQuery({ queryKey: ['contributions'], queryFn: loadContributions });
  const settings = useQuery({ queryKey: FORECAST_SETTINGS_KEY, queryFn: loadForecastSettings });
  const allowance = useQuery({
    queryKey: ['isa-allowance'],
    queryFn: () => request('/api/isa/allowance').then((body) => isaAllowanceResponseSchema.parse(body)),
  });
  const inputs = useMemo<Parameters | null>(() => {
    if (!overview || !rates.data || !contributions.data) return null;
    return {
      today: overview.asOf,
      accounts: forecastAccounts(overview.accounts, rates.data),
      entries: forecastEntries(contributions.data),
      settings: settings.data ?? DEFAULT_FORECAST_SETTINGS,
      lisaSubscribedPence: allowance.data?.lifetime.usedPence ?? 0,
    };
  }, [overview, rates.data, contributions.data, settings.data, allowance.data]);
  return {
    inputs,
    loading: rates.isPending || contributions.isPending,
    failed: rates.isError || contributions.isError,
  };
}
