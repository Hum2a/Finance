/**
 * Slow-endpoint telemetry classification and latency percentile summaries (PRJ-2138).
 */

export interface EndpointTimingSample {
  readonly route: string;
  readonly durationMs: number;
  readonly statusCode: number;
}

export interface EndpointLatencySummary {
  readonly route: string;
  readonly count: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly slowCount: number;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

export function summariseEndpointTimings(
  samples: readonly EndpointTimingSample[],
  slowThresholdMs = 500,
): EndpointLatencySummary[] {
  const groups = new Map<string, number[]>();
  for (const s of samples) {
    const arr = groups.get(s.route) ?? [];
    arr.push(Math.max(0, s.durationMs));
    groups.set(s.route, arr);
  }

  const summaries: EndpointLatencySummary[] = [];
  for (const [route, durations] of groups.entries()) {
    const sorted = [...durations].sort((a, b) => a - b);
    const slowCount = sorted.filter((d) => d >= slowThresholdMs).length;
    summaries.push({
      route,
      count: sorted.length,
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      maxMs: sorted[sorted.length - 1] ?? 0,
      slowCount,
    });
  }
  return summaries.sort((a, b) => b.p95Ms - a.p95Ms);
}
