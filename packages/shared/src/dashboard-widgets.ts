/**
 * Customisable dashboard widget layout and privacy-mode balance masking (PRJ-2130).
 */
import { formatPence } from './money';

export type DashboardWidgetId =
  | 'net_worth'
  | 'today_actions'
  | 'bills_due'
  | 'isa_allowance'
  | 'fscs_exposure'
  | 'credit_cards'
  | 'spending_summary'
  | 'goals';

export interface DashboardWidgetConfig {
  readonly id: DashboardWidgetId;
  readonly visible: boolean;
  readonly order: number;
}

export const DEFAULT_DASHBOARD_WIDGETS: readonly DashboardWidgetConfig[] = [
  { id: 'net_worth', visible: true, order: 0 },
  { id: 'today_actions', visible: true, order: 1 },
  { id: 'bills_due', visible: true, order: 2 },
  { id: 'isa_allowance', visible: true, order: 3 },
  { id: 'credit_cards', visible: true, order: 4 },
  { id: 'fscs_exposure', visible: true, order: 5 },
  { id: 'spending_summary', visible: true, order: 6 },
  { id: 'goals', visible: true, order: 7 },
];

export function orderedVisibleWidgets(configs: readonly DashboardWidgetConfig[]): DashboardWidgetId[] {
  return [...configs]
    .filter((w) => w.visible)
    .sort((a, b) => a.order - b.order)
    .map((w) => w.id);
}

export function formatPenceWithPrivacy(amountPence: number, privacyMode: boolean): string {
  if (privacyMode) return '£••••';
  return formatPence(amountPence);
}
