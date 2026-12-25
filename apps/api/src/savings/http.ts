import type { FinanceAuthDb } from '@finance/db';
import { unwrapBulkBody } from '@finance/shared';
import type { Context } from 'hono';
import type { ZodType, ZodTypeDef } from 'zod';
import type { ApiEnv } from '../app';

export class HttpError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409;

  readonly issues?: unknown;

  constructor(status: 400 | 401 | 403 | 404 | 409, message: string, issues?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.issues = issues;
  }
}

export const FRESH_SESSION_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * Require a recently created browser session for sensitive actions (PRJ-2055):
 * token create/reveal/rotate, backup restore, and permanent deletes (`confirm=true`).
 * API tokens are governed by their own scope checks (and forbidden from token mutations).
 */
export function requireFreshSession(c: Context<ApiEnv>, action: string): void {
  if (c.get('apiToken')) return;
  const createdAt = c.get('sessionCreatedAt');
  if (!createdAt) return;
  const ageMs = Date.now() - createdAt.getTime();
  if (!Number.isFinite(ageMs) || ageMs > FRESH_SESSION_MAX_AGE_MS) {
    throw new HttpError(
      403,
      `Confirm it's you by signing in again before ${action}.`,
      { code: 'FRESH_SESSION_REQUIRED', maxAgeSeconds: FRESH_SESSION_MAX_AGE_MS / 1000 },
    );
  }
}

export function actor(c: Context<ApiEnv>): { db: FinanceAuthDb; userId: string } {
  return { db: c.get('db'), userId: c.get('user').id };
}

export async function readJson(c: Context): Promise<unknown> {
  return c.req.json().catch(() => null);
}

export function parseInput<T>(schema: ZodType<T, ZodTypeDef, unknown>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new HttpError(400, 'Invalid input', parsed.error.flatten());
  }
  return parsed.data;
}

export function parseBulkItems(value: unknown, keys: readonly string[] = ['items']): unknown[] {
  try {
    return unwrapBulkBody(value, keys);
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : 'Invalid bulk body');
  }
}

export function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as Partial<T>;
}

export async function write<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const code = postgresCode(error);
    if (code === '23505') throw new HttpError(409, 'Already exists');
    if (code === '23503') throw new HttpError(409, 'Still in use');
    throw error;
  }
}

function postgresCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    if ('code' in current && typeof current.code === 'string') return current.code;
    current = 'cause' in current ? current.cause : undefined;
  }
  return undefined;
}
