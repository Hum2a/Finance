import { describe, expect, it } from 'vitest';
import {
  isAllowedPushEndpoint,
  pushPayloadSchema,
  pushSubscriptionInputSchema,
} from './push';

const keys = {
  p256dh: 'B'.repeat(87),
  auth: 'A'.repeat(22),
};

describe('push endpoint allowlist', () => {
  it('accepts known push services and their subdomains', () => {
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/x')).toBe(true);
    expect(
      isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')
    ).toBe(true);
    expect(isAllowedPushEndpoint('https://web.push.apple.com/abc')).toBe(true);
    expect(
      isAllowedPushEndpoint('https://db5p.notify.windows.com/w/?token=x')
    ).toBe(true);
  });

  it('rejects other hosts, http and credentialed URLs', () => {
    expect(isAllowedPushEndpoint('https://example.com/push')).toBe(false);
    expect(isAllowedPushEndpoint('https://fcm.googleapis.com.evil.example/x')).toBe(false);
    expect(isAllowedPushEndpoint('http://fcm.googleapis.com/fcm/send/x')).toBe(false);
    expect(isAllowedPushEndpoint('https://user:pass@fcm.googleapis.com/x')).toBe(false);
    expect(isAllowedPushEndpoint('not a url')).toBe(false);
  });
});

describe('push subscription input', () => {
  it('accepts a browser PushSubscription.toJSON() shape', () => {
    expect(
      pushSubscriptionInputSchema.parse({
        endpoint: 'https://fcm.googleapis.com/fcm/send/x',
        expirationTime: null,
        keys,
      }).keys
    ).toEqual(keys);
  });

  it('rejects padded or undersized keys and disallowed endpoints', () => {
    expect(
      pushSubscriptionInputSchema.safeParse({
        endpoint: 'https://fcm.googleapis.com/fcm/send/x',
        keys: { p256dh: `${keys.p256dh}=`, auth: keys.auth },
      }).success
    ).toBe(false);
    expect(
      pushSubscriptionInputSchema.safeParse({
        endpoint: 'https://example.com/push',
        keys,
      }).success
    ).toBe(false);
  });
});

describe('push payload', () => {
  it('only allows same-origin paths', () => {
    expect(
      pushPayloadSchema.parse({ title: 'Finance', body: 'Hi', path: '/bills' })
        .path
    ).toBe('/bills');
    expect(
      pushPayloadSchema.safeParse({
        title: 'Finance',
        body: 'Hi',
        path: '//evil.example/phish',
      }).success
    ).toBe(false);
  });
});
