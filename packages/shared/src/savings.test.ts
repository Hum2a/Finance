import { describe, expect, it } from 'vitest';
import { accountCreateSchema, basisPointsSchema, contributionCreateSchema, penceSchema } from './savings';

const easyAccess = {
  providerId: 'prov-chase',
  name: 'Chase Saver',
  type: 'easy_access' as const,
  isIsa: false,
  isaType: null,
  openedOn: '2024-03-18',
};

describe('savings schemas', () => {
  it('stores money as integer pence and rates as basis points', () => {
    expect(penceSchema.safeParse(8420.5).success).toBe(false);
    expect(penceSchema.parse(842050)).toBe(842050);
    expect(basisPointsSchema.safeParse(5.25).success).toBe(false);
    expect(basisPointsSchema.parse(525)).toBe(525);
  });

  it('rejects an ISA type on a non-ISA account', () => {
    const parsed = accountCreateSchema.safeParse({
      ...easyAccess,
      isaType: 'cash',
    });
    expect(parsed.success).toBe(false);
  });

  it('requires a cash ISA to declare isa type cash', () => {
    const parsed = accountCreateSchema.safeParse({
      ...easyAccess,
      name: 'Cash ISA',
      type: 'cash_isa',
      isIsa: true,
      isaType: 'cash',
      isFlexibleIsa: true,
    });
    expect(parsed.success).toBe(true);
  });

  it('derives the tax year from 5 April and 6 April', () => {
    const before = contributionCreateSchema.safeParse({
      accountId: 'acct-isa',
      amountPence: 25000,
      contributedOn: '2026-04-05',
      taxYear: '2026/27',
    });
    expect(before.success).toBe(false);

    const onTheDay = contributionCreateSchema.parse({
      accountId: 'acct-isa',
      amountPence: 400000,
      contributedOn: '2026-04-06',
      taxYear: '2026/27',
      isIsaSubscription: true,
    });
    expect(onTheDay.taxYear).toBe('2026/27');
  });
});
