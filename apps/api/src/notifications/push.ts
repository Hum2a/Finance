import {
  isAllowedPushEndpoint,
  pushPayloadSchema,
  type PushPayload,
} from '@finance/shared';

/**
 * Web Push delivery (PRJ-2090): RFC 8292 VAPID + RFC 8291 aes128gcm
 * payload encryption, implemented on WebCrypto so it runs in the Worker
 * with no dependency. Keys come from Worker secrets
 * VAPID_PUBLIC_KEY (65-byte uncompressed P-256 point, base64url) and
 * VAPID_PRIVATE_KEY (32-byte scalar, base64url); generate a pair with
 * `npm run vapid:generate`, which writes them to local secret files
 * without printing values. Rotating the pair invalidates every existing
 * browser subscription.
 */

export type VapidKeys = { publicKey: string; privateKey: string };

export type PushSubscriptionRecord = {
  id: string;
  endpoint: string;
  p256dh: string;
  authSecret: string;
};

export type PushSendResult = {
  sent: number;
  failed: number;
  /** Subscription ids the push service reported gone (404/410). */
  goneIds: string[];
};

const RECORD_SIZE = 4096;

export function vapidFromEnv(env: {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
}): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  if (!isValidVapidPublicKey(publicKey) || !isValidVapidPrivateKey(privateKey))
    return null;
  return { publicKey, privateKey };
}

export function isValidVapidPublicKey(value: string): boolean {
  const bytes = decodeBase64Url(value);
  return bytes !== null && bytes.length === 65 && bytes[0] === 0x04;
}

export function isValidVapidPrivateKey(value: string): boolean {
  const bytes = decodeBase64Url(value);
  return bytes !== null && bytes.length === 32;
}

/** Validates a browser subscription's keys decode to the RFC 8291 sizes. */
export function isValidSubscriptionKeys(
  p256dh: string,
  authSecret: string
): boolean {
  const point = decodeBase64Url(p256dh);
  const auth = decodeBase64Url(authSecret);
  return (
    point !== null &&
    point.length === 65 &&
    point[0] === 0x04 &&
    auth !== null &&
    auth.length === 16
  );
}

export function decodeBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const binary = atob(padded);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

/**
 * RFC 8291 single-record aes128gcm body:
 * salt(16) || record size(4) || key id length(1) || ephemeral public key ||
 * ciphertext(payload || 0x02 padding delimiter).
 */
export async function encryptPushPayload(
  subscription: Pick<PushSubscriptionRecord, 'p256dh' | 'authSecret'>,
  payload: Uint8Array
): Promise<Uint8Array> {
  const uaPublic = decodeBase64Url(subscription.p256dh);
  const authSecret = decodeBase64Url(subscription.authSecret);
  if (!uaPublic || uaPublic.length !== 65 || !authSecret)
    throw new Error('Invalid push subscription keys.');
  if (payload.length > RECORD_SIZE - 17)
    throw new Error('Push payload is too large for one record.');

  const ephemeral = (await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  )) as CryptoKeyPair;
  const asPublic = new Uint8Array(
    (await crypto.subtle.exportKey('raw', ephemeral.publicKey)) as ArrayBuffer
  );
  const uaKey = await crypto.subtle.importKey(
    'raw',
    uaPublic as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      // Workers types spell this $public; the runtime parameter is `public`.
      { name: 'ECDH', public: uaKey } as SubtleCryptoDeriveKeyAlgorithm,
      ephemeral.privateKey,
      256
    )
  );
  const encoder = new TextEncoder();
  const keyInfo = concat([
    encoder.encode('WebPush: info\0'),
    uaPublic,
    asPublic,
  ]);
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(
    salt,
    ikm,
    encoder.encode('Content-Encoding: aes128gcm\0'),
    16
  );
  const nonce = await hkdf(
    salt,
    ikm,
    encoder.encode('Content-Encoding: nonce\0'),
    12
  );
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, [
    'encrypt',
  ]);
  const plaintext = concat([payload, new Uint8Array([0x02])]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plaintext)
  );
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = asPublic.length;
  return concat([header, asPublic, ciphertext]);
}

/** RFC 8292 VAPID JWT (ES256), audience-bound to the push service origin. */
export async function vapidAuthorization(
  keys: VapidKeys,
  endpoint: string,
  subject: string,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<string> {
  const publicBytes = decodeBase64Url(keys.publicKey);
  const privateBytes = decodeBase64Url(keys.privateKey);
  if (!publicBytes || publicBytes.length !== 65 || !privateBytes)
    throw new Error('Invalid VAPID keys.');
  const encoder = new TextEncoder();
  const header = encodeBase64Url(
    encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
  );
  const claims = encodeBase64Url(
    encoder.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        // Push services reject expiries more than 24h out; 12h is ample.
        exp: nowSeconds + 12 * 60 * 60,
        sub: subject,
      })
    )
  );
  const signingInput = `${header}.${claims}`;
  const jwk: JsonWebKey = {
    kty: 'EC',
    crv: 'P-256',
    x: encodeBase64Url(publicBytes.slice(1, 33)),
    y: encodeBase64Url(publicBytes.slice(33, 65)),
    d: encodeBase64Url(privateBytes),
  };
  const signingKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      signingKey,
      encoder.encode(signingInput)
    )
  );
  return `vapid t=${signingInput}.${encodeBase64Url(signature)}, k=${keys.publicKey}`;
}

/**
 * Sends one payload to every subscription. A 404/410 means the browser
 * subscription is gone for good; the caller deletes those rows. Other
 * failures are counted, never thrown with endpoint or key material.
 */
export async function sendPush(
  keys: VapidKeys,
  subscriptions: readonly PushSubscriptionRecord[],
  payloadInput: PushPayload,
  options: {
    subject: string;
    fetchFn?: typeof fetch;
    ttlSeconds?: number;
  }
): Promise<PushSendResult> {
  const payload = pushPayloadSchema.parse(payloadInput);
  const body = new TextEncoder().encode(JSON.stringify(payload));
  const fetchFn = options.fetchFn ?? fetch;
  const result: PushSendResult = { sent: 0, failed: 0, goneIds: [] };
  for (const subscription of subscriptions) {
    if (!isAllowedPushEndpoint(subscription.endpoint)) {
      result.failed += 1;
      continue;
    }
    try {
      const encrypted = await encryptPushPayload(subscription, body);
      const response = await fetchFn(subscription.endpoint, {
        method: 'POST',
        headers: {
          Authorization: await vapidAuthorization(
            keys,
            subscription.endpoint,
            options.subject
          ),
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: String(options.ttlSeconds ?? 24 * 60 * 60),
          Urgency: 'normal',
        },
        body: encrypted,
      });
      if (response.status === 404 || response.status === 410)
        result.goneIds.push(subscription.id);
      else if (response.ok) result.sent += 1;
      else result.failed += 1;
    } catch {
      result.failed += 1;
    }
  }
  return result;
}
