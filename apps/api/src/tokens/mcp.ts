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
- finance_call_endpoint {method, path, query?, body?} — call any listed endpoint. Path may include ids, e.g. /api/bills. Money is integer pence; dates are Europe/London YYYY-MM-DD.
- finance_agent_guide — this guide.

Permissions are per resource (overview, accounts, bills, credit, spending, income, planning, reports, reference, settings, data, tokens) at read / write / admin. Most GETs need read, creates/updates need write; DELETE, backup/export/audit/settings reads, backup restore, test emails and token management need admin. Token creation, edits, reveals, rotations and revocations require a signed-in browser session (even tokens:admin Bearer tokens cannot manage tokens). A 403 names the missing resource and action; ask the owner to tick it in Settings → API tokens rather than retrying.

Useful starting points: GET /api/bills (payments/subscriptions with occurrences), GET /api/accounts/overview, GET /api/transactions, GET /api/credit, GET /api/income, GET /api/goals, GET /api/net-worth/history.
The same Bearer token also works directly against every /api/* endpoint above.
`;

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const;
const DEFAULT_MAX_CHARS = 60_000;
const HARD_MAX_CHARS = 120_000;

const TOOLS = [
  { name: 'finance_whoami', description: 'Token owner, token name and exact per-resource permissions.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'finance_list_endpoints', description: 'Every Finance endpoint this token may call, grouped by resource, with required permission.', inputSchema: { type: 'object', properties: { resource: { type: 'string', description: 'Optional resource id filter, e.g. bills' }, limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Page size (default 100)' }, offset: { type: 'integer', minimum: 0, description: 'Pagination offset (default 0)' } }, additionalProperties: false } },
  { name: 'finance_call_endpoint', description: 'Call a Finance API endpoint (see finance_list_endpoints). Money is integer pence.', inputSchema: { type: 'object', properties: { method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }, path: { type: 'string', description: 'e.g. /api/bills' }, query: { type: 'object', additionalProperties: { type: ['string', 'number', 'boolean'] } }, body: { type: 'object' }, maxChars: { type: 'integer', minimum: 1000, maximum: HARD_MAX_CHARS, description: 'Optional response truncation limit (default 60000)' } }, required: ['method', 'path'], additionalProperties: false } },
  { name: 'finance_agent_guide', description: 'How to use Finance MCP, permissions and starting points.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
];

function textResult(value: unknown, isError = false) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], structuredContent: typeof value === 'object' && value !== null ? value : undefined, isError };
}

export function registerMcpRoutes(app: Hono<ApiEnv>) {
  app.get('/api/agent-guide', (c) => c.text(AGENT_GUIDE, 200, { 'Content-Type': 'text/markdown; charset=utf-8' }));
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
      return reply({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'finance', version: '1.0.0' }, instructions: AGENT_GUIDE });
    }
    if (rpc.method === 'notifications/initialized' || rpc.method.startsWith('notifications/')) {
      return isNotification ? c.body(null, 202) : reply({});
    }
    if (rpc.method === 'ping') return reply({});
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
        const url = `https://finance.humza.website${path}${query.size ? `?${query}` : ''}`;
        const headers = new Headers(c.req.raw.headers);
        headers.set('content-type', 'application/json');
        headers.delete('cookie');
        headers.delete('content-length');
        const response = await app.request(url, {
          method, headers,
          body: method === 'GET' || method === 'DELETE' ? null : JSON.stringify(args.body ?? {}),
        }, c.env);
        const raw = await response.text();
        if (raw.length > maxChars) {
          return reply(textResult({
            status: response.status,
            ok: response.ok,
            truncated: true,
            totalChars: raw.length,
            returnedChars: maxChars,
            note: 'Response truncated to stay within MCP output limits. Narrow the query or use pagination/filters.',
            bodyPreview: raw.slice(0, maxChars),
          }, !response.ok));
        }
        let parsed: unknown = raw;
        try { parsed = JSON.parse(raw); } catch { /* CSV/text stays text */ }
        return reply(textResult({ status: response.status, ok: response.ok, body: parsed }, !response.ok));
      }
      return reply(textResult({ error: `Unknown tool ${name}` }, true));
    } catch {
      return c.json({ jsonrpc: '2.0', id: rpc.id ?? null, error: { code: -32603, message: 'Internal error' } }, 500);
    }
  });
}
