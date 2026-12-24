import { API_ENDPOINTS, API_RESOURCES, hasPermission, matchEndpoint, normalisePermissions } from '@finance/shared';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';

export const AGENT_GUIDE = `# Finance agent guide

Base URL: https://finance.humza.website
MCP endpoint: POST /api/mcp (JSON-RPC 2.0, streamable-HTTP style single responses)
Auth: Authorization: Bearer fin_live_… (create/copy tokens in Settings → API tokens)

Tools:
- finance_whoami — the token owner, token name and its exact permissions.
- finance_list_endpoints {resource?} — every endpoint this token may call, with the permission each needs. ${API_ENDPOINTS.length} endpoints across ${API_RESOURCES.length} resources.
- finance_call_endpoint {method, path, query?, body?, idempotencyKey?, dryRun?, confirm?} — call any listed endpoint. Path may include ids, e.g. /api/bills. Money is integer pence; dates are Europe/London YYYY-MM-DD. Pass dryRun: true to preview without mutating; destructive calls (DELETE, /api/backup/restore, confirm=true) require confirm: true. Pass idempotencyKey (<=200 chars) to safely retry writes.
- finance_batch_call {calls, dryRun?, confirm?} — execute up to 10 calls with explicit per-item results.
- finance_agent_guide — this guide.

Permissions are per resource (overview, accounts, bills, credit, spending, income, planning, reports, reference, settings, data, tokens) at read / write / admin. Most GETs need read, creates/updates need write; DELETE, backup/export/audit/settings reads, backup restore, test emails and token management need admin. Token creation, edits, reveals, rotations and revocations require a signed-in browser session (even tokens:admin Bearer tokens cannot manage tokens). A 403 names the missing resource and action; ask the owner to tick it in Settings → API tokens rather than retrying.

Useful starting points: GET /api/bills (payments/subscriptions with occurrences), GET /api/accounts/overview, GET /api/transactions, GET /api/credit, GET /api/income, GET /api/goals, GET /api/net-worth/history.
The same Bearer token also works directly against every /api/* endpoint above.
`;

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const;
const DEFAULT_MAX_CHARS = 60_000;
const HARD_MAX_CHARS = 120_000;
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const IDEMPOTENCY_MAX_ENTRIES = 500;

type IdempotencyEntry = {
  fingerprint: string;
  expiresAt: number;
  payload: unknown;
  isError: boolean;
};

const idempotencyStore = new Map<string, IdempotencyEntry>();

function pruneIdempotency(now: number) {
  for (const [k, v] of idempotencyStore) {
    if (v.expiresAt <= now) idempotencyStore.delete(k);
  }
  while (idempotencyStore.size >= IDEMPOTENCY_MAX_ENTRIES) {
    const oldest = idempotencyStore.keys().next().value;
    if (!oldest) break;
    idempotencyStore.delete(oldest);
  }
}

export function isDestructiveMcpCall(method: string, path: string, query: URLSearchParams): boolean {
  if (method === 'DELETE') return true;
  if (path === '/api/backup/restore') return true;
  if (query.get('confirm') === 'true') return true;
  return false;
}

