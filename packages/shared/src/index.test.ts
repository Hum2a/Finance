import { describe, expect, it } from 'vitest';
import { APP_TIMEZONE, MONEY_MINOR_UNIT, RATE_UNIT, healthResponseSchema } from './index';

describe('healthResponseSchema', () => {
  it('accepts { ok: true }', () => {
    expect(healthResponseSchema.parse({ ok: true })).toEqual({ ok: true });
  });

  it('rejects a failed health payload', () => {
    expect(healthResponseSchema.safeParse({ ok: false }).success).toBe(false);
  });
});

describe('domain constants', () => {
  it('records money as integer pence, rates as basis points, and dates in Europe/London', () => {
    expect(MONEY_MINOR_UNIT).toBe('pence');
    expect(RATE_UNIT).toBe('basis_points');
    expect(APP_TIMEZONE).toBe('Europe/London');
  });
});
