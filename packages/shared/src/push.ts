import { z } from 'zod';

/**
 * PWA Web Push contracts (PRJ-2090).
 *
 * A subscription endpoint is a capability URL issued by the browser's push
 * service, and the keys encrypt payloads to that browser. They are stored
 * per user, never exported in backups/CSV, and the server only delivers to
 * known push-service hosts so a subscription cannot turn the Worker into a
 * generic fetcher.
 */

/** Hosts browsers actually issue push endpoints on (exact or subdomain). */
export const PUSH_ENDPOINT_HOSTS = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
  'notify.windows.com',
] as const;

export function isAllowedPushEndpoint(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_ENDPOINT_HOSTS.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`)
  );
}

const base64Url = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/, 'Expected base64url without padding.');

export const pushSubscriptionInputSchema = z.object({
  endpoint: z
    .string()
    .min(1)
    .max(2048)
    .refine(isAllowedPushEndpoint, 'Unsupported push service endpoint.'),
  // Browser PushSubscription.toJSON() shape. p256dh is the 65-byte
  // uncompressed P-256 point (87 base64url chars); auth is 16 bytes (22).
  keys: z.object({
    p256dh: base64Url(80, 120),
    auth: base64Url(20, 30),
  }),
  expirationTime: z.number().int().nonnegative().nullable().optional(),
});
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInputSchema>;

export const pushUnsubscribeInputSchema = z.object({
  endpoint: z.string().min(1).max(2048),
});
export type PushUnsubscribeInput = z.infer<typeof pushUnsubscribeInputSchema>;

export const pushStatusResponseSchema = z.object({
  /** False until the owner sets VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY. */
  configured: z.boolean(),
  /** Application server key for PushManager.subscribe; null when unconfigured. */
  publicKey: z.string().nullable(),
  subscriptionCount: z.number().int().nonnegative(),
});
export type PushStatusResponse = z.infer<typeof pushStatusResponseSchema>;

export const pushSubscriptionResponseSchema = z.object({
  subscribed: z.literal(true),
  subscriptionCount: z.number().int().nonnegative(),
});
export type PushSubscriptionResponse = z.infer<
  typeof pushSubscriptionResponseSchema
>;

export const pushTestResponseSchema = z.object({
  sent: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  /** Subscriptions the push service reported gone (404/410) and we deleted. */
  pruned: z.number().int().nonnegative(),
});
export type PushTestResponse = z.infer<typeof pushTestResponseSchema>;

/** Payload the service worker renders. Same-origin path only. */
export const pushPayloadSchema = z.object({
  title: z.string().min(1).max(120),
  body: z.string().max(300),
  path: z
    .string()
    .max(200)
    .regex(/^\/(?!\/)/, 'Path must be same-origin.')
    .default('/dashboard'),
});
export type PushPayload = z.infer<typeof pushPayloadSchema>;
