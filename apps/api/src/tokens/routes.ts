import { apiTokens } from '@finance/db';
import {
  apiTokenCreateSchema, apiTokenSummarySchema, apiTokenUpdateSchema,
  normalisePermissions, type ApiTokenSummary,
} from '@finance/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv, AppDeps } from '../app';
import { recordAudit } from '../audit';
import { clientIp } from '../auth/rate-limit';
import { actor, HttpError, parseInput, readJson, requireFreshSession } from '../savings/http';
import { buildTokenKeyring, encryptToken, generateToken, hashToken, rewrapToken } from './crypto';

type Row = typeof apiTokens.$inferSelect;
export function summarise(row: Row): ApiTokenSummary {
  return apiTokenSummarySchema.parse({
    id: row.id, name: row.name, prefix: row.tokenPrefix,
    permissions: normalisePermissions(row.permissions),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  });
}

function requireBrowserSession(c: { get: (key: 'apiToken') => unknown }) {
  if (c.get('apiToken')) {
    throw new HttpError(403, 'API tokens cannot create, edit, reveal, rotate or revoke tokens. Use a signed-in browser session in Settings → API tokens.');
  }
}

async function keyringFor(deps: AppDeps) {
  return buildTokenKeyring({
    authSecret: deps.secret,
    tokenEncryptionKey: deps.tokenEncryptionKey,
    tokenEncryptionKeyPrevious: deps.tokenEncryptionKeyPrevious,
  });
}

export function registerTokenRoutes(app: Hono<ApiEnv>, getDeps: (env: ApiEnv['Bindings']) => AppDeps) {
  app.get('/api/tokens', async (c) => {
    const { db, userId } = actor(c);
    const rows = await db.select().from(apiTokens).where(eq(apiTokens.userId, userId)).orderBy(desc(apiTokens.createdAt));
    return c.json({ tokens: rows.map(summarise) });
  });
  app.post('/api/tokens', async (c) => {
    requireBrowserSession(c);
    requireFreshSession(c, 'creating an API token');
    const { db, userId } = actor(c);
    const input = parseInput(apiTokenCreateSchema, await readJson(c));
    const token = generateToken();
    const ring = await keyringFor(getDeps(c.env));
    const [row] = await db.insert(apiTokens).values({
      id: crypto.randomUUID(), userId, name: input.name,
      tokenHash: await hashToken(token),
      tokenCiphertext: await encryptToken(ring, token),
      tokenPrefix: `${token.slice(0, 12)}…${token.slice(-4)}`,
      permissions: normalisePermissions(input.permissions),
      expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
    }).returning();
    await recordAudit(db, { userId, action: 'api_token_created', entity: 'api_token', entityId: row!.id, detail: { name: row!.name }, ip: clientIp(c.req.raw.headers) });
    return c.json({ token: summarise(row!), plaintext: token }, 201);
  });
  app.patch('/api/tokens/:id', async (c) => {
    requireBrowserSession(c);
    const { db, userId } = actor(c);
    const input = parseInput(apiTokenUpdateSchema, await readJson(c));
    const [row] = await db.update(apiTokens).set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.permissions !== undefined ? { permissions: normalisePermissions(input.permissions) } : {}),
      ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt ? new Date(input.expiresAt) : null } : {}),
      updatedAt: new Date(),
    }).where(and(eq(apiTokens.userId, userId), eq(apiTokens.id, c.req.param('id')), isNull(apiTokens.revokedAt))).returning();
    if (!row) throw new HttpError(404, 'Token not found.');
    await recordAudit(db, { userId, action: 'api_token_updated', entity: 'api_token', entityId: row.id, detail: { name: row.name }, ip: clientIp(c.req.raw.headers) });
    return c.json({ token: summarise(row) });
  });
  app.delete('/api/tokens/:id', async (c) => {
    requireBrowserSession(c);
    const { db, userId } = actor(c);
    const [row] = await db.update(apiTokens).set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(apiTokens.userId, userId), eq(apiTokens.id, c.req.param('id')), isNull(apiTokens.revokedAt))).returning();
    if (!row) throw new HttpError(404, 'Token not found.');
    await recordAudit(db, { userId, action: 'api_token_revoked', entity: 'api_token', entityId: row.id, detail: { name: row.name }, ip: clientIp(c.req.raw.headers) });
    return c.json({ token: summarise(row) });
  });
  app.post('/api/tokens/:id/reveal', async (c) => {
    requireBrowserSession(c);
    requireFreshSession(c, 'revealing an API token');
    const { db, userId } = actor(c);
    const [row] = await db.select().from(apiTokens)
      .where(and(eq(apiTokens.userId, userId), eq(apiTokens.id, c.req.param('id')), isNull(apiTokens.revokedAt)));
    if (!row) throw new HttpError(404, 'Token not found.');
    const ring = await keyringFor(getDeps(c.env));
    const { plaintext, ciphertext, rewrapped } = await rewrapToken(ring, row.tokenCiphertext);
    // Opportunistically upgrade legacy v1 or older v2 envelopes to the active key on reveal.
    if (rewrapped) {
      await db.update(apiTokens).set({ tokenCiphertext: ciphertext, updatedAt: new Date() })
        .where(and(eq(apiTokens.userId, userId), eq(apiTokens.id, row.id), isNull(apiTokens.revokedAt)));
    }
    await recordAudit(db, { userId, action: 'api_token_revealed', entity: 'api_token', entityId: row.id, detail: { name: row.name }, ip: clientIp(c.req.raw.headers) });
    return c.json({ plaintext });
  });
  app.post('/api/tokens/:id/rotate', async (c) => {
    requireBrowserSession(c);
    requireFreshSession(c, 'rotating an API token');
    const { db, userId } = actor(c);
    const token = generateToken();
    const ring = await keyringFor(getDeps(c.env));
    const [row] = await db.update(apiTokens).set({
      tokenHash: await hashToken(token),
      tokenCiphertext: await encryptToken(ring, token),
      tokenPrefix: `${token.slice(0, 12)}…${token.slice(-4)}`,
      updatedAt: new Date(),
    }).where(and(eq(apiTokens.userId, userId), eq(apiTokens.id, c.req.param('id')), isNull(apiTokens.revokedAt))).returning();
    if (!row) throw new HttpError(404, 'Token not found.');
    await recordAudit(db, { userId, action: 'api_token_rotated', entity: 'api_token', entityId: row.id, detail: { name: row.name }, ip: clientIp(c.req.raw.headers) });
    return c.json({ token: summarise(row), plaintext: token });
  });
}
