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
export async function encryptToken(secret: string, token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(secret), enc.encode(token));
  return `${b64url(iv)}.${b64url(new Uint8Array(ct))}`;
}
export async function decryptToken(secret: string, ciphertext: string): Promise<string> {
  const [iv, ct] = ciphertext.split('.');
  if (!iv || !ct) throw new Error('bad ciphertext');
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64url(iv) }, await key(secret), unb64url(ct));
  return new TextDecoder().decode(plain);
}
