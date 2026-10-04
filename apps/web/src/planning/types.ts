import type { ForecastAccount, ForecastEntry, ForecastSettings } from '@finance/shared';

/** Everything `forecastSavings` needs except the horizon. */
export type Parameters = {
  today: string;
  accounts: ForecastAccount[];
  entries: ForecastEntry[];
  settings: ForecastSettings;
  lisaSubscribedPence: number;
};
