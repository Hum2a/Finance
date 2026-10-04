import { registerIncomeRoutes } from './income/routes';
import { registerReportRoutes } from './reports/routes';
import { createAuthDb, type FinanceAuthDb } from '@finance/db';
import {
  LOGIN_MESSAGE,
  RATE_LIMIT_MESSAGE,
  applySecurityHeaders,
  healthResponseSchema,
  loginRequestSchema,
} from '@finance/shared';
import { Hono } from 'hono';
import { recordAudit, recordOtpRequested } from './audit';
import { isAllowedEmail, normalizeEmail } from './auth/allowlist';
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
import { readTestOtp, rememberTestOtp, testOtpHookEnabled } from './auth/test-otp';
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
import { registerNetWorthRoutes } from './net-worth/routes';
import { registerNotificationRoutes } from './notifications/routes';
import type { NotificationEmail } from './notifications/email';

export type ApiBindings = {
  DATABASE_URL: string;
  RESEND_API_KEY: string;
  BETTER_AUTH_SECRET: string;
  ALLOWED_EMAIL: string;
  WEB_ORIGIN?: string;
  OTP_TEST_HOOK?: string;
  RATE_LIMIT?: KVNamespace;
};

type AppVars = {
  user: { id: string; email: string; name: string };
  db: FinanceAuthDb;
  /** Set by a route that streams its body; the pool closes when the stream ends. */
  keepDbOpen?: boolean;
};

export type ApiEnv = { Bindings: ApiBindings; Variables: AppVars };

type OpenedDb = {
  db: FinanceAuthDb;
  end?: () => Promise<void>;
};

export type AppDeps = {
  openDb: () => OpenedDb;
  secret: string;
  allowedEmail: string;
  resendApiKey: string;
  webOrigin: string;
  secureCookies: boolean;
  rateLimit: RateLimitStore;
  sendEmail: (message: LoginEmail) => Promise<void>;
  sendNotification?: (to: string, email: NotificationEmail, idempotencyKey: string) => Promise<void>;
  /** Local http only. Production createApp leaves this off. */
  testOtpHook?: boolean;
};

const localRateLimit = memoryRateLimitStore();

export function createApp(getDeps: (env: ApiBindings) => AppDeps) {
  const app = new Hono<ApiEnv>();

  app.use('*', async (c, next) => {
    try {
      await next();
    } finally {
      applySecurityHeaders(c.res.headers);
    }
  });

  app.get('/api/health', (c) => {
    const body = healthResponseSchema.parse({ ok: true as const });
    return c.json(body);
  });

  app.post('/api/auth/login/request', async (c) => {
    const parsed = loginRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ message: 'Enter a valid email address.' }, 400);
    }

    const email = normalizeEmail(parsed.data.email);
    const deps = getDeps(c.env);
    const limit = await consumeOtpRequest(deps.rateLimit, clientIp(c.req.raw.headers), email);
    if (limit === 'limited') {
      return c.json({ message: RATE_LIMIT_MESSAGE }, 429);
    }
    if (!isAllowedEmail(email, deps.allowedEmail)) {
      return c.json({ message: LOGIN_MESSAGE });
    }

    const opened = deps.openDb();
    const draft: LoginDraft = {
      sent: false,
      send: (input) => deps.sendEmail({ to: email, otp: input.otp, url: input.url }),
    };
    try {
      const auth = authFromDeps(deps, opened.db);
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
      console.error('login email failed', error instanceof Error ? error.name : 'error');
    } finally {
      if (draft.otp && deps.testOtpHook) rememberTestOtp(email, draft.otp);
      if (draft.otp) {
        try {
          await recordOtpRequested(opened.db, email, clientIp(c.req.raw.headers));
        } catch (error) {
          console.error('audit failed', error instanceof Error ? error.name : 'error');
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
    const opened = deps.openDb();
    try {
      const auth = authFromDeps(deps, opened.db);
      // Passkey changes are audited against the signed-in user, read before the change.
      const changingPasskey = c.req.path === PASSKEY_PATHS.register || c.req.path === PASSKEY_PATHS.remove;
      const before = changingPasskey ? await auth.api.getSession({ headers: c.req.raw.headers }).catch(() => null) : null;
      const response = await auth.handler(c.req.raw);
      await recordSuccessfulLogin(opened.db, c.req.path, c.req.method, response, clientIp(c.req.raw.headers));
      if (before && response.ok)
        await recordAudit(opened.db, {
          userId: before.user.id,
          action: c.req.path === PASSKEY_PATHS.register ? 'passkey_added' : 'passkey_removed',
          entity: 'passkey',
          ip: clientIp(c.req.raw.headers),
        }).catch((error) => console.error('audit failed', error instanceof Error ? error.name : 'error'));
      return response;
    } finally {
      await opened.end?.();
    }
  });

  app.use('/api/*', async (c, next) => {
    if (isPublic(c.req.path)) return next();
    if (!c.req.header('cookie')) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const deps = getDeps(c.env);
    const opened = deps.openDb();
    let release = opened.end;
    try {
      const auth = authFromDeps(deps, opened.db);
      let session: Awaited<ReturnType<typeof auth.api.getSession>> | null = null;
      try {
        session = await auth.api.getSession({ headers: c.req.raw.headers });
      } catch {
        return c.json({ error: 'Unauthorized' }, 401);
      }
      if (!session) return c.json({ error: 'Unauthorized' }, 401);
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
        c.res = new Response(body.pipeThrough(new TransformStream({ flush: () => end() })), c.res);
      }
    } finally {
      await release?.();
    }
  });

  app.get('/api/me', (c) => {
    return c.json({ user: c.get('user') });
  });

  registerSavingsRoutes(app);
  registerActivityRoutes(app);
  registerCreditRoutes(app);
  registerReferenceRoutes(app);
  registerInterestRoutes(app);
  registerPsaRoutes(app);
  registerPlanningRoutes(app);
  registerRolloverRoutes(app);
  registerSpendingRoutes(app);
  registerNetWorthRoutes(app);
  registerDataRoutes(app);
  registerIncomeRoutes(app);
  registerReportRoutes(app);
  registerNotificationRoutes(app, getDeps);

  app.onError((error, c) => {
    const response =
      error instanceof HttpError
        ? c.json(
            error.issues === undefined ? { error: error.message } : { error: error.message, issues: error.issues },
            error.status,
          )
        : c.json({ error: 'Internal error' }, 500);
    if (!(error instanceof HttpError)) console.error(error instanceof Error ? error.name : 'error');
    applySecurityHeaders(response.headers);
    return response;
  });

  return app;
}

