/**
 * Pure event & webhook contract helpers for bill due, balance stale, card due,
 * and token used/revoked events (PRJ-2083).
 */
import { z } from 'zod';

export const WEBHOOK_EVENT_TYPES = [
  'bill.due',
  'balance.stale',
  'card.due',
  'token.used',
  'token.revoked',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];
export const webhookEventTypeSchema = z.enum(WEBHOOK_EVENT_TYPES);

export const webhookEnvelopeSchema = z.object({
  id: z.string().min(1),
  type: webhookEventTypeSchema,
  occurredAt: z.string().datetime(),
  version: z.literal(1),
  payload: z.record(z.string(), z.unknown()),
});

export type WebhookEnvelope = z.infer<typeof webhookEnvelopeSchema>;

export interface WebhookSubscription {
  readonly id: string;
  readonly url: string;
  readonly enabled: boolean;
  readonly events: readonly WebhookEventType[];
  readonly failureCount: number;
  readonly maxFailures: number;
}

/** Validate webhook URL — requires https:// (rejects plain http, file, javascript, localhost metadata). */
export function isAllowedWebhookUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '169.254.169.254') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function matchingWebhookSubscriptions(
  subscriptions: readonly WebhookSubscription[],
  eventType: WebhookEventType,
): WebhookSubscription[] {
  return subscriptions.filter(
    (s) => s.enabled && s.failureCount < s.maxFailures && s.events.includes(eventType),
  );
}

/** Deterministic exponential backoff in seconds for failed webhook delivery attempts (1-indexed). */
export function webhookRetryDelaySeconds(attempt: number, maxDelaySeconds = 3_600): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const raw = 30 * 2 ** (safeAttempt - 1);
  return Math.min(raw, maxDelaySeconds);
}

/** Build the canonical HMAC signing string `${timestamp}.${rawBody}`. */
export function webhookSigningPayload(timestampEpochSeconds: number, rawBody: string): string {
  return `${Math.floor(timestampEpochSeconds)}.${rawBody}`;
}
