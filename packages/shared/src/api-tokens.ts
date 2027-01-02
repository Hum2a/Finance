import { z } from 'zod';

/** Every Finance data area a token can be granted, independently. */
export const API_RESOURCES = [
  { id: 'overview', label: 'Overview & profile', description: 'Who you are, net worth, ISA allowance, interest and PSA summaries' },
  { id: 'accounts', label: 'Accounts & savings', description: 'Providers, accounts, balances, rates, contributions, transfers, checkpoints, rollover and penny challenge' },
  { id: 'bills', label: 'Bills & payments', description: 'Bills, occurrences, allocations, reminders, matching and reconciliation' },
  { id: 'credit', label: 'Credit cards', description: 'Cards, statements, entries, planning and balance transfers' },
  { id: 'spending', label: 'Spending', description: 'Transactions, categories, rules, imports, budgets and import presets' },
  { id: 'income', label: 'Income & tax', description: 'Clients, invoices, business expenses, tax payments and payroll' },
  { id: 'planning', label: 'Goals & forecast', description: 'Savings goals and forecast settings' },
  { id: 'reports', label: 'Reports', description: 'Tax-year reports' },
  { id: 'reference', label: 'Reference rates', description: 'Base rate, CPI and benchmark reference rates' },
  { id: 'settings', label: 'Settings & notifications', description: 'Notification, tax, ISA and profile settings; test emails need Admin' },
  { id: 'data', label: 'Audit, export & backup', description: 'Audit log and exports; restoring a backup needs Admin' },
  { id: 'tokens', label: 'API tokens', description: 'List, create, edit, reveal, rotate and revoke tokens. Leave off unless an agent must manage tokens' },
] as const;
export type ApiResource = (typeof API_RESOURCES)[number]['id'];
export const apiResourceSchema = z.enum(API_RESOURCES.map((r) => r.id) as [ApiResource, ...ApiResource[]]);
export type ApiAction = 'read' | 'write' | 'admin';
export const resourcePermissionSchema = z.object({
  read: z.boolean().default(false),
  write: z.boolean().default(false),
  admin: z.boolean().default(false),
});
export type ResourcePermission = z.infer<typeof resourcePermissionSchema>;
export const apiPermissionsSchema = z.record(apiResourceSchema, resourcePermissionSchema).default({});
export type ApiPermissions = Partial<Record<ApiResource, ResourcePermission>>;

export function emptyPermissions(): Record<ApiResource, ResourcePermission> {
  return Object.fromEntries(API_RESOURCES.map((r) => [r.id, { read: false, write: false, admin: false }])) as Record<ApiResource, ResourcePermission>;
}
export function normalisePermissions(input: unknown): Record<ApiResource, ResourcePermission> {
  const parsed = apiPermissionsSchema.safeParse(input ?? {});
  const base = emptyPermissions();
  if (!parsed.success) return base;
  for (const r of API_RESOURCES) {
    const p = parsed.data[r.id];
    if (p) base[r.id] = { read: p.read || p.write || p.admin, write: p.write || p.admin, admin: p.admin };
  }
  return base;
}
export function presetPermissions(preset: 'read' | 'write' | 'full'): Record<ApiResource, ResourcePermission> {
  const base = emptyPermissions();
  for (const r of API_RESOURCES) {
    if (r.id === 'tokens' && preset !== 'full') continue;
    base[r.id] = { read: true, write: preset !== 'read', admin: preset === 'full' };
  }
  return base;
}
export function hasPermission(perms: ApiPermissions, resource: ApiResource, action: ApiAction): boolean {
  const p = normalisePermissions(perms)[resource];
  return action === 'read' ? p.read : action === 'write' ? p.write : p.admin;
}

