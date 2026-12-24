import { PGlite } from '@electric-sql/pglite';
import { schema, setRlsContext, type FinanceAuthDb, type RlsContext } from '@finance/db';
import { API_ENDPOINTS, API_RESOURCES, matchEndpoint, presetPermissions } from '@finance/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrationSql } from '../../../../scripts/migrations.mjs';
import { createApp } from '../app';
import type { LoginEmail } from '../auth/email';
import { memoryRateLimitStore } from '../auth/rate-limit';
import { buildTokenKeyring, decryptToken, encryptToken, hashToken, needsTokenRewrap, rewrapToken, tokenKeyId } from './crypto';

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
    expect(ct).toMatch(/^v2\.k[0-9a-f]{8}\./);
    expect(ct).not.toContain('fin_live_example');
    expect(await decryptToken(secret, ct)).toBe('fin_live_example');
    expect(await hashToken('fin_live_example')).toHaveLength(64);
  });

  it('supports versioned token key rotation and legacy v1 rewrapping without breaking copy (PRJ-2056)', async () => {
    // 1. Dedicated TOKEN_ENCRYPTION_KEY survives BETTER_AUTH_SECRET rotation.
    const oldAuth = 'old-auth-secret-at-least-32-characters-long';
    const newAuth = 'new-auth-secret-at-least-32-characters-long';
    const encKey1 = 'token-enc-key-v1-at-least-32-characters';
    const encKey2 = 'token-enc-key-v2-at-least-32-characters';

    const ring1 = await buildTokenKeyring({ authSecret: oldAuth, tokenEncryptionKey: encKey1 });
    const ct1 = await encryptToken(ring1, 'fin_live_survives_auth_rotation');
    expect(ct1.startsWith(`v2.${await tokenKeyId(encKey1)}.`)).toBe(true);

    const ringAfterAuthRotate = await buildTokenKeyring({ authSecret: newAuth, tokenEncryptionKey: encKey1 });
    expect(await decryptToken(ringAfterAuthRotate, ct1)).toBe('fin_live_survives_auth_rotation');
    expect(needsTokenRewrap(ct1, ringAfterAuthRotate.current.id)).toBe(false);

    // 2. Rotating TOKEN_ENCRYPTION_KEY rewraps from previous -> current seamlessly.
    const ring2 = await buildTokenKeyring({
      authSecret: newAuth,
      tokenEncryptionKey: encKey2,
      tokenEncryptionKeyPrevious: encKey1,
    });
    expect(needsTokenRewrap(ct1, ring2.current.id)).toBe(true);
    const rewrapped = await rewrapToken(ring2, ct1);
    expect(rewrapped.rewrapped).toBe(true);
    expect(rewrapped.plaintext).toBe('fin_live_survives_auth_rotation');
    expect(rewrapped.ciphertext.startsWith(`v2.${ring2.current.id}.`)).toBe(true);

    // After rewrap, dropping the old key still decrypts cleanly.
    const ring2Only = await buildTokenKeyring({ authSecret: newAuth, tokenEncryptionKey: encKey2 });
    expect(await decryptToken(ring2Only, rewrapped.ciphertext)).toBe('fin_live_survives_auth_rotation');

    // 3. Legacy 2-part `<iv>.<ct>` format decrypts and flags for rewrap.
    const legacyMaterial = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${oldAuth}:finance-api-token-v1`));
    const legacyKey = await crypto.subtle.importKey('raw', legacyMaterial, 'AES-GCM', false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const rawCt = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, legacyKey, new TextEncoder().encode('fin_live_legacy'));
    const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    const legacyCt = `${b64(iv)}.${b64(new Uint8Array(rawCt))}`;

    expect(needsTokenRewrap(legacyCt, ring2.current.id)).toBe(true);
    const ringFallback = await buildTokenKeyring({ authSecret: oldAuth, tokenEncryptionKey: encKey2 });
    const upgraded = await rewrapToken(ringFallback, legacyCt);
    expect(upgraded.rewrapped).toBe(true);
    expect(upgraded.plaintext).toBe('fin_live_legacy');
    expect(upgraded.ciphertext.startsWith(`v2.${ringFallback.current.id}.`)).toBe(true);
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
    const manifestRes = await app.request('/api/agent-guide?format=json');
    expect(manifestRes.status).toBe(200);
    const manifest = await manifestRes.json() as { endpoints: unknown[]; prompts: { name: string }[]; errorCodes: string[] };
    expect(manifest.endpoints.length).toBe(API_ENDPOINTS.length);
    expect(manifest.prompts.map((p) => p.name)).toEqual(['monthly-review', 'payments-due-this-week', 'stale-balance-sweep']);
    expect(manifest.errorCodes).toContain('FORBIDDEN');
    expect((await app.request('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(401);
  });

  it('supports basic and deep health checks without leaking secrets', async () => {
    const basic = await app.request('/api/health');
    expect(basic.status).toBe(200);
    expect(basic.headers.get('X-Request-Id')).toBeTruthy();
    expect(await basic.json()).toEqual({ ok: true });

    const deep = await app.request('/api/health?deep=1');
    expect(deep.status).toBe(200);
    const body = await deep.json() as { ok: boolean; checks: { db: string; migrations: string; kv: string; resend: string } };
    expect(body.ok).toBe(true);
    expect(body.checks.db).toBe('ok');
    expect(body.checks.resend).toBe('configured');
    expect(['ok', 'restricted', 'error']).toContain(body.checks.migrations);
    expect(['ok', 'missing']).toContain(body.checks.kv);
    expect(JSON.stringify(body)).not.toContain('re_test');
    expect(JSON.stringify(body)).not.toContain(secret);
  });

  it('conforms to MCP version negotiation, WWW-Authenticate, notifications and pagination', async () => {
    const unauth = await app.request('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('WWW-Authenticate')).toContain('Bearer');

    const cookie = await signIn('mcp-conf@example.com');
    const created = await app.request('/api/tokens', {
      method: 'POST', headers: json(cookie),
      body: JSON.stringify({ name: 'McpConf', permissions: presetPermissions('read') }),
    });
    const { plaintext } = await created.json() as { plaintext: string };

    const init = await app.request('/api/mcp', {
      method: 'POST', headers: bearer(plaintext),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
    });
    expect(init.status).toBe(200);
    expect((await init.json() as { result: { protocolVersion: string } }).result.protocolVersion).toBe('2024-11-05');

    const notif = await app.request('/api/mcp', {
      method: 'POST', headers: bearer(plaintext),
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    expect(notif.status).toBe(202);

    const paged = await app.request('/api/mcp', {
      method: 'POST', headers: bearer(plaintext),
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'finance_list_endpoints', arguments: { limit: 5, offset: 0 } } }),
    });
    const pagedBody = JSON.parse((await paged.json() as { result: { content: { text: string }[] } }).result.content[0]!.text) as { count: number; total: number; hasMore: boolean };
    expect(pagedBody.count).toBe(5);
    expect(pagedBody.total).toBeGreaterThan(5);
    expect(pagedBody.hasMore).toBe(true);

    const promptsRes = await app.request('/api/mcp', {
      method: 'POST', headers: bearer(plaintext),
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'prompts/get', params: { name: 'stale-balance-sweep', arguments: { days: '14' } } }),
    });
    expect(promptsRes.status).toBe(200);
    const promptsJson = await promptsRes.json() as { result: { messages: { content: { text: string } }[] } };
    expect(promptsJson.result.messages[0]!.content.text).toContain('14 days');

    const batchRes = await app.request('/api/mcp', {
      method: 'POST', headers: bearer(plaintext),
      body: JSON.stringify({
        jsonrpc: '2.0', id: 4, method: 'tools/call',
        params: {
          name: 'finance_batch_call',
          arguments: {
            calls: [
              { method: 'GET', path: '/api/me' },
              { method: 'DELETE', path: '/api/accounts/nope' },
            ],
          },
        },
      }),
    });
    expect(batchRes.status).toBe(200);
    const batchBody = JSON.parse((await batchRes.json() as { result: { content: { text: string }[] } }).result.content[0]!.text) as { succeeded: number; failed: number; results: { ok: boolean; status: number }[] };
    expect(batchBody.succeeded).toBe(1);
    expect(batchBody.failed).toBe(1);
    expect(batchBody.results[0]?.status).toBe(200);
    expect(batchBody.results[1]?.status).toBe(403);
  });

  it('paginates and filters audit events by action', async () => {
    const cookie = await signIn('audit-page@example.com');
    await app.request('/api/tokens', {
      method: 'POST', headers: json(cookie),
      body: JSON.stringify({ name: 'AuditTok', permissions: presetPermissions('read') }),
    });
    const filtered = await app.request('/api/audit?action=api_token_created&limit=10&offset=0', { headers: json(cookie) });
    expect(filtered.status).toBe(200);
    const body = await filtered.json() as { events: { action: string }[]; total: number; limit: number; offset: number; hasMore: boolean };
    expect(body.events.length).toBeGreaterThan(0);
    expect(body.events.every((e) => e.action === 'api_token_created')).toBe(true);
    expect(body.limit).toBe(10);
    expect(body.offset).toBe(0);
    expect(body.total).toBeGreaterThanOrEqual(body.events.length);
  });

  it('prevents tokens:admin Bearer tokens from minting, editing, revealing, rotating or revoking tokens', async () => {
    const cookie = await signIn('admin-guard@example.com');
    const created = await app.request('/api/tokens', {
      method: 'POST', headers: json(cookie),
      body: JSON.stringify({ name: 'FullToken', permissions: presetPermissions('full') }),
    });
    expect(created.status).toBe(201);
    const { token, plaintext } = await created.json() as { token: { id: string }; plaintext: string };

    // Read is still permitted for tokens:read.
    expect((await app.request('/api/tokens', { headers: bearer(plaintext) })).status).toBe(200);

    // Every mutation and reveal is rejected for Bearer API tokens even with tokens:admin.
    expect((await app.request('/api/tokens', {
      method: 'POST', headers: bearer(plaintext),
      body: JSON.stringify({ name: 'Escalate', permissions: presetPermissions('full') }),
    })).status).toBe(403);
    expect((await app.request(`/api/tokens/${token.id}`, {
      method: 'PATCH', headers: bearer(plaintext),
      body: JSON.stringify({ name: 'Renamed' }),
    })).status).toBe(403);
    expect((await app.request(`/api/tokens/${token.id}/reveal`, { method: 'POST', headers: bearer(plaintext), body: '{}' })).status).toBe(403);
    expect((await app.request(`/api/tokens/${token.id}/rotate`, { method: 'POST', headers: bearer(plaintext), body: '{}' })).status).toBe(403);
    expect((await app.request(`/api/tokens/${token.id}`, { method: 'DELETE', headers: bearer(plaintext) })).status).toBe(403);
  });

  it('matches static routes before param routes and escapes regex dots', () => {
    expect(matchEndpoint('GET', '/api/accounts/overview')?.path).toBe('/api/accounts/overview');
    expect(matchEndpoint('GET', '/api/accounts/abc-123')?.path).toBe('/api/accounts/:id');
    expect(matchEndpoint('GET', '/api/export/transactions.csv')?.path).toBe('/api/export/transactions.csv');
    expect(matchEndpoint('GET', '/api/export/transactionsXcsv')).toBeNull();
  });

  it('requires admin scope for backup, export, audit and settings reads', async () => {
    for (const path of ['/api/backup', '/api/export/csv', '/api/export/transactions.csv', '/api/audit', '/api/settings']) {
      expect(matchEndpoint('GET', path)?.action, path).toBe('admin');
    }
    const cookie = await signIn('read-scope@example.com');
    const created = await app.request('/api/tokens', {
      method: 'POST', headers: json(cookie),
      body: JSON.stringify({ name: 'ReadOnly', permissions: presetPermissions('read') }),
    });
    expect(created.status).toBe(201);
    const { plaintext } = await created.json() as { plaintext: string };
    for (const path of ['/api/backup', '/api/export/csv', '/api/export/transactions.csv', '/api/audit', '/api/settings']) {
      const res = await app.request(path, { headers: bearer(plaintext) });
      expect(res.status, path).toBe(403);
    }
  });

  it('keeps API_ENDPOINTS in sync with registered Hono routes', () => {
    const publicOrMcp = (path: string) =>
      path === '/api/health' || path === '/api/mcp' || path.startsWith('/api/auth');
    const honoRoutes = new Set(
      app.routes
        .filter((r) => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method) && r.path.startsWith('/api/') && !publicOrMcp(r.path))
        .map((r) => `${r.method} ${r.path}`),
    );
    const catalogRoutes = new Set(API_ENDPOINTS.map((e) => `${e.method} ${e.path}`));
    const missingFromCatalog = [...honoRoutes].filter((r) => !catalogRoutes.has(r)).sort();
    const missingFromApp = [...catalogRoutes].filter((r) => !honoRoutes.has(r)).sort();
    expect(missingFromCatalog, `Missing from API_ENDPOINTS: ${missingFromCatalog.join(', ')}`).toEqual([]);
    expect(missingFromApp, `In API_ENDPOINTS but not registered in Hono: ${missingFromApp.join(', ')}`).toEqual([]);
  });
});
