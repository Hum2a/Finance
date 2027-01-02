import { registerIncomeRoutes } from './income/routes';
import { registerReportRoutes } from './reports/routes';
import { registerPennyChallengeRoutes } from './penny-challenge/routes';
import {
  accounts,
  apiTokens,
  createAuthDb,
  user as userTable,
  setRlsUser,
  verification,
  type FinanceAuthDb,
  type RlsContext,
} from '@finance/db';
import {
  LOGIN_MESSAGE,
  RATE_LIMIT_MESSAGE,
  applySecurityHeaders,
  deepHealthResponseSchema,
  healthResponseSchema,
  loginRequestSchema,
} from '@finance/shared';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { APIError } from 'better-auth/api';
import { recordAudit, recordOtpRequested } from './audit';
import { normalizeEmail } from './auth/allowlist';
import { authRlsContext } from './auth/rls-context';
import { sessionTokenFromRequest } from './auth/session-cookie';
import { createAuth, type FinanceAuth } from './auth/create-auth';
import { runWithLoginDraft, type LoginDraft } from './auth/draft';
import { sendLoginEmail, type LoginEmail } from './auth/email';
import {
  clientIp,
  consumeOtpRequest,
  kvRateLimitStore,
  memoryRateLimitStore,
  type RateLimitStore,
} from './auth/rate-limit';
import {
  readTestOtp,
  rememberTestOtp,
  testOtpHookEnabled,
} from './auth/test-otp';
import { PASSKEY_PATHS } from './auth/passkey';
import { registerDataRoutes } from './data/routes';
import { HttpError } from './savings/http';
import { registerSavingsRoutes } from './savings/routes';
import { registerActivityRoutes } from './savings/activity-routes';
import { registerCreditRoutes } from './credit/routes';
import { registerReferenceRoutes } from './reference/routes';
import { registerInterestRoutes } from './interest/routes';
import { registerPsaRoutes } from './interest/psa-routes';
import { registerPlanningRoutes } from './planning/routes';
import { registerRolloverRoutes } from './rollover/routes';
import { registerSpendingRoutes } from './spending/routes';
import { registerBillRoutes } from './bills/routes';
import { registerCashflowRoutes } from './cashflow/routes';
import { registerNetWorthRoutes } from './net-worth/routes';
import { registerNotificationRoutes } from './notifications/routes';
import { registerTokenRoutes } from './tokens/routes';
import { registerMcpRoutes } from './tokens/mcp';
import { hashToken } from './tokens/crypto';
import { hasPermission, matchEndpoint, normalisePermissions, type ApiPermissions } from '@finance/shared';
import type { NotificationEmail } from './notifications/email';
import { vapidFromEnv, type VapidKeys } from './notifications/push';

export type ApiBindings = {
  DATABASE_URL: string;
  RESEND_API_KEY: string;
  BETTER_AUTH_SECRET: string;
  /** Optional dedicated key for API token ciphertext so auth-secret rotation does not break copy. */
  TOKEN_ENCRYPTION_KEY?: string;
  /** Optional comma-separated previous encryption keys accepted during rewrap windows. */
  TOKEN_ENCRYPTION_KEY_PREVIOUS?: string;
  WEB_ORIGIN?: string;
  /** Optional Web Push VAPID pair (PRJ-2090); push stays off until both are set. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  OTP_TEST_HOOK?: string;
  RATE_LIMIT?: KVNamespace;
};

type AppVars = {
  user: { id: string; email: string; name: string };
  db: FinanceAuthDb;
  requestId: string;
  /** When the current browser session was created (for step-up freshness checks). */
  sessionCreatedAt?: Date;
  apiToken?: { id: string; name: string; permissions: ApiPermissions };
  /** Set by a route that streams its body; the pool closes when the stream ends. */
  keepDbOpen?: boolean;
};

export type ApiEnv = { Bindings: ApiBindings; Variables: AppVars };

type OpenedDb = {
  db: FinanceAuthDb;
  setContext?: (ctx: RlsContext) => Promise<void>;
  end?: () => Promise<void>;
};

