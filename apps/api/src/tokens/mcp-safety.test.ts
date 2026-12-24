import { PGlite } from '@electric-sql/pglite';
import { schema, setRlsContext, type FinanceAuthDb, type RlsContext } from '@finance/db';
import { presetPermissions } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import { createApp } from '../app';
import type { LoginEmail } from '../auth/email';
import { memoryRateLimitStore } from '../auth/rate-limit';

const origin = 'http://127.0.0.1:8787';
const secret = 'mcp-safety-secret-at-least-32-characters-long';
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

async function signIn(email: string): Promise<string> {
  await app.request('/api/auth/login/request', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const response = await app.request('/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email, otp: sent.at(-1)?.otp ?? '' }),
  });
  expect(response.status).toBe(200);
  return response.headers.getSetCookie().map((v) => v.split(';')[0]).find((v) => v?.includes('session_token'))!;
}

async function createFullToken(email: string, name: string): Promise<string> {
  const cookie = await signIn(email);
  const res = await app.request('/api/tokens', {
    method: 'POST',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify({ name, permissions: presetPermissions('full') }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { plaintext: string }).plaintext;
}

async function callMcp(token: string, name: string, args: Record<string, unknown>) {
  const res = await app.request('/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  expect(res.status).toBe(200);
  const json = await res.json() as { result: { isError?: boolean; content: { text: string }[] } };
  return { isError: Boolean(json.result.isError), data: JSON.parse(json.result.content[0]!.text) as Record<string, unknown> };
}

beforeAll(async () => {
  await client.exec(migrationSql());
  await client.exec('SET ROLE finance_app');
});

describe('MCP idempotency, dry-run and destructive confirm (PRJ-2080)', () => {
  it('previews destructive calls with dryRun and refuses them without confirm: true', async () => {
    const token = await createFullToken('mcp-safe@example.com', 'SafeAgent');

    const preview = await callMcp(token, 'finance_call_endpoint', {
      method: 'DELETE',
      path: '/api/goals/some-id',
      dryRun: true,
    });
    expect(preview.isError).toBe(false);
    expect(preview.data).toMatchObject({ dryRun: true, wouldExecute: true, destructive: true, confirmRequired: true });

    const refused = await callMcp(token, 'finance_call_endpoint', {
      method: 'DELETE',
      path: '/api/goals/some-id',
    });
    expect(refused.isError).toBe(true);
    expect(refused.data.error).toBe('CONFIRM_REQUIRED');

    const restoreRefused = await callMcp(token, 'finance_call_endpoint', {
      method: 'POST',
      path: '/api/backup/restore',
      body: {},
    });
    expect(restoreRefused.isError).toBe(true);
    expect(restoreRefused.data.error).toBe('CONFIRM_REQUIRED');
  });

  it('replays identical idempotencyKey writes and rejects conflicting reuse', async () => {
    const token = await createFullToken('mcp-idem@example.com', 'IdemAgent');

    const first = await callMcp(token, 'finance_call_endpoint', {
      method: 'POST',
      path: '/api/goals',
      idempotencyKey: 'goal-key-1',
      body: { name: 'Holiday', targetPence: 200_000, targetDate: '2028-06-01', accountIds: [] },
    });
    expect(first.isError).toBe(false);
    expect(first.data.status).toBe(201);
    const createdId = (first.data.body as { id: string }).id;

    // Identical retry replays without creating a duplicate goal.
    const second = await callMcp(token, 'finance_call_endpoint', {
      method: 'POST',
      path: '/api/goals',
      idempotencyKey: 'goal-key-1',
      body: { name: 'Holiday', targetPence: 200_000, targetDate: '2028-06-01', accountIds: [] },
    });
    expect(second.isError).toBe(false);
    expect(second.data.replayed).toBe(true);
    expect((second.data.body as { id: string }).id).toBe(createdId);

    // Reusing the same key with a different payload conflicts cleanly.
    const conflict = await callMcp(token, 'finance_call_endpoint', {
      method: 'POST',
      path: '/api/goals',
      idempotencyKey: 'goal-key-1',
      body: { name: 'Different', targetPence: 300_000, targetDate: '2028-06-01', accountIds: [] },
    });
    expect(conflict.isError).toBe(true);
    expect(conflict.data.error).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('supports dryRun and confirm gating in finance_batch_call', async () => {
    const token = await createFullToken('mcp-batch@example.com', 'BatchAgent');
    const preview = await callMcp(token, 'finance_batch_call', {
      dryRun: true,
      calls: [
        { method: 'GET', path: '/api/me' },
        { method: 'DELETE', path: '/api/goals/g-1' },
      ],
    });
    expect(preview.isError).toBe(false);
    expect(preview.data.dryRun).toBe(true);
    expect(preview.data.succeeded).toBe(2);

    const blocked = await callMcp(token, 'finance_batch_call', {
      calls: [{ method: 'DELETE', path: '/api/goals/g-1' }],
    });
    expect(blocked.isError).toBe(true);
    expect((blocked.data.results as { body: { error: string } }[])[0]?.body.error).toBe('CONFIRM_REQUIRED');
  });
});
