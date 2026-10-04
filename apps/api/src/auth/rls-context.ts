import { normalizeEmail } from './allowlist';
import { sessionTokenFromRequest, signedCookie } from './session-cookie';
import type { RlsContext } from '@finance/db';

const PASSKEY_COOKIE = 'better-auth.better-auth-passkey';

/** Auth-table context for one request. Missing fields are cleared by setRlsContext. */
export async function authRlsContext(request: Request, secret: string): Promise<RlsContext> {
  const url = new URL(request.url);
  const path = url.pathname;
  const ctx: RlsContext = {
    sessionToken: await sessionTokenFromRequest(request, secret),
  };

  if (path.includes('/passkey/')) {
    ctx.authScope = 'passkey';
    ctx.verificationIdentifier = await signedCookie(request, PASSKEY_COOKIE, secret);
    if (request.method === 'POST') {
      const body = (await request.clone().json().catch(() => null)) as { response?: { id?: unknown } } | null;
      if (typeof body?.response?.id === 'string') ctx.passkeyCredential = body.response.id;
    }
  }

  if (path.includes('/magic-link/verify')) {
    const token = url.searchParams.get('token');
    if (token) ctx.verificationIdentifier = `magic-link:${token}`;
    ctx.auditPreUser = true;
  }

  if (
    request.method === 'POST' &&
    (path.endsWith('/sign-in/email-otp') ||
      path.endsWith('/email-otp/send-verification-otp') ||
      path.endsWith('/sign-in/magic-link'))
  ) {
    const body = (await request.clone().json().catch(() => null)) as { email?: unknown } | null;
    if (typeof body?.email === 'string') ctx.loginEmail = normalizeEmail(body.email);
  }

  return ctx;
}