export type AppDeps = {
  openDb: () => OpenedDb | Promise<OpenedDb>;
  secret: string;
  tokenEncryptionKey?: string | undefined;
  tokenEncryptionKeyPrevious?: string | undefined;
  resendApiKey: string;
  webOrigin: string;
  secureCookies: boolean;
  rateLimit: RateLimitStore;
  sendEmail: (message: LoginEmail) => Promise<void>;
  sendNotification?: (
    to: string,
    email: NotificationEmail,
    idempotencyKey: string
  ) => Promise<void>;
  /** Null/absent when VAPID secrets are not configured; push routes report that honestly. */
  vapid?: VapidKeys | null;
  /** Injectable push-service fetch for tests. */
  pushFetch?: typeof fetch;
  /** Local http only. Production createApp leaves this off. */
  testOtpHook?: boolean;
};

const localRateLimit = memoryRateLimitStore();

export function createApp(getDeps: (env: ApiBindings) => AppDeps) {
  const app = new Hono<ApiEnv>();

  app.use('*', async (c, next) => {
    const incomingId = c.req.header('x-request-id');
    const requestId = incomingId && /^[A-Za-z0-9_-]{8,80}$/.test(incomingId) ? incomingId : crypto.randomUUID();
    c.set('requestId', requestId);
    try {
      await next();
    } finally {
      applySecurityHeaders(c.res.headers);
      c.res.headers.set('X-Request-Id', requestId);
      if (c.req.path.startsWith('/api/') && c.req.path !== '/api/health')
        c.res.headers.set('Cache-Control', 'no-store');
    }
  });

  app.get('/api/health', async (c) => {
    const deep = c.req.query('deep') === '1' || c.req.query('deep') === 'true';
    if (!deep) {
      const body = healthResponseSchema.parse({ ok: true as const });
      return c.json(body);
    }
    c.header('Cache-Control', 'no-store');
    const deps = getDeps(c.env);
    let dbStatus: 'ok' | 'error' = 'error';
    let migrationStatus: 'ok' | 'restricted' | 'error' = 'error';
    let opened: OpenedDb | undefined;
    try {
      opened = await deps.openDb();
      await opened.db.execute(sql`select 1`);
      dbStatus = 'ok';
      try {
        await opened.db.execute(sql`select 1 from __drizzle_migrations limit 1`);
        migrationStatus = 'ok';
      } catch {
        try {
          await opened.db.execute(sql`select 1 from drizzle.__drizzle_migrations limit 1`);
          migrationStatus = 'ok';
        } catch {
          // Worker role finance_app intentionally lacks SELECT on drizzle migration metadata.
          try {
            await opened.db.execute(sql`select id from accounts limit 0`);
            migrationStatus = 'restricted';
          } catch {
            migrationStatus = 'error';
          }
        }
      }
    } catch {
      dbStatus = 'error';
    } finally {
      await opened?.end?.().catch(() => undefined);
    }
    const kvStatus: 'ok' | 'missing' = c.env?.RATE_LIMIT ? 'ok' : 'missing';
    const resendStatus: 'configured' | 'missing' = deps.resendApiKey ? 'configured' : 'missing';
    const ok = dbStatus === 'ok';
    const payload = deepHealthResponseSchema.parse({
      ok,
      checks: { db: dbStatus, migrations: migrationStatus, kv: kvStatus, resend: resendStatus },
    });
    return c.json(payload, ok ? 200 : 503);
  });

  app.post('/api/auth/login/request', async (c) => {
    const parsed = loginRequestSchema.safeParse(
      await c.req.json().catch(() => null)
    );
    if (!parsed.success) {
      return c.json({ message: 'Enter a valid email address.' }, 400);
    }

    const email = normalizeEmail(parsed.data.email);
    const deps = getDeps(c.env);
    const limit = await consumeOtpRequest(
      deps.rateLimit,
      clientIp(c.req.raw.headers),
      email
    );
    if (limit === 'limited') {
      return c.json({ message: RATE_LIMIT_MESSAGE }, 429);
    }

    const opened = await deps.openDb();
    const draft: LoginDraft = {
      sent: false,
      send: (input) =>
        deps.sendEmail({ to: email, otp: input.otp, url: input.url }),
    };
    try {
      await opened.setContext?.({ loginEmail: email, auditPreUser: true });
      const auth = authFromDeps(deps, opened.db, () => email);
      await runWithLoginDraft(draft, async () => {
        const headers = requestHeaders(c.req.raw.headers, deps.webOrigin);
        await auth.api.sendVerificationOTP({
          body: { email, type: 'sign-in' },
          headers,
        });
        await auth.api.signInMagicLink({
          body: { email, callbackURL: '/' },
          headers,
        });
        if (draft.pending) await draft.pending;
      });
    } catch (error) {
      console.error(
        'login email failed',
        error instanceof Error ? error.name : 'error'
      );
    } finally {
      if (draft.otp && deps.testOtpHook) rememberTestOtp(email, draft.otp);
      if (draft.otp) {
        try {
          await recordOtpRequested(
            opened.db,
            email,
            clientIp(c.req.raw.headers)
          );
        } catch (error) {
          console.error(
            'audit failed',
            error instanceof Error ? error.name : 'error'
          );
        }
      }
      await opened.end?.();
    }

    return c.json({ message: LOGIN_MESSAGE });
  });

  app.get('/api/auth/test/otp', (c) => {
    const deps = getDeps(c.env);
    if (!deps.testOtpHook) return c.json({ error: 'Not found' }, 404);
    const email = c.req.query('email') ?? '';
    const otp = email ? readTestOtp(email) : null;
    if (!otp) return c.json({ error: 'Not found' }, 404);
    return c.json({ otp }, 200, { 'Cache-Control': 'no-store' });
  });

  app.on(['GET', 'POST'], '/api/auth/*', async (c) => {
    const deps = getDeps(c.env);
    const opened = await deps.openDb();
    try {
      const ctx = await authRlsContext(c.req.raw, deps.secret);
      await opened.setContext?.(ctx);
      if (ctx.verificationIdentifier?.startsWith('magic-link:')) {
        ctx.loginEmail =
          (await magicLinkEmail(opened.db, ctx.verificationIdentifier)) ?? null;
        if (ctx.loginEmail) await opened.setContext?.(ctx);
      }
      const auth = authFromDeps(deps, opened.db, () => ctx.loginEmail ?? '');
      if (ctx.sessionToken) {
        const session = await auth.api
          .getSession({
            headers: c.req.raw.headers,
            query: { disableRefresh: true },
          })
          .catch(() => null);
        if (session) await setRlsUser(opened.db, session.user.id);
      }
      // Passkey changes are audited against the signed-in user, read before the change.
      const changingPasskey =
        c.req.path === PASSKEY_PATHS.register ||
        c.req.path === PASSKEY_PATHS.remove;
      const before = changingPasskey
        ? await auth.api
            .getSession({
              headers: c.req.raw.headers,
              query: { disableRefresh: true },
            })
            .catch(() => null)
        : null;
      const response = await auth.handler(c.req.raw);
      await recordSuccessfulLogin(
        opened.db,
        c.req.path,
        c.req.method,
        response,
        clientIp(c.req.raw.headers)
      );
      if (before && response.ok)
        await recordAudit(opened.db, {
          userId: before.user.id,
          action:
            c.req.path === PASSKEY_PATHS.register
              ? 'passkey_added'
              : 'passkey_removed',
          entity: 'passkey',
          ip: clientIp(c.req.raw.headers),
        }).catch((error) =>
          console.error(
            'audit failed',
            error instanceof Error ? error.name : 'error'
          )
        );
      return response;
    } finally {
      await opened.end?.();
    }
  });

  app.use('/api/*', async (c, next) => {
    if (isPublic(c.req.path)) return next();
    const bearer = c.req.header('authorization')?.match(/^Bearer\s+(fin_live_\S+)$/i)?.[1];
    if (bearer) {
      const deps = getDeps(c.env);
      const opened = await deps.openDb();
      let release = opened.end;
      try {
        const tokenHash = await hashToken(bearer);
        await opened.setContext?.({ apiTokenHash: tokenHash });
        const [row] = await opened.db
          .select({ token: apiTokens, owner: userTable })
          .from(apiTokens)
          .innerJoin(userTable, eq(userTable.id, apiTokens.userId))
          .where(eq(apiTokens.tokenHash, tokenHash))
          .limit(1);
        if (!row || row.token.revokedAt || (row.token.expiresAt && row.token.expiresAt.getTime() <= Date.now())) {
          return c.json({ error: 'Unauthorized' }, 401);
        }
        const permissions = normalisePermissions(row.token.permissions);
        if (c.req.path !== '/api/mcp') {
          const endpoint = matchEndpoint(c.req.method, c.req.path);
          if (!endpoint) return c.json({ error: 'Not found' }, 404);
          if (!hasPermission(permissions, endpoint.resource, endpoint.action)) {
            return c.json({ error: `Token lacks ${endpoint.action} permission for ${endpoint.resource}. Enable it in Settings → API tokens.`, resource: endpoint.resource, action: endpoint.action }, 403);
          }
        }
        await opened.setContext?.({ apiTokenHash: tokenHash, userId: row.owner.id });
        if (!row.token.lastUsedAt || Date.now() - row.token.lastUsedAt.getTime() > 60_000) {
          await opened.db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.token.id)).catch(() => undefined);
        }
        c.set('user', { id: row.owner.id, email: row.owner.email, name: row.owner.name });
        c.set('db', opened.db);
        c.set('apiToken', { id: row.token.id, name: row.token.name, permissions });
        await next();
        const body = c.res.body;
        if (c.get('keepDbOpen') && body && release) {
          const end = release;
          release = undefined;
          c.res = new Response(body.pipeThrough(new TransformStream({ flush: () => end() })), c.res);
        }
      } finally {
        await release?.();
      }
      return;
    }
    if (!c.req.header('cookie')) {
      if (c.req.path === '/api/mcp') c.header('WWW-Authenticate', 'Bearer realm="finance"');
      return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED', requestId: c.get('requestId') }, 401);
    }

    const deps = getDeps(c.env);
    const opened = await deps.openDb();
    let release = opened.end;
    try {
      const sessionToken = await sessionTokenFromRequest(
        c.req.raw,
        deps.secret
      );
      if (!sessionToken) return c.json({ error: 'Unauthorized' }, 401);
      await opened.setContext?.({ sessionToken });
      const auth = authFromDeps(deps, opened.db, () => '');
      let checked: Awaited<ReturnType<typeof auth.api.getSession>>;
      try {
        checked = await auth.api.getSession({
          headers: c.req.raw.headers,
          returnHeaders: true,
        });
      } catch (error) {
        if (error instanceof APIError && error.status === 'UNAUTHORIZED')
          return c.json({ error: 'Unauthorized' }, 401);
        return c.json(
          { error: 'Could not check your sign-in. Try again shortly.' },
          503,
          { 'Retry-After': '5' }
        );
      }
      // Rolling database expiry and browser-cookie expiry must advance together.
      for (const cookie of checked.headers.getSetCookie())
        c.header('Set-Cookie', cookie, { append: true });
      const session = checked.response;
      if (!session) return c.json({ error: 'Unauthorized' }, 401);
      await opened.setContext?.({ sessionToken, userId: session.user.id });
      if (session.session?.createdAt) {
        const createdAt = new Date(session.session.createdAt);
        if (Number.isFinite(createdAt.getTime())) c.set('sessionCreatedAt', createdAt);
      }
      c.set('user', {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
      });
      c.set('db', opened.db);
      await next();
      const body = c.res.body;
      if (c.get('keepDbOpen') && body && release) {
        const end = release;
        release = undefined;
        c.res = new Response(
          body.pipeThrough(new TransformStream({ flush: () => end() })),
          c.res
        );
      }
    } finally {
      await release?.();
    }
  });

  app.get('/api/me', async (c) => {
    const rows = await c
      .get('db')
      .select({ challenge: accounts.pennyChallenge })
      .from(accounts)
      .where(
        and(
          eq(accounts.userId, c.get('user').id),
          eq(accounts.status, 'active'),
          isNull(accounts.archivedAt),
          isNotNull(accounts.pennyChallenge)
        )
      );
    return c.json({
      user: c.get('user'),
      hasDailySavers: rows.some(
        (row) =>
          row.challenge &&
          typeof row.challenge === 'object' &&
          'enabled' in row.challenge &&
          row.challenge.enabled === true
      ),
    });
  });

  registerSavingsRoutes(app);
  registerPennyChallengeRoutes(app);
  registerActivityRoutes(app);
  registerCreditRoutes(app);
  registerReferenceRoutes(app);
  registerInterestRoutes(app);
  registerPsaRoutes(app);
  registerPlanningRoutes(app);
  registerRolloverRoutes(app);
  registerSpendingRoutes(app);
  registerBillRoutes(app);
  registerCashflowRoutes(app);
  registerNetWorthRoutes(app);
  registerDataRoutes(app);
  registerIncomeRoutes(app);
  registerReportRoutes(app);
  registerNotificationRoutes(app, getDeps);
  registerTokenRoutes(app, getDeps);
  registerMcpRoutes(app);

  app.onError((error, c) => {
    const requestId = c.get('requestId');
    const code = error instanceof HttpError ? errorCodeForStatus(error.status) : 'INTERNAL_ERROR';
    const response =
      error instanceof HttpError
        ? c.json(
            error.issues === undefined
              ? { error: error.message, code, requestId }
              : { error: error.message, code, requestId, issues: error.issues },
            error.status
          )
        : c.json({ error: 'Internal error', code, requestId }, 500);
    if (!(error instanceof HttpError))
      console.error(JSON.stringify({ level: 'error', event: 'request_error', requestId, name: error instanceof Error ? error.name : 'error' }));
    applySecurityHeaders(response.headers);
    if (requestId) response.headers.set('X-Request-Id', requestId);
    return response;
  });

  return app;
}

