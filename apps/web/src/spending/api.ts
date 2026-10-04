import {
  budgetSchema,
  categoryRuleSchema,
  categorySchema,
  importPresetSchema,
  importResponseSchema,
  transactionSchema,
  type BudgetInput,
  type CategoryRuleInput,
  type ImportPreset,
  type ImportRequest,
  type TransactionUpdate,
} from '@finance/shared';
import { request } from '../sheet/api';

export const SPENDING_KEYS = {
  categories: ['categories'] as const,
  rules: ['category-rules'] as const,
  transactions: (from: string, to: string) => ['transactions', from, to] as const,
  budgets: (month: string) => ['budgets', month] as const,
  presets: ['import-presets'] as const,
};

export const loadCategories = () => request('/api/categories').then((body) => categorySchema.array().parse(body));
export const loadRules = () => request('/api/category-rules').then((body) => categoryRuleSchema.array().parse(body));
export const loadPresets = () => request('/api/import-presets').then((body) => importPresetSchema.array().parse(body));

export async function loadTransactions(params: { from?: string; to?: string; account?: string }) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value) as [string, string][]);
  query.set('limit', '1000');
  const result: ReturnType<typeof transactionSchema.parse>[] = [];
  for (let page = 0; page < 200; page++) {
    const rows = transactionSchema.array().parse(await request(`/api/transactions?${query}`));
    result.push(...rows);
    if (rows.length < 1000) return result;
    query.set('cursorDate', rows.at(-1)!.postedOn); query.set('cursorId', rows.at(-1)!.id);
  }
  throw new Error('This history is too large to display completely. Select a narrower date range.');
}

export const updateTransaction = (id: string, input: TransactionUpdate) =>
  request(`/api/transactions/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }).then((body) =>
    transactionSchema.parse(body),
  );

export const createRule = (input: CategoryRuleInput) =>
  request('/api/category-rules', { method: 'POST', body: JSON.stringify(input) }).then((body) => categoryRuleSchema.parse(body));

export const sendImport = (input: ImportRequest) =>
  request('/api/imports', { method: 'POST', body: JSON.stringify(input) }).then((body) => importResponseSchema.parse(body));

export const savePreset = (input: Omit<ImportPreset, 'id' | 'userId'>) =>
  request('/api/import-presets', { method: 'POST', body: JSON.stringify(input) }).then((body) => importPresetSchema.parse(body));

export const loadBudgets = (month: string) =>
  request(`/api/budgets?month=${encodeURIComponent(month)}`).then((body) => budgetSchema.array().parse(body));

export const saveBudget = (input: BudgetInput) =>
  request('/api/budgets', { method: 'PUT', body: JSON.stringify(input) }).then((body) => budgetSchema.parse(body));
