import { describe, expect, it } from 'vitest';
import {
  FINANCE_LOAD_TEST_SCENARIOS,
  QUERY_CACHE_STALE_MS,
  chunkItems,
  escapeCsvCell,
  evaluateBundleBudget,
  evaluateExportSizeLimit,
  evaluateLoadTestResult,
  formatCsvRow,
  normalisePageRequest,
  paginateArray,
  summariseEndpointTimings,
} from './index';

describe('pagination (PRJ-2135)', () => {
  it('clamps limits/offsets and paginates deterministically', () => {
    expect(normalisePageRequest({ limit: 999, offset: -5 })).toEqual({ limit: 200, offset: 0 });
    const page = paginateArray([1, 2, 3, 4, 5], { limit: 2, offset: 2 });
    expect(page).toEqual({
      items: [3, 4],
      total: 5,
      limit: 2,
      offset: 2,
      hasMore: true,
      nextOffset: 4,
    });
  });
});

describe('export-stream (PRJ-2136)', () => {
  it('neutralises formula injection, formats rows, chunks, and enforces limits', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(formatCsvRow(['Coffee', '£3.50', 'a,b'])).toBe('Coffee,£3.50,"a,b"\r\n');
    expect(chunkItems([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(evaluateExportSizeLimit(100_001, 1000).allowed).toBe(false);
    expect(evaluateExportSizeLimit(100, 1000).allowed).toBe(true);
  });
});

describe('cache-budget (PRJ-2137)', () => {
  it('exposes sane stale times and flags bundle budget violations', () => {
    expect(QUERY_CACHE_STALE_MS.reference).toBeGreaterThan(QUERY_CACHE_STALE_MS.overview);
    const res = evaluateBundleBudget([
      { name: 'main', gzipBytes: 180_000, budgetGzipBytes: 200_000 },
      { name: 'charts', gzipBytes: 160_000, budgetGzipBytes: 150_000 },
    ]);
    expect(res.passed).toBe(false);
    expect(res.violations).toEqual([{ name: 'charts', overByBytes: 10_000 }]);
  });
});

describe('telemetry (PRJ-2138)', () => {
  it('computes p50/p95/max and slow counts per route', () => {
    const out = summariseEndpointTimings(
      [
        { route: '/api/bills', durationMs: 100, statusCode: 200 },
        { route: '/api/bills', durationMs: 200, statusCode: 200 },
        { route: '/api/bills', durationMs: 900, statusCode: 200 },
      ],
      500,
    );
    expect(out[0]).toMatchObject({ route: '/api/bills', count: 3, p50Ms: 200, p95Ms: 900, maxMs: 900, slowCount: 1 });
  });
});

describe('load-test-scenarios (PRJ-2144)', () => {
  it('evaluates SLA budgets for 10k-row scenarios', () => {
    const s = FINANCE_LOAD_TEST_SCENARIOS[1]!;
    expect(evaluateLoadTestResult(s, { p95Ms: 900, errorRateBps: 0 }).passed).toBe(true);
    expect(evaluateLoadTestResult(s, { p95Ms: 1500, errorRateBps: 50 }).passed).toBe(false);
  });
});
