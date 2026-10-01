import { describe, expect, it } from 'vitest';
import { backupSchema, restoreRequestSchema } from './backup';

const empty = {
  version: 1 as const,
  providers: [],
  accounts: [],
  balanceSnapshots: [],
  rateHistory: [],
  contributions: [],
};

describe('backup schema', () => {
  it('accepts an empty version 1 backup and rejects restore without confirm', () => {
    expect(backupSchema.safeParse(empty).success).toBe(true);
    expect(restoreRequestSchema.safeParse({ confirm: true, backup: empty }).success).toBe(true);
    expect(restoreRequestSchema.safeParse({ confirm: false, backup: empty }).success).toBe(false);
    expect(backupSchema.safeParse({ ...empty, version: 2 }).success).toBe(false);
  });
});