function authFromDeps(
  deps: AppDeps,
  db: unknown,
  loginEmail: () => string
): FinanceAuth {
  return createAuth({
    db,
    secret: deps.secret,
    loginEmail,
    baseURL: deps.webOrigin,
    secureCookies: deps.secureCookies,
    rateLimit: deps.rateLimit,
  });
}

async function magicLinkEmail(
  db: FinanceAuthDb,
  identifier: string
): Promise<string | null> {
  const [row] = await db
    .select({ value: verification.value })
    .from(verification)
    .where(eq(verification.identifier, identifier))
    .limit(1);
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.value) as { email?: unknown };
    return typeof parsed.email === 'string'
      ? normalizeEmail(parsed.email)
      : null;
  } catch {
    return null;
  }
}

function requestHeaders(incoming: Headers, webOrigin: string): Headers {
  const headers = new Headers(incoming);
  if (!headers.get('origin')) headers.set('origin', webOrigin);
  return headers;
}

function isPublic(path: string): boolean {
  return path === '/api/health' || path === '/api/agent-guide' || path.startsWith('/api/auth');
}

function errorCodeForStatus(status: number): string {
  switch (status) {
    case 400: return 'BAD_REQUEST';
    case 401: return 'UNAUTHORIZED';
    case 403: return 'FORBIDDEN';
    case 404: return 'NOT_FOUND';
    case 409: return 'CONFLICT';
    default: return 'INTERNAL_ERROR';
  }
}

