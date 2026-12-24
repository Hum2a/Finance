import { PGlite } from '@electric-sql/pglite';
import { schema, setRlsContext, type FinanceAuthDb, type RlsContext } from '@finance/db';
import { API_ENDPOINTS, API_RESOURCES, presetPermissions } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import { createApp } from '../app';
import type { LoginEmail } from '../auth/email';
import { memoryRateLimitStore } from '../auth/rate-limit';
import { decryptToken, encryptToken, hashToken } from './crypto';

const origin = 'http://127.0.0.1:8787';
const secret = 'tokens-secret-at-least-32-characters-long';
const client = new PGlite();
const db = drizzle(client, { schema });
const sent: LoginEmail[] = [];
const app = createApp(() => ({
  openDb: () => ({ db: db as unknown as FinanceAuthDb, setContext: (ctx: RlsContext) => setRlsContext(db, ctx) }),
  secret, resendApiKey: 're_test', webOrigin: origin, secureCookies: false,
  rateLimit: memoryRateLimitStore(100),
  sendEmail: async (message) => { sent.push(message); },
}));

async function signIn(email: string): Promise<string> {
  await app.request('/api/auth/login/request', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const response = await app.request('/api/auth/sign-in/email-otp', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email, otp: sent.at(-1)?.otp ?? '' }),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers.getSetCookie().map((v) => v.split(';')[0]).find((v) => v?.includes('session_token'));
  expect(cookie).toBeTruthy();
  return cookie!;
}
const json = (cookie: string) => ({ cookie, origin, 'content-type': 'application/json' });
const bearer = (token: string) => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json' });

beforeAll(async () => {
  await client.exec(migrationSql());
  await client.exec('SET ROLE finance_app');
});

describe('api tokens + MCP', () => {
  it('catalogues every resource with endpoints', () => {
    expect(API_ENDPOINTS.length).toBeGreaterThan(130);
    for (const resource of API_RESOURCES) {
      expect(API_ENDPOINTS.some((e) => e.resource === resource.id), resource.id).toBe(true);
    }
  });

  it('encrypts tokens for owner copy without storing plaintext', async () => {
    const ct = await encryptToken(secret, 'fin_live_example');
    expect(ct).not.toContain('fin_live_example');
    expect(await decryptToken(secret, ct)).toBe('fin_live_example');
    expect(await hashToken('fin_live_example')).toHaveLength(64);
  });

  it('creates, copies, permissions-gates, rotates and revokes a token', async () => {
    const cookie = await signIn('owner@example.com');
    const created = await app.request('/api/tokens', {
      method: 'POST', headers: json(cookie),
      body: JSON.stringify({ name: 'Turtwig', permissions: { bills: { read: true, write: false, admin: false }, overview: { read: true, write: false, admin: false } } }),
    });
    expect(created.status).toBe(201);
    const { token, plaintext } = await created.json() as { token: { id: string }; plaintext: string };
    expect(plaintext).toMatch(/^fin_live_/);

    // Allowed read, denied write + denied other resource, denied token reveal.
    expect((await app.request('/api/bills', { headers: bearer(plaintext) })).status).toBe(200);
    const denied = await app.request('/api/bills', { method: 'POST', headers: bearer(plaintext), body: '{}' });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ resource: 'bills', action: 'write' });
    expect((await app.request('/api/accounts', { headers: bearer(plaintext) })).status).toBe(403);
    expect((await app.request(`/api/tokens/${token.id}/reveal`, { method: 'POST', headers: bearer(plaintext), body: '{}' })).status).toBe(403);
    expect((await app.request('/api/bills', { headers: bearer('fin_live_nope') })).status).toBe(401);

    // Owner can copy it again later.
    const revealed = await app.request(`/api/tokens/${token.id}/reveal`, { method: 'POST', headers: json(cookie), body: '{}' });
    expect(revealed.status).toBe(200);
    expect((await revealed.json() as { plaintext: string }).plaintext).toBe(plaintext);

    // MCP: whoami, list (filtered), call allowed + denied.
    const mcp = async (name: string, args: object = {}) => {
      const res = await app.request('/api/mcp', {
        method: 'POST', headers: bearer(plaintext),
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      expect(res.status).toBe(200);
      return res.json() as Promise<{ result: { isError?: boolean; content: { text: string }[] } }>;
    };
    expect((await mcp('finance_whoami')).result.content[0]!.text).toContain('owner@example.com');
    const listed = JSON.parse((await mcp('finance_list_endpoints')).result.content[0]!.text) as { endpoints: { resource: string }[] };
    expect(listed.endpoints.every((e) => ['bills', 'overview'].includes(e.resource))).toBe(true);
    expect(listed.endpoints.length).toBeGreaterThan(0);
    const called = JSON.parse((await mcp('finance_call_endpoint', { method: 'GET', path: '/api/bills' })).result.content[0]!.text) as { status: number };
    expect(called.status).toBe(200);
    expect((await mcp('finance_call_endpoint', { method: 'DELETE', path: '/api/bills/allocations/x' })).result.isError).toBe(true);

    // Grant write via PATCH, then rotate (old dies), then revoke (new dies).
    const patched = await app.request(`/api/tokens/${token.id}`, {
      method: 'PATCH', headers: json(cookie),
      body: JSON.stringify({ permissions: presetPermissions('write') }),
    });
    expect(patched.status).toBe(200);
    expect((await app.request('/api/accounts', { headers: bearer(plaintext) })).status).toBe(200);
    expect((await app.request('/api/accounts/some-id', { method: 'DELETE', headers: bearer(plaintext) })).status).toBe(403);

    const rotated = await app.request(`/api/tokens/${token.id}/rotate`, { method: 'POST', headers: json(cookie), body: '{}' });
    const rotatedBody = await rotated.json() as { plaintext: string };
    expect(rotatedBody.plaintext).not.toBe(plaintext);
    expect((await app.request('/api/bills', { headers: bearer(plaintext) })).status).toBe(401);
    expect((await app.request('/api/bills', { headers: bearer(rotatedBody.plaintext) })).status).toBe(200);

    // Another user cannot see or reveal it.
    const other = await signIn('other@example.com');
    const otherList = await app.request('/api/tokens', { headers: json(other) });
    expect(JSON.stringify(await otherList.json())).not.toContain('Turtwig');
    expect((await app.request(`/api/tokens/${token.id}/reveal`, { method: 'POST', headers: json(other), body: '{}' })).status).toBe(404);

    expect((await app.request(`/api/tokens/${token.id}`, { method: 'DELETE', headers: json(cookie) })).status).toBe(200);
    expect((await app.request('/api/bills', { headers: bearer(rotatedBody.plaintext) })).status).toBe(401);
  });

  it('serves the public agent guide and rejects unauthenticated MCP', async () => {
    const guide = await app.request('/api/agent-guide');
    expect(guide.status).toBe(200);
    expect(await guide.text()).toContain('finance_call_endpoint');
    expect((await app.request('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(401);
  });
});
