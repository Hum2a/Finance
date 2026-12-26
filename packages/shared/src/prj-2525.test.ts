import { describe, expect, it } from 'vitest';
import {
  accountSchema,
  billConfigSchema,
  buildUpcomingCashflow,
  pennyChallengeConfigSchema,
  pennyChallengeDayAmountPence,
  pennyChallengeSummary,
} from './index';

describe('PRJ-2525 penny challenge multipliers, regular saver funding, usage-based bills', () => {
  it('computes 4x penny challenge amounts (4p day 1, £14.36 day 359)', () => {
    const cfg = pennyChallengeConfigSchema.parse({
      enabled: true,
      startOn: '2026-01-01',
      lengthDays: 365,
      incrementPence: 1,
      openingBalancePence: 0,
      multiplier: 4,
    });
    expect(pennyChallengeDayAmountPence(cfg, 1)).toBe(4);
    expect(pennyChallengeDayAmountPence(cfg, 359)).toBe(1436);
    const s = pennyChallengeSummary(cfg, '2026-01-02');
    expect(s.todayPence).toBe(8);
    expect(s.expectedPence).toBe(12);
  });

  it('supports mid-year multiplier schedule overrides', () => {
    const cfg = pennyChallengeConfigSchema.parse({
      enabled: true,
      startOn: '2026-01-01',
      lengthDays: 365,
      incrementPence: 1,
      openingBalancePence: 0,
      multiplier: 1,
      schedule: [{ fromDay: 10, multiplier: 4 }],
    });
    expect(pennyChallengeDayAmountPence(cfg, 9)).toBe(9);
    expect(pennyChallengeDayAmountPence(cfg, 10)).toBe(40);
  });

  it('reconciles penny challenge deposits and regular saver funding accounts in cashflow', () => {
    const current = accountSchema.parse({
      id: 'acc-current',
      userId: 'user-1',
      providerId: 'prov-1',
      name: 'Chase Current',
      type: 'current_account',
      isIsa: false,
      isaType: null,
      isFlexibleIsa: false,
      openedOn: '2025-01-01',
      maturesOn: null,
      noticeDays: null,
      monthlyLimitPence: null,
      depositDay: null,
      status: 'active',
      source: 'manual',
      externalId: null,
      sortOrder: 0,
      notes: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      archivedAt: null,
    });
    const saver = accountSchema.parse({
      id: 'acc-saver',
      userId: 'user-1',
      providerId: 'prov-1',
      name: 'HSBC Regular Saver',
      type: 'regular_saver',
      isIsa: false,
      isaType: null,
      isFlexibleIsa: false,
      openedOn: '2025-01-01',
      maturesOn: null,
      noticeDays: null,
      monthlyLimitPence: 25000,
      depositDay: 28,
      fundingAccountId: 'acc-current',
      status: 'active',
      source: 'manual',
      externalId: null,
      sortOrder: 1,
      notes: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      archivedAt: null,
    });
    const penny = accountSchema.parse({
      id: 'acc-penny',
      userId: 'user-1',
      providerId: 'prov-1',
      name: 'Monzo Penny',
      type: 'easy_access',
      isIsa: false,
      isaType: null,
      isFlexibleIsa: false,
      openedOn: '2026-01-01',
      maturesOn: null,
      noticeDays: null,
      monthlyLimitPence: null,
      depositDay: null,
      status: 'active',
      source: 'manual',
      externalId: null,
      pennyChallenge: {
        enabled: true,
        startOn: '2026-12-24',
        lengthDays: 365,
        incrementPence: 1,
        openingBalancePence: 0,
        multiplier: 4,
        fundingAccountId: 'acc-current',
        processedThrough: null,
      },
      sortOrder: 2,
      notes: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      archivedAt: null,
    });

    const result = buildUpcomingCashflow(
      {
        bills: { bills: [], revisions: [], overrides: [], allocations: [], attention: [] },
        cards: [],
        cardEntries: [],
        cardStatements: [],
        accounts: [
          { account: current, latestBalancePence: 100000, balanceRecordedOn: '2026-12-20' },
          { account: saver, latestBalancePence: 50000, balanceRecordedOn: '2026-12-20' },
          { account: penny, latestBalancePence: 0, balanceRecordedOn: '2026-12-20' },
        ],
        contributions: [
          {
            id: 'c-1',
            userId: 'user-1',
            accountId: 'acc-penny',
            amountPence: 8,
            contributedOn: '2026-12-25',
            taxYear: '2026/27',
            bonusForTaxYear: null,
            isIsaSubscription: false,
            note: null,
            kind: 'deposit',
            affectsBalance: true,
            isPlanned: false,
            transferId: null,
            isaTreatment: 'none',
          },
        ],
        payrollSources: [],
        payrollPayments: [],
        invoices: [],
        taxPayments: [],
      },
      {
        from: '2026-12-24',
        to: '2026-12-29',
        asOf: '2026-12-25',
        include: 'regular_savers,penny_challenge',
        includePaid: true,
      },
      {
        accounts: new Map([
          ['acc-current', 'Chase Current'],
          ['acc-saver', 'HSBC Regular Saver'],
          ['acc-penny', 'Monzo Penny'],
        ]),
        cards: new Map(),
      }
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const allItems = result.data.groups.flatMap((g) => g.items);

    const saverItem = allItems.find((i) => i.kind === 'regular_saver_deposit');
    expect(saverItem?.source?.id).toBe('acc-current');

    const day1 = allItems.find((i) => i.id === 'penny:acc-penny:2026-12-24');
    const day2 = allItems.find((i) => i.id === 'penny:acc-penny:2026-12-25');
    const day3 = allItems.find((i) => i.id === 'penny:acc-penny:2026-12-26');
    expect(day1?.status).toBe('missed');
    expect(day1?.amountPence).toBe(4);
    expect(day1?.source?.id).toBe('acc-current');
    expect(day2?.status).toBe('paid');
    expect(day2?.paid).toBe(true);
    expect(day2?.amountPence).toBe(8);
    expect(day3?.status).toBe('planned');
    expect(day3?.amountPence).toBe(12);
  });

  it('supports usage_variable billing model fields on billConfigSchema', () => {
    const cfg = billConfigSchema.parse({
      anchorOn: '2026-01-01',
      frequency: 'months',
      interval: 1,
      variable: true,
      billingModel: 'usage_variable',
      monthlyBudgetPence: 5000,
      allowMultipleCharges: true,
    });
    expect(cfg.billingModel).toBe('usage_variable');
    expect(cfg.monthlyBudgetPence).toBe(5000);
    expect(cfg.allowMultipleCharges).toBe(true);
  });
});
