import { PGlite } from '@electric-sql/pglite';
import { schema, setRlsContext, type FinanceAuthDb, type RlsContext } from '@finance/db';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import { createApp } from '../app';
import type { LoginEmail } from '../auth/email';
import { memoryRateLimitStore } from '../auth/rate-limit';

const origin = 'http://127.0.0.1:8787';
const secret = 'mcp-domain-secret-at-least-32-characters-long';
const client = new PGlite();
const db = drizzle(client, { schema });
const sent: LoginEmail[] = [];
const app = createApp(() => ({
  openDb: () => ({ db: db as unknown as FinanceAuthDb, setContext: (ctx: RlsContext) => setRlsContext(db, ctx) }),
  secret,
  resendApiKey: 're_test',
  webOrigin: origin,
  secureCookies: false,
  rateLimit: memoryRateLimitStore(100),
  sendEmail: async (message) => { sent.push(message); },
}));

async function createToken(email: string, permissions: Record<string, { read: boolean; write: boolean; admin: boolean }>): Promise<string> {
  await app.request('/api/auth/login/request', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const signIn = await app.request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email, otp: sent.at(-1)?.otp ?? '' }),
  });
  const cookie = signIn.headers.getSetCookie().map((v) => v.split(';')[0]).find((v) => v?.includes('session_token'))!;
  const created = await app.request('/api/tokens', {
    method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'DomainAgent', permissions }),
  });
  expect(created.status).toBe(201);
  return ((await created.json()) as { plaintext: string }).plaintext;
}

async function rpc(token: string, method: string, params: Record<string, unknown> = {}) {
  const res = await app.request('/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  expect(res.status).toBe(200);
  return res.json() as Promise<{ result: Record<string, unknown> }>;
}

beforeAll(async () => {
  await client.exec(migrationSql());
  await client.exec('SET ROLE finance_app');
}, 30_000);

describe('typed MCP domain tools (PRJ-2077)', () => {
  it('exposes typed domain tools with inputSchema and outputSchema', async () => {
    const token = await createToken('domain-list@example.com', { bills: { read: true, write: false, admin: false } });
    const list = await rpc(token, 'tools/list');
    const tools = list.result.tools as { name: string; inputSchema: unknown; outputSchema?: unknown }[];
    const names = tools.map((t) => t.name);
    for (const expected of [
      'finance_get_overview',
      'finance_get_net_worth',
      'finance_list_bills',
      'finance_list_transactions',
      'finance_get_credit',
      'finance_get_income',
      'finance_list_goals',
      'finance_get_isa_allowance',
    ]) {
      const found = tools.find((t) => t.name === expected);
      expect(names).toContain(expected);
      expect(found?.inputSchema).toBeTruthy();
      expect(found?.outputSchema).toBeTruthy();
    }
  });

  it('enforces per-resource permissions and dispatches allowed typed calls', async () => {
    const token = await createToken('domain-perm@example.com', {
      bills: { read: true, write: false, admin: false },
      planning: { read: true, write: false, admin: false },
    });

    const billsRes = await rpc(token, 'tools/call', { name: 'finance_list_bills', arguments: {} });
    const billsResult = billsRes.result as { isError?: boolean; content: { text: string }[] };
    expect(billsResult.isError).toBe(false);
    expect(JSON.parse(billsResult.content[0]!.text).status).toBe(200);

    const goalsRes = await rpc(token, 'tools/call', { name: 'finance_list_goals', arguments: {} });
    const goalsResult = goalsRes.result as { isError?: boolean; content: { text: string }[] };
    expect(goalsResult.isError).toBe(false);
    expect(JSON.parse(goalsResult.content[0]!.text).status).toBe(200);

    // Denied resource must fail cleanly without leaking data.
    const creditRes = await rpc(token, 'tools/call', { name: 'finance_get_credit', arguments: {} });
    const creditResult = creditRes.result as { isError?: boolean; content: { text: string }[] };
    expect(creditResult.isError).toBe(true);
    expect(JSON.parse(creditResult.content[0]!.text).resource).toBe('credit');
  });
});