const DOMAIN_TOOL_MAP = [
  {
    name: 'finance_get_overview',
    description: 'Return active accounts, latest balances, staleness flags and savings totals.',
    resource: 'overview',
    action: 'read' as const,
    method: 'GET' as const,
    path: '/api/accounts/overview',
    inputSchema: { type: 'object', properties: { include: { type: 'string', enum: ['active', 'matured'], description: 'Include matured history when set to matured' } }, additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'integer' }, ok: { type: 'boolean' }, body: { type: 'object' } }, required: ['status', 'ok', 'body'] },
  },
  {
    name: 'finance_get_net_worth',
    description: 'Return net worth history (integer pence) across accounts and credit cards.',
    resource: 'overview',
    action: 'read' as const,
    method: 'GET' as const,
    path: '/api/net-worth/history',
    inputSchema: { type: 'object', properties: { months: { type: 'integer', minimum: 1, maximum: 120, description: 'Number of months to return' } }, additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'integer' }, ok: { type: 'boolean' }, body: { type: 'object' } }, required: ['status', 'ok', 'body'] },
  },
  {
    name: 'finance_list_bills',
    description: 'List bills and subscriptions with schedules and occurrences (integer pence, Europe/London dates).',
    resource: 'bills',
    action: 'read' as const,
    method: 'GET' as const,
    path: '/api/bills',
    inputSchema: { type: 'object', properties: { includeArchived: { type: 'boolean' } }, additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'integer' }, ok: { type: 'boolean' }, body: { type: 'object' } }, required: ['status', 'ok', 'body'] },
  },
  {
    name: 'finance_list_transactions',
    description: 'List spending transactions with cursor pagination (negative integer pence is money out).',
    resource: 'spending',
    action: 'read' as const,
    method: 'GET' as const,
    path: '/api/transactions',
    inputSchema: { type: 'object', properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' }, limit: { type: 'integer', minimum: 1, maximum: 500 }, cursor: { type: 'string' } }, additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'integer' }, ok: { type: 'boolean' }, body: { type: 'object' } }, required: ['status', 'ok', 'body'] },
  },
  {
    name: 'finance_get_credit',
    description: 'Return credit cards, statements, balances and repayment plans (positive debt in integer pence).',
    resource: 'credit',
    action: 'read' as const,
    method: 'GET' as const,
    path: '/api/credit',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'integer' }, ok: { type: 'boolean' }, body: { type: 'object' } }, required: ['status', 'ok', 'body'] },
  },
  {
    name: 'finance_get_income',
    description: 'Return freelance income, clients, invoices, expenses and tax payments.',
    resource: 'income',
    action: 'read' as const,
    method: 'GET' as const,
    path: '/api/income',
    inputSchema: { type: 'object', properties: { taxYear: { type: 'string', description: 'e.g. 2026-27' } }, additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'integer' }, ok: { type: 'boolean' }, body: { type: 'object' } }, required: ['status', 'ok', 'body'] },
  },
  {
    name: 'finance_list_goals',
    description: 'List savings goals and their linked account progress (integer pence).',
    resource: 'planning',
    action: 'read' as const,
    method: 'GET' as const,
    path: '/api/goals',
    inputSchema: { type: 'object', properties: { includeArchived: { type: 'boolean' } }, additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'integer' }, ok: { type: 'boolean' }, body: { type: 'object' } }, required: ['status', 'ok', 'body'] },
  },
  {
    name: 'finance_get_isa_allowance',
    description: 'Return UK ISA allowance usage for a tax year (starts 6 April).',
    resource: 'overview',
    action: 'read' as const,
    method: 'GET' as const,
    path: '/api/isa/allowance',
    inputSchema: { type: 'object', properties: { taxYear: { type: 'string', description: 'e.g. 2026-27' } }, additionalProperties: false },
    outputSchema: { type: 'object', properties: { status: { type: 'integer' }, ok: { type: 'boolean' }, body: { type: 'object' } }, required: ['status', 'ok', 'body'] },
  },
] as const;

const DOMAIN_TOOL_BY_NAME = new Map<string, (typeof DOMAIN_TOOL_MAP)[number]>(
  DOMAIN_TOOL_MAP.map((tool) => [tool.name, tool]),
);

