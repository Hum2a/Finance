const enc = new TextEncoder();
function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function unb64url(value: string): Uint8Array {
  const padded = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
export function generateToken(): string {
  return `fin_live_${b64url(crypto.getRandomValues(new Uint8Array(32)))}`;
}
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function key(secret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.digest('SHA-256', enc.encode(`${secret}:finance-api-token-v1`));
  return crypto.subtle.importKey('raw', material, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export type TokenKeyEntry = { id: string; secret: string };
export type TokenKeyring = {
  /** Active key used for all new encryptions and rewraps. */
  current: TokenKeyEntry;
  /** Older keys accepted only for decryption/rewrapping (never new encryptions). */
  previous: TokenKeyEntry[];
};

/** Short, non-reversible key identifier for `v2.<keyId>.<iv>.<ct>` envelopes. */
export async function tokenKeyId(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`${secret}:finance-api-token-key-id-v2`));
  return `k${[...new Uint8Array(digest)].slice(0, 4).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Build a keyring from optional dedicated encryption keys, falling back to `BETTER_AUTH_SECRET`
 * when `TOKEN_ENCRYPTION_KEY` is not yet configured. Keeps rotation backwards-compatible.
 */
export async function buildTokenKeyring(options: {
  authSecret: string;
  tokenEncryptionKey?: string | undefined;
  tokenEncryptionKeyPrevious?: string | undefined;
}): Promise<TokenKeyring> {
  const primary = options.tokenEncryptionKey?.trim() || options.authSecret;
  const previousSecrets = [
    ...(options.tokenEncryptionKeyPrevious ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    // When a dedicated key is configured, keep authSecret as a decrypt-only fallback so existing
    // v1/auth-derived ciphertexts continue to decrypt and rewrap transparently.
    ...(options.tokenEncryptionKey?.trim() ? [options.authSecret] : []),
  ];
  const seen = new Set<string>([primary]);
  const previous: TokenKeyEntry[] = [];
  for (const s of previousSecrets) {
    if (seen.has(s)) continue;
    seen.add(s);
    previous.push({ id: await tokenKeyId(s), secret: s });
  }
  return {
    current: { id: await tokenKeyId(primary), secret: primary },
    previous,
  };
}

async function resolveKeyring(secretOrRing: string | TokenKeyring): Promise<TokenKeyring> {
  if (typeof secretOrRing !== 'string') return secretOrRing;
  return { current: { id: await tokenKeyId(secretOrRing), secret: secretOrRing }, previous: [] };
}

/** Encrypts a token with the active key using the versioned `v2.<keyId>.<iv>.<ct>` envelope. */
export async function encryptToken(secretOrRing: string | TokenKeyring, token: string): Promise<string> {
  const ring = await resolveKeyring(secretOrRing);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(ring.current.secret), enc.encode(token));
  return `v2.${ring.current.id}.${b64url(iv)}.${b64url(new Uint8Array(ct))}`;
}

/** Returns true for legacy `<iv>.<ct>` ciphertexts or `v2.*` envelopes encrypted with an older key. */
export function needsTokenRewrap(ciphertext: string, currentKeyId: string): boolean {
  const parts = ciphertext.split('.');
  if (parts.length === 2) return true;
  if (parts.length === 4 && parts[0] === 'v2') return parts[1] !== currentKeyId;
  return true;
}

/**
 * Decrypts a token ciphertext in either `v2.<keyId>.<iv>.<ct>` or legacy `<iv>.<ct>` format.
 * Tries the matching key ID first, then falls back through previous keys so rotations stay safe.
 */
export async function decryptToken(secretOrRing: string | TokenKeyring, ciphertext: string): Promise<string> {
  const ring = await resolveKeyring(secretOrRing);
  const parts = ciphertext.split('.');
  let iv: string | undefined;
  let ct: string | undefined;
  let hintId: string | undefined;

  if (parts.length === 4 && parts[0] === 'v2') {
    [, hintId, iv, ct] = parts;
  } else if (parts.length === 2) {
    [iv, ct] = parts;
  } else {
    throw new Error('bad ciphertext');
  }
  if (!iv || !ct) throw new Error('bad ciphertext');

  const ivBytes = unb64url(iv);
  const ctBytes = unb64url(ct);
  const allKeys = [ring.current, ...ring.previous];
  const ordered = hintId
    ? [...allKeys.filter((k) => k.id === hintId), ...allKeys.filter((k) => k.id !== hintId)]
    : allKeys;

  let lastError: unknown;
  for (const entry of ordered) {
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, await key(entry.secret), ctBytes);
      return new TextDecoder().decode(plain);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('failed to decrypt token');
}

/** Decrypts with any configured key and re-encrypts with `ring.current` when needed. */
export async function rewrapToken(
  ring: TokenKeyring,
  ciphertext: string,
): Promise<{ plaintext: string; ciphertext: string; rewrapped: boolean; toKeyId: string }> {
  const plaintext = await decryptToken(ring, ciphertext);
  if (!needsTokenRewrap(ciphertext, ring.current.id)) {
    return { plaintext, ciphertext, rewrapped: false, toKeyId: ring.current.id };
  }
  return {
    plaintext,
    ciphertext: await encryptToken(ring, plaintext),
    rewrapped: true,
    toKeyId: ring.current.id,
  };
}
