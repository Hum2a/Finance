import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';

/**
 * Better Auth passkey endpoints under /api/auth/passkey. Registration needs a
 * fresh signed-in session; sign-in sets the same httpOnly session cookie as an
 * email code.
 */
export type Passkey = { id: string; name: string | null; createdAt: string | null };

function toPasskey(value: unknown): Passkey | null {
  if (!value || typeof value !== 'object' || !('id' in value) || typeof value.id !== 'string') return null;
  const row = value as { id: string; name?: unknown; createdAt?: unknown };
  return {
    id: row.id,
    name: typeof row.name === 'string' ? row.name : null,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : null,
  };
}

export const supportsPasskeys = () => browserSupportsWebAuthn();

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/auth/passkey/${path}`, {
    ...init,
    credentials: 'include',
    ...(init?.body ? { headers: { 'Content-Type': 'application/json' } } : {}),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
        ? body.message
        : 'The passkey request did not work.';
    throw new Error(message);
  }
  return body as T;
}

export async function registerPasskey(name: string): Promise<void> {
  const optionsJSON = await call<Parameters<typeof startRegistration>[0]['optionsJSON']>(
    `generate-register-options?${new URLSearchParams({ name })}`,
  );
  const response = await startRegistration({ optionsJSON });
  await call('verify-registration', { method: 'POST', body: JSON.stringify({ response, name }) });
}

export async function signInWithPasskey(): Promise<void> {
  const optionsJSON = await call<Parameters<typeof startAuthentication>[0]['optionsJSON']>('generate-authenticate-options');
  const response = await startAuthentication({ optionsJSON });
  await call('verify-authentication', { method: 'POST', body: JSON.stringify({ response }) });
}

export async function listPasskeys(): Promise<Passkey[]> {
  const body = await call<unknown>('list-user-passkeys');
  return (Array.isArray(body) ? body : []).flatMap((row) => toPasskey(row) ?? []);
}

export async function renamePasskey(id: string, name: string): Promise<void> {
  await call('update-passkey', { method: 'POST', body: JSON.stringify({ id, name }) });
}

export async function removePasskey(id: string): Promise<void> {
  await call('delete-passkey', { method: 'POST', body: JSON.stringify({ id }) });
}