const TOOLS = [
  { name: 'finance_whoami', description: 'Token owner, token name and exact per-resource permissions.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'finance_list_endpoints', description: 'Every Finance endpoint this token may call, grouped by resource, with required permission.', inputSchema: { type: 'object', properties: { resource: { type: 'string', description: 'Optional resource id filter, e.g. bills' }, limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Page size (default 100)' }, offset: { type: 'integer', minimum: 0, description: 'Pagination offset (default 0)' } }, additionalProperties: false } },
  { name: 'finance_call_endpoint', description: 'Call a Finance API endpoint (see finance_list_endpoints). Money is integer pence. Supports dryRun, confirm (required for destructive calls), and idempotencyKey.', inputSchema: { type: 'object', properties: { method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }, path: { type: 'string', description: 'e.g. /api/bills' }, query: { type: 'object', additionalProperties: { type: ['string', 'number', 'boolean'] } }, body: { type: 'object' }, idempotencyKey: { type: 'string', minLength: 1, maxLength: 200, description: 'Optional client key for safe write retries (scoped per user and token)' }, dryRun: { type: 'boolean', description: 'Validate path, permissions and destructive guard without executing the request' }, confirm: { type: 'boolean', description: 'Required true for destructive calls (DELETE, /api/backup/restore, confirm=true)' }, maxChars: { type: 'integer', minimum: 1000, maximum: HARD_MAX_CHARS, description: 'Optional response truncation limit (default 60000)' } }, required: ['method', 'path'], additionalProperties: false } },
  { name: 'finance_batch_call', description: 'Execute up to 10 Finance API calls with explicit per-item partial-failure results. Supports dryRun and confirm for destructive items.', inputSchema: { type: 'object', properties: { dryRun: { type: 'boolean', description: 'Preview all items without executing them' }, confirm: { type: 'boolean', description: 'Allow destructive items in this batch' }, calls: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'object', properties: { method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }, path: { type: 'string' }, query: { type: 'object', additionalProperties: { type: ['string', 'number', 'boolean'] } }, body: { type: 'object' }, idempotencyKey: { type: 'string', minLength: 1, maxLength: 200 }, confirm: { type: 'boolean' } }, required: ['method', 'path'], additionalProperties: false } } }, required: ['calls'], additionalProperties: false } },
  { name: 'finance_agent_guide', description: 'How to use Finance MCP, permissions and starting points.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  ...DOMAIN_TOOL_MAP.map(({ name, description, inputSchema, outputSchema }) => ({ name, description, inputSchema, outputSchema })),
];

function textResult(value: unknown, isError = false) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], structuredContent: typeof value === 'object' && value !== null ? value : undefined, isError };
}

const MCP_PROMPTS = [
  {
    name: 'monthly-review',
    description: 'Review net worth, spending, bills, credit cards and savings interest for the current month.',
    arguments: [{ name: 'month', description: 'Optional YYYY-MM (defaults to current Europe/London month)', required: false }],
  },
  {
    name: 'payments-due-this-week',
    description: 'List upcoming bills, subscriptions and credit-card due dates over the next 7 days.',
    arguments: [],
  },
  {
    name: 'stale-balance-sweep',
    description: 'Find accounts with stale or missing statement balances so they can be updated together.',
    arguments: [{ name: 'days', description: 'Staleness threshold in days (default 30)', required: false }],
  },
] as const;

function buildPromptMessages(name: string, args: Record<string, unknown>) {
  if (name === 'monthly-review') {
    const month = typeof args.month === 'string' && args.month ? args.month : 'the current Europe/London month';
    return [{ role: 'user', content: { type: 'text', text: `Run a monthly Finance review for ${month}. Call GET /api/accounts/overview, GET /api/net-worth/history, GET /api/bills, GET /api/credit, and GET /api/transactions. Summarise net worth, cashflow, credit balances, upcoming commitments and anomalies. Quote exact figures in GBP from integer pence and note any missing/stale balances.` } }];
  }
  if (name === 'payments-due-this-week') {
    return [{ role: 'user', content: { type: 'text', text: 'Call GET /api/bills and GET /api/credit. List every bill, subscription and credit-card payment due or overdue in the next 7 Europe/London days, with funding source, amount (integer pence converted to GBP), and whether it is confirmed or estimated.' } }];
  }
  if (name === 'stale-balance-sweep') {
    const days = typeof args.days === 'string' || typeof args.days === 'number' ? String(args.days) : '30';
    return [{ role: 'user', content: { type: 'text', text: `Call GET /api/accounts/overview. Identify every active account whose balance is missing or older than ${days} days, sorted oldest-first, so the owner can refresh them via Quick update.` } }];
  }
  return null;
}

