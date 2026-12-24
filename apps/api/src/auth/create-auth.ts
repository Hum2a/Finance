import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { betterAuth } from 'better-auth';
import { emailOTP, magicLink } from 'better-auth/plugins';
import { passkey } from '@better-auth/passkey';
import { authSchema, setRlsUser, type FinanceAuthDb } from '@finance/db';
import { LOGIN_MESSAGE, RATE_LIMIT_MESSAGE } from '@finance/shared';
import { normalizeEmail } from './allowlist';
import { clientIp, consumeOtpRequest, type RateLimitStore } from './rate-limit';
import { currentLoginDraft, noteLoginLink, noteLoginOtp } from './draft';
import {
  authTrustedOrigins,
  consumePasskeyAttempt,
  relyingParty,
} from './passkey';

const NINETY_DAYS_SECONDS = 60 * 60 * 24 * 90;
const TEN_MINUTES_SECONDS = 10 * 60;

export type CreateAuthOptions = {
  db: unknown;
  secret: string;
  /** Email this request may create an account for. Empty blocks user creation. */
  loginEmail: () => string;
  baseURL: string;
  secureCookies: boolean;
  rateLimit: RateLimitStore;
};

type SessionUser = { id: string; email: string; name: string };
type SessionInfo = { id?: string; createdAt?: Date | string };
type SessionInput = { headers: Headers; query?: { disableRefresh?: boolean } };

export type FinanceAuth = {
  handler: (request: Request) => Promise<Response>;
  api: {
    getSession: {
      (input: SessionInput): Promise<{ user: SessionUser; session?: SessionInfo } | null>;
      (input: SessionInput & { returnHeaders: true }): Promise<{
        response: { user: SessionUser; session?: SessionInfo } | null;
        headers: Headers;
      }>;
    };
    sendVerificationOTP: (input: {
      body: { email: string; type: 'sign-in' };
      headers: Headers;
    }) => Promise<unknown>;
    signInMagicLink: (input: {
      body: { email: string; callbackURL: string };
      headers: Headers;
    }) => Promise<unknown>;
  };
};

export function createAuth(options: CreateAuthOptions): FinanceAuth {
  const secure = options.secureCookies;
  const party = relyingParty(options.baseURL);

  return betterAuth({
    secret: options.secret,
    baseURL: options.baseURL,
    basePath: '/api/auth',
    trustedOrigins: authTrustedOrigins(options.baseURL),
    database: drizzleAdapter(options.db as never, {
      provider: 'pg',
      schema: authSchema,
    }),
    emailAndPassword: {
      enabled: false,
    },
    rateLimit: {
      enabled: false,
    },
    session: {
      expiresIn: NINETY_DAYS_SECONDS,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      // Better Auth skips the origin check in tests unless this is set explicitly.
      disableOriginCheck: false,
      useSecureCookies: secure,
      defaultCookieAttributes: {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const email = normalizeEmail(String(user.email));
            // A passkey request never sets this, so a passkey cannot create a user.
            if (!email || options.loginEmail() !== email) return false;
            return {
              data: {
                ...user,
                email,
                name: user.name?.trim() ? user.name : email,
              },
            };
          },
        },
      },
      account: {
        create: {
          before: async (account) => {
            if (account.userId)
              await setRlsUser(options.db as FinanceAuthDb, account.userId);
            return { data: account };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            if (session.userId)
              await setRlsUser(options.db as FinanceAuthDb, session.userId);
            return { data: session };
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const path = ctx.path ?? '';
        const body = ctx.body as { email?: unknown } | undefined;
        const email = typeof body?.email === 'string' ? body.email : '';
        const headers =
          ctx.headers instanceof Headers ? ctx.headers : new Headers();

        if (isOtpSendPath(path) && !currentLoginDraft()) {
          if (email) {
            const limit = await consumeOtpRequest(
              options.rateLimit,
              clientIp(headers),
              email
            );
            if (limit === 'limited') {
              throw new APIError('TOO_MANY_REQUESTS', {
                message: RATE_LIMIT_MESSAGE,
              });
            }
          }
          throw new APIError('BAD_REQUEST', { message: LOGIN_MESSAGE });
        }

        // Passkey sign-in shares the OTP limiter, keyed by IP.
        if (path.includes('/passkey/verify-authentication')) {
          const limit = await consumePasskeyAttempt(
            options.rateLimit,
            clientIp(headers)
          );
          if (limit === 'limited')
            throw new APIError('TOO_MANY_REQUESTS', {
              message: RATE_LIMIT_MESSAGE,
            });
        }
      }),
    },
    plugins: [
      // Registration needs a fresh session. User creation stays on the code and
      // magic-link path, so a passkey never creates a user.
      passkey({
        rpID: party.rpID,
        rpName: party.rpName,
        origin: party.origins,
      }),
      emailOTP({
        otpLength: 6,
        expiresIn: TEN_MINUTES_SECONDS,
        allowedAttempts: 5,
        disableSignUp: false,
        rateLimit: { window: 60, max: 30 },
        async sendVerificationOTP({ otp, type }) {
          if (type !== 'sign-in') return;
          noteLoginOtp(otp);
        },
      }),
      magicLink({
        expiresIn: TEN_MINUTES_SECONDS,
        disableSignUp: false,
        async sendMagicLink({ url }) {
          noteLoginLink(url);
        },
      }),
    ],
  }) as unknown as FinanceAuth;
}

function isOtpSendPath(path: string): boolean {
  return (
    path.includes('/email-otp/send-verification-otp') ||
    path.includes('/sign-in/magic-link')
  );
}
