import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { betterAuth } from 'better-auth';
import { emailOTP, magicLink } from 'better-auth/plugins';
import { passkey } from '@better-auth/passkey';
import { authSchema } from '@finance/db';
import { LOGIN_MESSAGE, RATE_LIMIT_MESSAGE } from '@finance/shared';
import { isAllowedEmail } from './allowlist';
import { clientIp, consumeOtpRequest, type RateLimitStore } from './rate-limit';
import { currentLoginDraft, noteLoginLink, noteLoginOtp } from './draft';
import { consumePasskeyAttempt, relyingParty } from './passkey';

const NINETY_DAYS_SECONDS = 60 * 60 * 24 * 90;
const TEN_MINUTES_SECONDS = 10 * 60;

export type CreateAuthOptions = {
  db: unknown;
  secret: string;
  allowedEmail: string;
  baseURL: string;
  secureCookies: boolean;
  rateLimit: RateLimitStore;
};

type SessionUser = { id: string; email: string; name: string };

export type FinanceAuth = {
  handler: (request: Request) => Promise<Response>;
  api: {
    getSession: (input: { headers: Headers }) => Promise<{ user: SessionUser } | null>;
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
    trustedOrigins: [...new Set([options.baseURL, ...party.origins])],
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
      updateAge: 1,
    },
    advanced: {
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
            if (!isAllowedEmail(String(user.email), options.allowedEmail)) {
              return false;
            }
            const email = String(user.email).trim().toLowerCase();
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
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
          const path = ctx.path ?? '';
          const body = ctx.body as { email?: unknown } | undefined;
          const email = typeof body?.email === 'string' ? body.email : '';
          const headers = ctx.headers instanceof Headers ? ctx.headers : new Headers();

          if (isOtpSendPath(path) && !currentLoginDraft()) {
            if (email) {
              const limit = await consumeOtpRequest(options.rateLimit, clientIp(headers), email);
              if (limit === 'limited') {
                throw new APIError('TOO_MANY_REQUESTS', { message: RATE_LIMIT_MESSAGE });
              }
            }
            throw new APIError('BAD_REQUEST', { message: LOGIN_MESSAGE });
          }

          // Passkey sign-in shares the OTP limiter, keyed by IP.
          if (path.includes('/passkey/verify-authentication')) {
            const limit = await consumePasskeyAttempt(options.rateLimit, clientIp(headers));
            if (limit === 'limited') throw new APIError('TOO_MANY_REQUESTS', { message: RATE_LIMIT_MESSAGE });
          }

          if (
            path.includes('/sign-in/email-otp') &&
            email &&
            !isAllowedEmail(email, options.allowedEmail)
          ) {
            throw new APIError('BAD_REQUEST', { message: 'Invalid OTP' });
          }
        }),
    },
    plugins: [
      // Registration needs a fresh session, so only the signed-in allowed user can add one;
      // a passkey never creates a user (user creation still runs the allowlist hook).
      passkey({ rpID: party.rpID, rpName: party.rpName, origin: party.origins }),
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
    path.includes('/email-otp/send-verification-otp') || path.includes('/sign-in/magic-link')
  );
}