export function registerMcpRoutes(app: Hono<ApiEnv>) {
  app.get('/api/agent-guide', (c) => {
    if (c.req.query('format') === 'json') {
      return c.json({
        version: '1.0.0',
        baseUrl: 'https://finance.humza.website',
        mcpEndpoint: '/api/mcp',
        protocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
        invariants: { money: 'integer_pence', rates: 'integer_basis_points', timezone: 'Europe/London' },
        errorCodes: ['BAD_REQUEST', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'INTERNAL_ERROR'],
        resources: API_RESOURCES,
        endpoints: API_ENDPOINTS,
        prompts: MCP_PROMPTS,
      });
    }
    return c.text(AGENT_GUIDE, 200, { 'Content-Type': 'text/markdown; charset=utf-8' });
  });
  app.post('/api/mcp', async (c) => {
    const rpc = (await c.req.json().catch(() => null)) as { jsonrpc?: unknown; id?: unknown; method?: string; params?: Record<string, unknown> } | null;
    if (!rpc || typeof rpc.method !== 'string') return c.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
    if (rpc.jsonrpc !== undefined && rpc.jsonrpc !== '2.0') {
      return c.json({ jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32600, message: 'Invalid Request' } }, 400);
    }
    const isNotification = rpc.id === undefined;
    const reply = (result: unknown) => c.json({ jsonrpc: '2.0', id: rpc.id ?? null, result });
    if (rpc.method === 'initialize') {
      const requested = typeof rpc.params?.protocolVersion === 'string' ? rpc.params.protocolVersion : '';
      const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0];
      return reply({ protocolVersion, capabilities: { tools: {}, prompts: {} }, serverInfo: { name: 'finance', version: '1.0.0' }, instructions: AGENT_GUIDE });
    }
    if (rpc.method === 'notifications/initialized' || rpc.method.startsWith('notifications/')) {
      return isNotification ? c.body(null, 202) : reply({});
    }
    if (rpc.method === 'ping') return reply({});
    if (rpc.method === 'prompts/list') return reply({ prompts: MCP_PROMPTS });
    if (rpc.method === 'prompts/get') {
      const promptName = typeof rpc.params?.name === 'string' ? rpc.params.name : '';
      const promptArgs = (rpc.params?.arguments ?? {}) as Record<string, unknown>;
      const messages = buildPromptMessages(promptName, promptArgs);
      if (!messages) return c.json({ jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32602, message: `Unknown prompt: ${promptName}` } });
      return reply({ description: MCP_PROMPTS.find((p) => p.name === promptName)?.description, messages });
    }
    if (rpc.method === 'tools/list') return reply({ tools: TOOLS });
    if (rpc.method !== 'tools/call') return c.json({ jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32601, message: `Method not found: ${rpc.method}` } });
    const name = rpc.params?.name as string;
    const args = (rpc.params?.arguments ?? {}) as Record<string, unknown>;
    const token = c.get('apiToken');
    const permissions = normalisePermissions(token?.permissions ?? {});
    try {
      if (name === 'finance_agent_guide') return reply(textResult(AGENT_GUIDE));
      if (name === 'finance_whoami') return reply(textResult({ user: c.get('user'), token: token ? { id: token.id, name: token.name } : null, permissions }));
      if (name === 'finance_list_endpoints') {
        const resource = typeof args.resource === 'string' ? args.resource : null;
        const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 200);
        const offset = Math.max(Number(args.offset) || 0, 0);
        const all = API_ENDPOINTS.filter((e) => (!resource || e.resource === resource) && hasPermission(permissions, e.resource, e.action));
        const endpoints = all.slice(offset, offset + limit);
        return reply(textResult({ count: endpoints.length, total: all.length, offset, limit, hasMore: offset + endpoints.length < all.length, totalEndpoints: API_ENDPOINTS.length, resources: API_RESOURCES, endpoints }));
      }
      if (name === 'finance_call_endpoint') {
        const method = String(args.method ?? 'GET').toUpperCase();
        const path = String(args.path ?? '');
        if (!path.startsWith('/api/') || path.startsWith('/api/mcp') || path.startsWith('/api/auth')) return reply(textResult({ error: 'Path must be a Finance /api/* endpoint (not /api/mcp or /api/auth).' }, true));
        const endpoint = matchEndpoint(method, path);
        if (!endpoint) return reply(textResult({ error: `Unknown endpoint ${method} ${path}. Call finance_list_endpoints.` }, true));
        if (!hasPermission(permissions, endpoint.resource, endpoint.action)) {
          return reply(textResult({ error: `Token lacks ${endpoint.action} permission for ${endpoint.resource}. Ask the owner to enable it in Settings → API tokens.`, resource: endpoint.resource, action: endpoint.action }, true));
        }
        const maxChars = Math.min(Math.max(Number(args.maxChars) || DEFAULT_MAX_CHARS, 1000), HARD_MAX_CHARS);
        const query = new URLSearchParams();
        if (args.query && typeof args.query === 'object') for (const [k, v] of Object.entries(args.query as Record<string, unknown>)) query.set(k, String(v));
        const destructive = isDestructiveMcpCall(method, path, query);
        const dryRun = args.dryRun === true;
        const confirmed = args.confirm === true;
        const idempotencyKey = typeof args.idempotencyKey === 'string' && args.idempotencyKey.trim().length > 0 && args.idempotencyKey.length <= 200
          ? args.idempotencyKey.trim()
          : undefined;
        if (dryRun) {
          return reply(textResult({
            dryRun: true,
            wouldExecute: true,
            method,
            path,
            query: Object.fromEntries(query.entries()),
            destructive,
            confirmRequired: destructive,
            confirmed,
            requiredPermission: { resource: endpoint.resource, action: endpoint.action },
          }));
        }
        if (destructive && !confirmed) {
          return reply(textResult({
            ok: false,
            error: 'CONFIRM_REQUIRED',
            message: 'Destructive MCP call requires confirm: true (or pass dryRun: true to preview).',
            method,
            path,
          }, true));
        }
        const scopedKey = idempotencyKey
          ? `${c.get('user').id}:${token?.id ?? 'session'}:${idempotencyKey}`
          : undefined;
        const fingerprint = JSON.stringify({ method, path, query: [...query.entries()].sort(), body: args.body ?? null });
        if (scopedKey) {
          const now = Date.now();
          pruneIdempotency(now);
          const existing = idempotencyStore.get(scopedKey);
          if (existing && existing.expiresAt > now) {
            if (existing.fingerprint !== fingerprint) {
              return reply(textResult({
                ok: false,
                status: 409,
                error: 'IDEMPOTENCY_CONFLICT',
                message: 'That idempotencyKey was already used with a different request.',
              }, true));
            }
            const replayed = typeof existing.payload === 'object' && existing.payload !== null
              ? { ...existing.payload, replayed: true }
              : existing.payload;
            return reply(textResult(replayed, existing.isError));
          }
        }
        const url = `https://finance.humza.website${path}${query.size ? `?${query}` : ''}`;
        const headers = new Headers(c.req.raw.headers);
        headers.set('content-type', 'application/json');
        headers.delete('cookie');
        headers.delete('content-length');
        if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);
        const response = await app.request(url, {
          method, headers,
          body: method === 'GET' || method === 'DELETE' ? null : JSON.stringify(args.body ?? {}),
        }, c.env);
        const raw = await response.text();
        if (raw.length > maxChars) {
          const payload = {
            status: response.status,
            ok: response.ok,
            truncated: true,
            totalChars: raw.length,
            returnedChars: maxChars,
            note: 'Response truncated to stay within MCP output limits. Narrow the query or use pagination/filters.',
            bodyPreview: raw.slice(0, maxChars),
          };
          if (scopedKey) {
            pruneIdempotency(Date.now());
            idempotencyStore.set(scopedKey, { fingerprint, expiresAt: Date.now() + IDEMPOTENCY_TTL_MS, payload, isError: !response.ok });
          }
          return reply(textResult(payload, !response.ok));
        }
        let parsed: unknown = raw;
        try { parsed = JSON.parse(raw); } catch { /* CSV/text stays text */ }
        const payload = { status: response.status, ok: response.ok, body: parsed };
        if (scopedKey) {
          pruneIdempotency(Date.now());
          idempotencyStore.set(scopedKey, { fingerprint, expiresAt: Date.now() + IDEMPOTENCY_TTL_MS, payload, isError: !response.ok });
        }
        return reply(textResult(payload, !response.ok));
      }
      if (name === 'finance_batch_call') {
        const calls = Array.isArray(args.calls) ? args.calls.slice(0, 10) : [];
        if (calls.length === 0) return reply(textResult({ error: 'calls must be a non-empty array (max 10).' }, true));
        const batchDryRun = args.dryRun === true;
        const batchConfirm = args.confirm === true;
        const results: { index: number; method: string; path: string; ok: boolean; status: number; body: unknown; dryRun?: boolean; destructive?: boolean }[] = [];
        let succeeded = 0;
        let failed = 0;
        for (let i = 0; i < calls.length; i += 1) {
          const item = (calls[i] ?? {}) as Record<string, unknown>;
          const method = String(item.method ?? 'GET').toUpperCase();
          const path = String(item.path ?? '');
          if (!path.startsWith('/api/') || path.startsWith('/api/mcp') || path.startsWith('/api/auth')) {
            results.push({ index: i, method, path, ok: false, status: 400, body: { error: 'Invalid path' } });
            failed += 1;
            continue;
          }
          const endpoint = matchEndpoint(method, path);
          if (!endpoint) {
            results.push({ index: i, method, path, ok: false, status: 404, body: { error: 'Unknown endpoint' } });
            failed += 1;
            continue;
          }
          if (!hasPermission(permissions, endpoint.resource, endpoint.action)) {
            results.push({ index: i, method, path, ok: false, status: 403, body: { error: `Token lacks ${endpoint.action} permission for ${endpoint.resource}.` } });
            failed += 1;
            continue;
          }
          const query = new URLSearchParams();
          if (item.query && typeof item.query === 'object') for (const [k, v] of Object.entries(item.query as Record<string, unknown>)) query.set(k, String(v));
          const destructive = isDestructiveMcpCall(method, path, query);
          if (batchDryRun) {
            results.push({ index: i, method, path, ok: true, status: 200, dryRun: true, destructive, body: { wouldExecute: true, requiredPermission: { resource: endpoint.resource, action: endpoint.action } } });
            succeeded += 1;
            continue;
          }
          if (destructive && !(item.confirm === true || batchConfirm)) {
            results.push({ index: i, method, path, ok: false, status: 400, destructive: true, body: { error: 'CONFIRM_REQUIRED', message: 'Destructive batch item requires confirm: true.' } });
            failed += 1;
            continue;
          }
          const url = `https://finance.humza.website${path}${query.size ? `?${query}` : ''}`;
          const headers = new Headers(c.req.raw.headers);
          headers.set('content-type', 'application/json');
          headers.delete('cookie');
          headers.delete('content-length');
          const res = await app.request(url, { method, headers, body: method === 'GET' || method === 'DELETE' ? null : JSON.stringify(item.body ?? {}) }, c.env);
          const raw = await res.text();
          let parsed: unknown = raw;
          try { parsed = JSON.parse(raw); } catch { /* text stays text */ }
          results.push({ index: i, method, path, ok: res.ok, status: res.status, body: parsed });
          if (res.ok) succeeded += 1; else failed += 1;
        }
        return reply(textResult({ dryRun: batchDryRun, succeeded, failed, total: results.length, results }, failed > 0 && succeeded === 0));
      }
      const domainTool = DOMAIN_TOOL_BY_NAME.get(name);
      if (domainTool) {
        if (!hasPermission(permissions, domainTool.resource, domainTool.action)) {
          return reply(textResult({ error: `Token lacks ${domainTool.action} permission for ${domainTool.resource}. Ask the owner to enable it in Settings → API tokens.`, resource: domainTool.resource, action: domainTool.action }, true));
        }
        const query = new URLSearchParams();
        for (const [k, v] of Object.entries(args)) {
          if (v !== undefined && v !== null) query.set(k, String(v));
        }
        const url = `https://finance.humza.website${domainTool.path}${query.size ? `?${query}` : ''}`;
        const headers = new Headers(c.req.raw.headers);
        headers.set('content-type', 'application/json');
        headers.delete('cookie');
        headers.delete('content-length');
        const response = await app.request(url, { method: domainTool.method, headers }, c.env);
        const raw = await response.text();
        let parsed: unknown = raw;
        try { parsed = JSON.parse(raw); } catch { /* text stays text */ }
        return reply(textResult({ status: response.status, ok: response.ok, body: parsed }, !response.ok));
      }
      return reply(textResult({ error: `Unknown tool ${name}` }, true));
    } catch {
      return c.json({ jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32603, message: 'Internal error' } }, 500);
    }
  });
}
