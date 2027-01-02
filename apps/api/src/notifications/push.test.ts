import { describe, expect, it, vi } from 'vitest';
import {
  decodeBase64Url,
  encodeBase64Url,
  encryptPushPayload,
  isValidSubscriptionKeys,
  sendPush,
  vapidAuthorization,
  vapidFromEnv,
  type VapidKeys,
} from './push';

async function generateKeys(): Promise<{
  vapid: VapidKeys;
  subscription: { p256dh: string; authSecret: string };
  uaPrivate: CryptoKey;
  uaPublic: Uint8Array;
  authSecret: Uint8Array;
}> {
  const vapidPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const vapidJwk = await crypto.subtle.exportKey('jwk', vapidPair.privateKey);
  const vapidPublic = new Uint8Array(
    await crypto.subtle.exportKey('raw', vapidPair.publicKey)
  );
  const uaPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );
  const uaPublic = new Uint8Array(
    await crypto.subtle.exportKey('raw', uaPair.publicKey)
  );
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  return {
    vapid: {
      publicKey: encodeBase64Url(vapidPublic),
      privateKey: vapidJwk.d!,
    },
    subscription: {
      p256dh: encodeBase64Url(uaPublic),
      authSecret: encodeBase64Url(authSecret),
    },
    uaPrivate: uaPair.privateKey,
    uaPublic,
    authSecret,
  };
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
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
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info },
      key,
      length * 8
    )
  );
}

/** Receiver side of RFC 8291, written independently of the sender. */
async function decryptPushPayload(
  body: Uint8Array,
  uaPrivate: CryptoKey,
  uaPublic: Uint8Array,
  authSecret: Uint8Array
): Promise<string> {
  const salt = body.slice(0, 16);
  const recordSize = new DataView(body.buffer, body.byteOffset).getUint32(16);
  expect(recordSize).toBe(4096);
  const keyIdLength = body[20]!;
  const asPublic = body.slice(21, 21 + keyIdLength);
  const ciphertext = body.slice(21 + keyIdLength);
  const asKey = await crypto.subtle.importKey(
    'raw',
    asPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: asKey },
      uaPrivate,
      256
    )
  );
  const encoder = new TextEncoder();
  const ikm = await hkdf(
    authSecret,
    sharedSecret,
    concat([encoder.encode('WebPush: info\0'), uaPublic, asPublic]),
    32
  );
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
    'decrypt',
  ]);
  const plaintext = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      ciphertext
    )
  );
  // Strip the 0x02 padding delimiter and any zero padding after it.
  let end = plaintext.length;
  while (end > 0 && plaintext[end - 1] === 0) end -= 1;
  expect(plaintext[end - 1]).toBe(0x02);
  return new TextDecoder().decode(plaintext.slice(0, end - 1));
}

describe('web push encryption (RFC 8291)', () => {
  it('round-trips a payload the browser side can decrypt', async () => {
    const { subscription, uaPrivate, uaPublic, authSecret } =
      await generateKeys();
    const payload = JSON.stringify({
      title: 'Finance',
      body: '3 items need attention.',
      path: '/dashboard',
    });
    const body = await encryptPushPayload(
      subscription,
      new TextEncoder().encode(payload)
    );
    await expect(
      decryptPushPayload(body, uaPrivate, uaPublic, authSecret)
    ).resolves.toBe(payload);
  });

  it('rejects malformed subscription keys', async () => {
    const { subscription } = await generateKeys();
    expect(isValidSubscriptionKeys(subscription.p256dh, subscription.authSecret)).toBe(true);
    expect(isValidSubscriptionKeys('AAAA', subscription.authSecret)).toBe(false);
    expect(isValidSubscriptionKeys(subscription.p256dh, 'AAAA')).toBe(false);
    await expect(
      encryptPushPayload(
        { p256dh: 'AAAA', authSecret: subscription.authSecret },
        new Uint8Array([1])
      )
    ).rejects.toThrow('Invalid push subscription keys');
  });
});

describe('VAPID (RFC 8292)', () => {
  it('signs an audience-bound JWT verifiable with the public key', async () => {
    const { vapid } = await generateKeys();
    const header = await vapidAuthorization(
      vapid,
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://finance.humza.website',
      1_800_000_000
    );
    const match = /^vapid t=([\w-]+\.[\w-]+\.[\w-]+), k=([\w-]+)$/.exec(header);
    expect(match).not.toBeNull();
    expect(match![2]).toBe(vapid.publicKey);
    const [encodedHeader, encodedClaims, encodedSignature] =
      match![1]!.split('.');
    expect(
      JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedHeader!)!))
    ).toEqual({ typ: 'JWT', alg: 'ES256' });
    const claims = JSON.parse(
      new TextDecoder().decode(decodeBase64Url(encodedClaims!)!)
    );
    expect(claims.aud).toBe('https://fcm.googleapis.com');
    expect(claims.sub).toBe('https://finance.humza.website');
    expect(claims.exp).toBe(1_800_000_000 + 12 * 60 * 60);
    const publicKey = await crypto.subtle.importKey(
      'raw',
      decodeBase64Url(vapid.publicKey)!,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    await expect(
      crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        publicKey,
        decodeBase64Url(encodedSignature!)!,
        new TextEncoder().encode(`${encodedHeader}.${encodedClaims}`)
      )
    ).resolves.toBe(true);
  });

  it('stays unconfigured until both keys are present and well-formed', async () => {
    const { vapid } = await generateKeys();
    expect(vapidFromEnv({})).toBeNull();
    expect(vapidFromEnv({ VAPID_PUBLIC_KEY: vapid.publicKey })).toBeNull();
    expect(
      vapidFromEnv({
        VAPID_PUBLIC_KEY: 'AAAA',
        VAPID_PRIVATE_KEY: vapid.privateKey,
      })
    ).toBeNull();
    expect(
      vapidFromEnv({
        VAPID_PUBLIC_KEY: vapid.publicKey,
        VAPID_PRIVATE_KEY: vapid.privateKey,
      })
    ).toEqual(vapid);
  });
});

describe('sendPush', () => {
  it('counts sent, gone and failed without fetching disallowed hosts', async () => {
    const { vapid, subscription } = await generateKeys();
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('gone')) return new Response(null, { status: 410 });
      if (url.includes('broken')) return new Response(null, { status: 500 });
      return new Response(null, { status: 201 });
    });
    const result = await sendPush(
      vapid,
      [
        { id: 'ok', endpoint: 'https://fcm.googleapis.com/fcm/send/ok', ...subscription },
        { id: 'gone', endpoint: 'https://fcm.googleapis.com/fcm/send/gone', ...subscription },
        { id: 'broken', endpoint: 'https://web.push.apple.com/broken', ...subscription },
        { id: 'evil', endpoint: 'https://example.com/steal', ...subscription },
      ],
      { title: 'Finance', body: 'Hello', path: '/dashboard' },
      { subject: 'https://finance.humza.website', fetchFn: fetchFn as never }
    );
    expect(result).toEqual({ sent: 1, failed: 2, goneIds: ['gone'] });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    const [, init] = fetchFn.mock.calls[0]!;
    expect(init.headers).toMatchObject({
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
    });
    expect(String(init.headers.Authorization)).toMatch(/^vapid t=/);
  });
});