function authFromDeps(deps: AppDeps, db: unknown): FinanceAuth {
  return createAuth({
    db,
    secret: deps.secret,
    allowedEmail: deps.allowedEmail,
    baseURL: deps.webOrigin,
    secureCookies: deps.secureCookies,
    rateLimit: deps.rateLimit,
  });
}

function requestHeaders(incoming: Headers, webOrigin: string): Headers {
  const headers = new Headers(incoming);
  if (!headers.get('origin')) headers.set('origin', webOrigin);
  return headers;
}

function isPublic(path: string): boolean {
  return path === '/api/health' || path.startsWith('/api/auth');
}

export const app = createApp((env) => {
  const webOrigin = env.WEB_ORIGIN || 'https://finance.humza.website';
  const rateLimit = env.RATE_LIMIT ? kvRateLimitStore(env.RATE_LIMIT) : localRateLimit;
  return {
    openDb: () => createAuthDb(env.DATABASE_URL),
    secret: env.BETTER_AUTH_SECRET,
    allowedEmail: env.ALLOWED_EMAIL,
    resendApiKey: env.RESEND_API_KEY,
    webOrigin,
    secureCookies: webOrigin.startsWith('https://'),
    rateLimit,
    sendEmail: (message) => sendLoginEmail(env.RESEND_API_KEY, message),
    testOtpHook: testOtpHookEnabled(env),
  };
});

async function recordSuccessfulLogin(
  db: FinanceAuthDb,
  path: string,
  method: string,
  response: Response,
  ip: string,
): Promise<void> {
  const otpSignIn = method === 'POST' && path === '/api/auth/sign-in/email-otp';
  const magicLink = method === 'GET' && path.startsWith('/api/auth/magic-link/verify');
  const passkeySignIn = method === 'POST' && path === PASSKEY_PATHS.signIn;
  if (!otpSignIn && !magicLink && !passkeySignIn) return;
  if (!response.ok && response.status !== 302) return;
  let userId: string | null = null;
  if (otpSignIn || passkeySignIn) {
    const body = (await response.clone().json().catch(() => null)) as
      | { user?: { id?: unknown }; session?: { userId?: unknown } }
      | null;
    if (typeof body?.user?.id === 'string') userId = body.user.id;
    else if (typeof body?.session?.userId === 'string') userId = body.session.userId;
    if (!userId) return;
  }
  try {
    await recordAudit(db, {
      userId,
      action: 'login',
      entity: 'session',
      detail: { method: otpSignIn ? 'otp' : passkeySignIn ? 'passkey' : 'magic-link' },
      ip,
    });
  } catch (error) {
    console.error('audit failed', error instanceof Error ? error.name : 'error');
  }
}
