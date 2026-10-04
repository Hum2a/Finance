import { createContext, useContext, type KeyboardEvent, type ReactNode } from 'react';
import type { AccountOverviewRow } from '@finance/shared';
import type { Editing } from './editing';
import type { GroupMode, SheetColumn, SheetGroup } from './model';

export type SheetContextValue = {
  asOf: string;
  columns: readonly SheetColumn[];
  baseRateBps: number | null;
  cpiBps: number | null;
  /** Providers whose banking licence is over the FSCS limit. */
  overLimitProviderIds: ReadonlySet<string>;
  groups: SheetGroup<AccountOverviewRow>[];
  collapsed: Readonly<Record<string, boolean>>;
  toggleGroup: (key: string) => void;
  drafts: Readonly<Record<string, number>>;
  editing: Editing | null;
  focus: { accountId: string; col: number } | null;
  focusCell: (accountId: string, col: number) => void;
  visibleIds: readonly string[];
  onCellKeyDown: (event: KeyboardEvent, accountId: string, col: number) => void;
  onEditValue: (value: string) => void;
  startEdit: (accountId: string, field: Editing['field'], value: string) => void;
  commitBalance: (accountId: string, raw: string) => boolean;
  reorder: (activeId: string, overId: string) => void;
  editAccount: (accountId: string) => void;
};

const SheetContext = createContext<SheetContextValue | null>(null);

export function SheetProvider({ value, children }: { value: SheetContextValue; children: ReactNode }) {
  return <SheetContext.Provider value={value}>{children}</SheetContext.Provider>;
}

export function useSheet(): SheetContextValue {
  const value = useContext(SheetContext);
  if (!value) throw new Error('Sheet context is missing');
  return value;
}