export const app = createApp((env) => {
  const webOrigin = env.WEB_ORIGIN || 'https://finance.humza.website';
  const rateLimit = env.RATE_LIMIT
    ? kvRateLimitStore(env.RATE_LIMIT)
    : localRateLimit;
  return {
    openDb: () => createAuthDb(env.DATABASE_URL),
    secret: env.BETTER_AUTH_SECRET,
    tokenEncryptionKey: env.TOKEN_ENCRYPTION_KEY,
    tokenEncryptionKeyPrevious: env.TOKEN_ENCRYPTION_KEY_PREVIOUS,
    resendApiKey: env.RESEND_API_KEY,
    webOrigin,
    secureCookies: webOrigin.startsWith('https://'),
    rateLimit,
    sendEmail: (message) => sendLoginEmail(env.RESEND_API_KEY, message),
    vapid: vapidFromEnv(env),
    testOtpHook: testOtpHookEnabled(env),
  };
});

async function recordSuccessfulLogin(
  db: FinanceAuthDb,
  path: string,
  method: string,
  response: Response,
  ip: string
): Promise<void> {
  const otpSignIn = method === 'POST' && path === '/api/auth/sign-in/email-otp';
  const magicLink =
    method === 'GET' && path.startsWith('/api/auth/magic-link/verify');
  const passkeySignIn = method === 'POST' && path === PASSKEY_PATHS.signIn;
  if (!otpSignIn && !magicLink && !passkeySignIn) return;
  if (!response.ok && response.status !== 302) return;
  let userId: string | null = null;
  if (otpSignIn || passkeySignIn) {
    const body = (await response
      .clone()
      .json()
      .catch(() => null)) as {
      user?: { id?: unknown };
      session?: { userId?: unknown };
    } | null;
    if (typeof body?.user?.id === 'string') userId = body.user.id;
    else if (typeof body?.session?.userId === 'string')
      userId = body.session.userId;
    if (!userId) return;
  }
  try {
    await recordAudit(db, {
      userId,
      action: 'login',
      entity: 'session',
      detail: {
        method: otpSignIn ? 'otp' : passkeySignIn ? 'passkey' : 'magic-link',
      },
      ip,
    });
  } catch (error) {
    console.error(
      'audit failed',
      error instanceof Error ? error.name : 'error'
    );
  }
}
