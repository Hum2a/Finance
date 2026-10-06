const algorithm = { name: 'HMAC', hash: 'SHA-256' } as const;

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

async function unsign(value: string, secret: string): Promise<string | null> {
  const signatureStart = value.lastIndexOf('.');
  if (signatureStart < 1) return null;
  const signedValue = value.slice(0, signatureStart);
  const signature = value.slice(signatureStart + 1);
  if (!/^[A-Za-z0-9+/]{43}=$/.test(signature)) return null;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    algorithm,
    false,
    ['verify']
  );
  const bytes = Uint8Array.from(atob(signature), (char) => char.charCodeAt(0));
  const valid = await crypto.subtle.verify(
    algorithm,
    key,
    bytes,
    new TextEncoder().encode(signedValue)
  );
  return valid ? signedValue : null;
}

/** Raw Better Auth session token, or null when the cookie is missing or unsigned. */
export async function sessionTokenFromRequest(
  request: Request,
  secret: string
): Promise<string | null> {
  const header = request.headers.get('cookie');
  const value =
    readCookie(header, '__Secure-better-auth.session_token') ??
    readCookie(header, 'better-auth.session_token');
  if (!value) return null;
  return unsign(value, secret);
}

export async function signedCookie(
  request: Request,
  name: string,
  secret: string
): Promise<string | null> {
  const header = request.headers.get('cookie');
  const value =
    readCookie(header, `__Secure-${name}`) ?? readCookie(header, name);
  if (!value) return null;
  return unsign(value, secret);
}
