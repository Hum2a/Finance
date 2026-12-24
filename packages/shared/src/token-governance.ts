/**
 * Pure helpers for per-token rate limiting, call-level usage audits,
 * and unusual-use alerting (PRJ-2059).
 */

export interface TokenRateLimitPolicy {
  readonly perMinute: number;
  readonly perHour: number;
  readonly perDay: number;
}

export const DEFAULT_TOKEN_RATE_LIMIT: TokenRateLimitPolicy = {
  perMinute: 60,
  perHour: 1_200,
  perDay: 10_000,
};

export interface TokenUsageSample {
  readonly tokenId: string;
  readonly endpoint: string;
  readonly method: string;
  readonly statusCode: number;
  readonly ipHash?: string | undefined;
  readonly occurredAt: string; // ISO-8601 UTC timestamp
}

export interface TokenRateLimitDecision {
  readonly allowed: boolean;
  readonly window: 'minute' | 'hour' | 'day' | null;
  readonly limit: number | null;
  readonly count: number;
  readonly retryAfterSeconds: number | null;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * Evaluate sliding-window rate limits for a token at `nowIso`.
 * Samples for other tokens or in the future are ignored.
 */
export function evaluateTokenRateLimit(
  samples: readonly TokenUsageSample[],
  tokenId: string,
  nowIso: string,
  policy: TokenRateLimitPolicy = DEFAULT_TOKEN_RATE_LIMIT,
): TokenRateLimitDecision {
  const now = Date.parse(nowIso);
  let minuteCount = 0;
  let hourCount = 0;
  let dayCount = 0;
  let oldestMinute = Infinity;
  let oldestHour = Infinity;
  let oldestDay = Infinity;

  for (const s of samples) {
    if (s.tokenId !== tokenId) continue;
    const t = Date.parse(s.occurredAt);
    if (Number.isNaN(t) || t > now) continue;
    const age = now - t;
    if (age < DAY_MS) {
      dayCount += 1;
      if (t < oldestDay) oldestDay = t;
    }
    if (age < HOUR_MS) {
      hourCount += 1;
      if (t < oldestHour) oldestHour = t;
    }
    if (age < MINUTE_MS) {
      minuteCount += 1;
      if (t < oldestMinute) oldestMinute = t;
    }
  }

  if (minuteCount >= policy.perMinute) {
    return {
      allowed: false,
      window: 'minute',
      limit: policy.perMinute,
      count: minuteCount,
      retryAfterSeconds: Math.max(1, Math.ceil((oldestMinute + MINUTE_MS - now) / 1000)),
    };
  }
  if (hourCount >= policy.perHour) {
    return {
      allowed: false,
      window: 'hour',
      limit: policy.perHour,
      count: hourCount,
      retryAfterSeconds: Math.max(1, Math.ceil((oldestHour + HOUR_MS - now) / 1000)),
    };
  }
  if (dayCount >= policy.perDay) {
    return {
      allowed: false,
      window: 'day',
      limit: policy.perDay,
      count: dayCount,
      retryAfterSeconds: Math.max(1, Math.ceil((oldestDay + DAY_MS - now) / 1000)),
    };
  }
  return {
    allowed: true,
    window: null,
    limit: null,
    count: minuteCount,
    retryAfterSeconds: null,
  };
}

export interface TokenAnomalyAlert {
  readonly code: 'auth_failure_spike' | 'new_ip_hash' | 'traffic_spike' | 'sensitive_endpoint_burst';
  readonly severity: 'warn' | 'critical';
  readonly message: string;
  readonly observedCount: number;
}

export interface TokenAnomalyThresholds {
  readonly authFailuresInHour: number;
  readonly baselineMultiplier: number;
  readonly minSpikeCalls: number;
  readonly sensitiveCallsInHour: number;
}

export const DEFAULT_TOKEN_ANOMALY_THRESHOLDS: TokenAnomalyThresholds = {
  authFailuresInHour: 5,
  baselineMultiplier: 5,
  minSpikeCalls: 50,
  sensitiveCallsInHour: 10,
};

function isSensitiveEndpoint(endpoint: string): boolean {
  return (
    endpoint.startsWith('/api/tokens') ||
    endpoint.startsWith('/api/backup') ||
    endpoint.startsWith('/api/export') ||
    endpoint === '/api/settings'
  );
}

/**
 * Detect unusual token usage from recent samples vs known IP hashes and baseline hourly call volume.
 */
export function detectTokenAnomalies(
  samples: readonly TokenUsageSample[],
  tokenId: string,
  nowIso: string,
  options: {
    readonly knownIpHashes?: readonly string[] | undefined;
    readonly baselineHourlyCalls?: number | undefined;
    readonly thresholds?: TokenAnomalyThresholds | undefined;
  } = {},
): TokenAnomalyAlert[] {
  const now = Date.parse(nowIso);
  const thresholds = options.thresholds ?? DEFAULT_TOKEN_ANOMALY_THRESHOLDS;
  const known = new Set(options.knownIpHashes ?? []);
  const alerts: TokenAnomalyAlert[] = [];

  let authFailures = 0;
  let totalHour = 0;
  let sensitiveHour = 0;
  const unknownIps = new Set<string>();

  for (const s of samples) {
    if (s.tokenId !== tokenId) continue;
    const t = Date.parse(s.occurredAt);
    if (Number.isNaN(t) || t > now || now - t >= HOUR_MS) continue;
    totalHour += 1;
    if (s.statusCode === 401 || s.statusCode === 403) authFailures += 1;
    if (isSensitiveEndpoint(s.endpoint)) sensitiveHour += 1;
    if (s.ipHash && known.size > 0 && !known.has(s.ipHash)) unknownIps.add(s.ipHash);
  }

  if (authFailures >= thresholds.authFailuresInHour) {
    alerts.push({
      code: 'auth_failure_spike',
      severity: 'critical',
      message: `${authFailures} unauthorised/forbidden calls in the last hour`,
      observedCount: authFailures,
    });
  }
  if (unknownIps.size > 0) {
    alerts.push({
      code: 'new_ip_hash',
      severity: 'warn',
      message: `Token used from ${unknownIps.size} unrecognised IP hash(es) in the last hour`,
      observedCount: unknownIps.size,
    });
  }
  const baseline = Math.max(1, options.baselineHourlyCalls ?? 0);
  if (totalHour >= thresholds.minSpikeCalls && totalHour >= baseline * thresholds.baselineMultiplier) {
    alerts.push({
      code: 'traffic_spike',
      severity: 'warn',
      message: `${totalHour} calls in the last hour (>= ${thresholds.baselineMultiplier}x baseline ${baseline})`,
      observedCount: totalHour,
    });
  }
  if (sensitiveHour >= thresholds.sensitiveCallsInHour) {
    alerts.push({
      code: 'sensitive_endpoint_burst',
      severity: 'critical',
      message: `${sensitiveHour} sensitive endpoint calls in the last hour`,
      observedCount: sensitiveHour,
    });
  }

  return alerts;
}