const RESOURCE_PREFIXES: [string, ApiResource][] = [
  ['/api/tokens', 'tokens'], ['/api/agent-guide', 'overview'],
  ['/api/bills', 'bills'], ['/api/cashflow', 'overview'], ['/api/credit', 'credit'],
  ['/api/categories', 'spending'], ['/api/category-rules', 'spending'], ['/api/transactions', 'spending'],
  ['/api/imports', 'spending'], ['/api/import-presets', 'spending'], ['/api/budgets', 'spending'], ['/api/export/transactions', 'spending'],
  ['/api/clients', 'income'], ['/api/invoices', 'income'], ['/api/business-expenses', 'income'],
  ['/api/tax-payments', 'income'], ['/api/payroll', 'income'], ['/api/income', 'income'],
  ['/api/goals', 'planning'], ['/api/forecast', 'planning'],
  ['/api/reports', 'reports'], ['/api/reference-rates', 'reference'],
  ['/api/settings', 'settings'], ['/api/notifications', 'settings'],
  ['/api/audit', 'data'], ['/api/export', 'data'], ['/api/backup', 'data'],
  ['/api/attention', 'overview'], ['/api/me', 'overview'], ['/api/net-worth', 'overview'], ['/api/isa', 'overview'],
  ['/api/interest', 'overview'], ['/api/psa', 'overview'],
];
export function resourceForPath(path: string): ApiResource {
  const clean = path.split('?')[0]!;
  for (const [prefix, resource] of RESOURCE_PREFIXES) if (clean === prefix || clean.startsWith(prefix + '/') || clean.startsWith(prefix + '.')) return resource;
  return 'accounts';
}
export function actionForEndpoint(method: string, path: string): ApiAction {
  const m = method.toUpperCase();
  if (path.startsWith('/api/tokens') && m !== 'GET') return 'admin';
  if (path === '/api/backup/restore' || path === '/api/backup/restore/preview' || path === '/api/notifications/test' || path === '/api/notifications/push/test') return 'admin';
  if (m === 'GET' || m === 'HEAD') {
    if (path === '/api/backup' || path.startsWith('/api/export/') || path === '/api/audit' || path === '/api/settings') return 'admin';
    return 'read';
  }
  if (m === 'DELETE') return 'admin';
  return 'write';
}
export type ApiEndpoint = { method: string; path: string; resource: ApiResource; action: ApiAction };
const ENDPOINT_TUPLES: [string, string][] = [
  ['GET', '/api/accounts'],
  ['POST', '/api/accounts'],
  ['GET', '/api/accounts/overview'],
  ['DELETE', '/api/accounts/:id'],
  ['GET', '/api/accounts/:id'],
  ['PATCH', '/api/accounts/:id'],
  ['POST', '/api/accounts/:id/balance'],
  ['PUT', '/api/accounts/:id/penny-challenge'],
  ['POST', '/api/accounts/:id/penny-challenge/withdrawals'],
  ['POST', '/api/accounts/:id/rollover'],
  ['GET', '/api/activity'],
  ['GET', '/api/audit'],
  ['GET', '/api/backup'],
  ['POST', '/api/backup/restore'],
  ['POST', '/api/backup/restore/preview'],
  ['POST', '/api/balances/bulk'],
  ['GET', '/api/balances/history'],
  ['GET', '/api/bills'],
  ['POST', '/api/bills'],
  ['GET', '/api/bills/list'],
  ['GET', '/api/bills/occurrences'],
  ['GET', '/api/bills/occurrences/duplicates'],
  ['POST', '/api/bills/occurrences/duplicates/resolve'],
  ['POST', '/api/bills/occurrences/pay/bulk'],
  ['GET', '/api/bills/:id'],
  ['PATCH', '/api/bills/:id'],
  ['PATCH', '/api/bills/:id/metadata'],
  ['GET', '/api/bills/:id/revisions'],
  ['DELETE', '/api/bills/:id/revisions/:revisionId'],
  ['POST', '/api/bills/:id/archive'],
  ['PUT', '/api/bills/:id/manage'],
  ['POST', '/api/bills/:id/quick'],
  ['PUT', '/api/bills/:id/reminders'],
  ['POST', '/api/bills/:id/template'],
  ['PUT', '/api/bills/:id/template'],
  ['DELETE', '/api/bills/allocations/:id'],
  ['PUT', '/api/bills/attention'],
  ['POST', '/api/bills/bulk'],
  ['POST', '/api/bills/collection-days'],
  ['POST', '/api/bills/matches'],
  ['POST', '/api/bills/merge-evidence'],
  ['PUT', '/api/bills/occurrences/:id'],
  ['POST', '/api/bills/occurrences/:id/pay'],
  ['POST', '/api/bills/reconcile'],
  ['GET', '/api/cashflow/upcoming'],
  ['GET', '/api/budgets'],
  ['PUT', '/api/budgets'],
  ['DELETE', '/api/budgets/:id'],
  ['POST', '/api/budgets/copy'],
  ['POST', '/api/business-expenses'],
  ['DELETE', '/api/business-expenses/:id'],
  ['PATCH', '/api/business-expenses/:id'],
  ['GET', '/api/categories'],
  ['POST', '/api/categories'],
  ['DELETE', '/api/categories/:id'],
  ['PATCH', '/api/categories/:id'],
  ['GET', '/api/category-rules'],
  ['POST', '/api/category-rules'],
  ['DELETE', '/api/category-rules/:id'],
  ['POST', '/api/checkpoints'],
  ['DELETE', '/api/checkpoints/:id'],
  ['POST', '/api/clients'],
  ['DELETE', '/api/clients/:id'],
  ['PATCH', '/api/clients/:id'],
  ['GET', '/api/contributions'],
  ['POST', '/api/contributions'],
  ['DELETE', '/api/contributions/:id'],
  ['GET', '/api/contributions/:id'],
  ['PATCH', '/api/contributions/:id'],
  ['POST', '/api/contributions/bulk'],
  ['GET', '/api/credit'],
  ['GET', '/api/credit/cards'],
  ['GET', '/api/credit/statements'],
  ['POST', '/api/credit/balances/bulk'],
  ['POST', '/api/credit/cards'],
  ['DELETE', '/api/credit/cards/:id'],
  ['PATCH', '/api/credit/cards/:id'],
  ['POST', '/api/credit/cards/:id/balance'],
  ['PUT', '/api/credit/cards/:id/planning'],
  ['POST', '/api/credit/cards/:id/restore'],
  ['POST', '/api/credit/cards/:id/statements'],
  ['DELETE', '/api/credit/entries/:id'],
  ['PATCH', '/api/credit/entries/:id'],
  ['POST', '/api/credit/entries/bulk'],
  ['POST', '/api/credit/statements'],
  ['DELETE', '/api/credit/statements/:id'],
  ['PATCH', '/api/credit/statements/:id'],
  ['POST', '/api/credit/transfers'],
  ['DELETE', '/api/credit/transfers/:id'],
  ['PATCH', '/api/credit/transfers/:id'],
  ['GET', '/api/export/csv'],
  ['GET', '/api/export/transactions.csv'],
  ['GET', '/api/forecast/settings'],
  ['PUT', '/api/forecast/settings'],
  ['GET', '/api/goals'],
  ['POST', '/api/goals'],
  ['DELETE', '/api/goals/:id'],
  ['PATCH', '/api/goals/:id'],
  ['GET', '/api/import-presets'],
  ['POST', '/api/import-presets'],
  ['GET', '/api/imports'],
  ['POST', '/api/imports'],
  ['GET', '/api/income'],
  ['POST', '/api/income/contract-payment'],
  ['GET', '/api/income/receipts'],
  ['POST', '/api/income/receipts'],
  ['GET', '/api/interest'],
  ['POST', '/api/invoices'],
  ['PATCH', '/api/invoices/:id'],
  ['POST', '/api/invoices/:id/paid'],
  ['GET', '/api/isa/allowance'],
  ['GET', '/api/attention'],
  ['GET', '/api/me'],
  ['GET', '/api/net-worth/history'],
  ['POST', '/api/notifications/test'],
  ['GET', '/api/notifications/push'],
  ['POST', '/api/notifications/push/subscriptions'],
  ['DELETE', '/api/notifications/push/subscriptions'],
  ['POST', '/api/notifications/push/test'],
  ['DELETE', '/api/payroll/payments/:id'],
  ['PATCH', '/api/payroll/payments/:id'],
  ['POST', '/api/payroll/payments/bulk'],
  ['POST', '/api/payroll/sources'],
  ['DELETE', '/api/payroll/sources/:id'],
  ['PATCH', '/api/payroll/sources/:id'],
  ['POST', '/api/payroll/sources/:id/restore'],
  ['POST', '/api/penny-challenges/catch-up'],
  ['GET', '/api/providers'],
  ['POST', '/api/providers'],
  ['DELETE', '/api/providers/:id'],
  ['GET', '/api/providers/:id'],
  ['PATCH', '/api/providers/:id'],
  ['GET', '/api/psa'],
  ['GET', '/api/rates'],
  ['POST', '/api/rates'],
  ['DELETE', '/api/rates/:id'],
  ['GET', '/api/rates/:id'],
  ['PATCH', '/api/rates/:id'],
  ['GET', '/api/reference-rates'],
  ['POST', '/api/reference-rates'],
  ['DELETE', '/api/reference-rates/:id'],
  ['POST', '/api/reference-rates/refresh'],
  ['POST', '/api/reference-rates/refresh-cpi'],
  ['GET', '/api/reports/:taxYear'],
  ['GET', '/api/settings'],
  ['PATCH', '/api/settings'],
  ['POST', '/api/sync/status/bulk'],
  ['POST', '/api/tax-payments'],
  ['DELETE', '/api/tax-payments/:id'],
  ['GET', '/api/transactions'],
  ['POST', '/api/transactions/bulk'],
  ['DELETE', '/api/transactions/:id'],
  ['PATCH', '/api/transactions/:id'],
  ['POST', '/api/transfers'],
  ['DELETE', '/api/transfers/:id'],
  ['PATCH', '/api/transfers/:id'],
  ['GET', '/api/tokens'],
  ['POST', '/api/tokens'],
  ['PATCH', '/api/tokens/:id'],
  ['DELETE', '/api/tokens/:id'],
  ['POST', '/api/tokens/:id/reveal'],
  ['POST', '/api/tokens/:id/rotate'],
  ['GET', '/api/agent-guide']
];
export const API_ENDPOINTS: ApiEndpoint[] = ENDPOINT_TUPLES.map(([method, path]) => ({ method, path, resource: resourceForPath(path), action: actionForEndpoint(method, path) }));
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function endpointSpecificity(path: string): number {
  const parts = path.split('/').filter(Boolean);
  const staticCount = parts.filter((part) => !part.startsWith(':')).length;
  return staticCount * 100 - parts.length;
}
const SORTED_API_ENDPOINTS: ApiEndpoint[] = [...API_ENDPOINTS].sort((a, b) => endpointSpecificity(b.path) - endpointSpecificity(a.path));
const ENDPOINT_MATCHERS = SORTED_API_ENDPOINTS.map((endpoint) => ({
  endpoint,
  pattern: new RegExp('^' + escapeRegex(endpoint.path).replace(/:[^/]+/g, '[^/]+') + '$'),
}));
export function matchEndpoint(method: string, path: string): ApiEndpoint | null {
  const clean = path.split('?')[0]!.replace(/\/$/, '') || '/';
  const upper = method.toUpperCase();
  return ENDPOINT_MATCHERS.find((m) => m.endpoint.method === upper && m.pattern.test(clean))?.endpoint ?? null;
}

export const apiTokenSummarySchema = z.object({
  id: z.string(), name: z.string(), prefix: z.string(),
  permissions: z.record(z.string(), resourcePermissionSchema),
  expiresAt: z.string().nullable(), lastUsedAt: z.string().nullable(),
  revokedAt: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(),
});
export type ApiTokenSummary = z.infer<typeof apiTokenSummarySchema>;
export const apiTokenCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  permissions: apiPermissionsSchema,
  expiresAt: z.string().datetime().nullable().optional(),
});
export const apiTokenUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  permissions: apiPermissionsSchema.optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});
export const apiTokenListSchema = z.object({ tokens: apiTokenSummarySchema.array() });
export const apiTokenCreatedSchema = z.object({ token: apiTokenSummarySchema, plaintext: z.string() });
export const apiTokenRevealSchema = z.object({ plaintext: z.string() });
