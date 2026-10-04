import { describe, expect, it } from 'vitest';
import { projectPsa, psaRulesForTaxYear, type PsaContext } from './psa';
import {
  accountCreateSchema,
  accountSchema,
  contributionSchema,
} from './savings';
import { projectRegularSaverInterest } from './interest';
import {
  newReminders,
  psaAllowanceReminders,
  userSettingsUpdateSchema,
} from './reminders';
import { ukTaxYear } from './tax-year';

function account(patch: Record<string, unknown> = {}) {
  return accountSchema.parse({
    ...accountCreateSchema.parse({
      providerId: 'bank',
      name: 'Saver',
      type: 'easy_access',
      isIsa: false,
      isaType: null,
      openedOn: '2026-04-03',
      ...patch,
    }),
    id: patch.id ?? 'saver',
    userId: 'owner',
    createdAt: '2026-04-03T00:00:00Z',
  });
}
function entry(patch: Record<string, unknown> = {}) {
  const date = String(patch.contributedOn ?? '2026-09-30');
  return contributionSchema.parse({
    id: crypto.randomUUID(),
    userId: 'owner',
    accountId: 'saver',
    kind: 'interest',
    amountPence: 60_000,
    contributedOn: date,
    taxYear: ukTaxYear(date),
    isIsaSubscription: false,
    affectsBalance: false,
    note: null,
    ...patch,
  });
}
function context(patch: Partial<PsaContext> = {}): PsaContext {
  return {
    asOf: '2026-10-02',
    accounts: [account()],
    entries: [entry()],
    snapshots: [],
    rates: [],
    ...patch,
  };
}
describe('Personal Savings Allowance projection', () => {
  it('uses the selected basic, higher and additional band and the year-specific savings rate', () => {
    expect(projectPsa(context())).toMatchObject({
      allowancePence: 100_000,
      usedPence: 60_000,
      projectedExcessPence: 0,
    });
    expect(
      projectPsa(context({ taxBandByYear: { '2026/27': 'higher' } }))
    ).toMatchObject({
      allowancePence: 50_000,
      projectedExcessPence: 10_000,
      estimatedTaxPence: 4000,
    });
    expect(
      projectPsa(context({ taxBandByYear: { '2026/27': 'additional' } }))
    ).toMatchObject({ allowancePence: 0, estimatedTaxPence: 27_000 });
    const next = projectPsa(
      context({
        asOf: '2027-10-02',
        entries: [entry({ contributedOn: '2027-09-30' })],
        taxBandByYear: { '2027/28': 'higher' },
      })
    );
    expect(next).toMatchObject({
      savingsTaxRateBps: 4200,
      estimatedTaxPence: 4200,
    });
    expect(psaRulesForTaxYear('2027/28').savingsTaxRateBps).toEqual({
      basic: 2200,
      higher: 4200,
      additional: 4700,
    });
    expect(psaRulesForTaxYear('2030/31').assumed).toBe(true);
  });
  it('reduces the starting-rate band £1 for £1 above personal allowance and includes unused personal allowance', () => {
    const low = projectPsa(
      context({
        otherIncomePenceByYear: { '2026/27': 800_000 },
        entries: [entry({ amountPence: 900_000 })],
      })
    );
    expect(low).toMatchObject({
      startingRateAvailablePence: 500_000,
      personalAllowanceAvailablePence: 457_000,
      projectedExcessPence: 0,
    });
    expect(
      projectPsa(
        context({
          otherIncomePenceByYear: { '2026/27': 1_500_000 },
          entries: [entry({ amountPence: 400_000 })],
        })
      )
    ).toMatchObject({
      startingRateAvailablePence: 257_000,
      projectedExcessPence: 43_000,
      estimatedTaxPence: 8600,
    });
    expect(
      projectPsa(context({ otherIncomePenceByYear: { '2026/27': 1_757_000 } }))
        .startingRateAvailablePence
    ).toBe(0);
    expect(projectPsa(context()).startingRateAvailablePence).toBe(0);
  });
  it('tapers personal allowance using adjusted income including savings and uses freelance profit when supplied', () => {
    expect(
      projectPsa(
        context({
          otherIncomePenceByYear: { '2026/27': 10_500_000 },
          entries: [entry({ amountPence: 200_000 })],
        })
      ).personalAllowancePence
    ).toBe(907_000);
    expect(
      projectPsa(
        context({
          otherIncomePenceByYear: { '2026/27': 12_514_000 },
          entries: [],
        })
      ).personalAllowancePence
    ).toBe(0);
    const freelance = projectPsa(
      context({
        otherIncomePenceByYear: { '2026/27': 6_000_000 },
        estimatedFreelanceProfitPenceByYear: { '2026/27': 1_500_000 },
      })
    );
    expect(freelance).toMatchObject({
      incomeSource: 'freelance',
      otherIncomePence: 1_500_000,
      startingRateAvailablePence: 257_000,
    });
  });
  it('excludes ISA and pension interest, uses payment tax year and keeps plans separate', () => {
    const data = context({
      accounts: [
        account(),
        account({ id: 'isa', type: 'cash_isa', isIsa: true, isaType: 'cash' }),
        account({ id: 'pension', type: 'pension_sipp' }),
      ],
      entries: [
        entry({ amountPence: 20_000 }),
        entry({ accountId: 'isa', amountPence: 900_000 }),
        entry({ accountId: 'pension', amountPence: 900_000 }),
        entry({
          isPlanned: true,
          contributedOn: '2027-03-31',
          amountPence: 30_000,
        }),
        entry({ contributedOn: '2027-04-07' }),
        entry({ contributedOn: '2027-02-01' }),
      ],
    });
    expect(projectPsa(data)).toMatchObject({
      usedPence: 20_000,
      plannedPence: 30_000,
      projectedTotalPence: 50_000,
    });
    expect(projectPsa(data).accounts).toHaveLength(1);
  });
  it('puts the whole regular-saver maturity payment on 3 April, while 7 April belongs to the next tax year', () => {
    const deposits = [{ contributedOn: '2026-04-03', amountPence: 2_500_000 }];
    const rates = [
      {
        id: 'rate',
        userId: 'owner',
        accountId: 'saver',
        aerBps: 500,
        effectiveFrom: '2026-04-03',
        isBonus: false,
        bonusEndsOn: null,
      },
    ];
    const data = context({
      asOf: '2027-03-01',
      accounts: [account({ type: 'regular_saver', maturesOn: '2027-04-03' })],
      entries: [entry({ kind: 'deposit', ...deposits[0] })],
      rates,
      taxBandByYear: { '2026/27': 'higher' },
    });
    const expected = projectRegularSaverInterest({
      maturesOn: '2027-04-03',
      deposits,
      rates,
    });
    expect(projectPsa(data)).toMatchObject({
      usedPence: 0,
      estimatedPence: expected,
      maturities: [{ date: '2027-04-03', tipsOver: true }],
    });
    data.accounts = [
      account({ type: 'regular_saver', maturesOn: '2027-04-07' }),
    ];
    expect(projectPsa(data)).toMatchObject({
      projectedTotalPence: 0,
      maturities: [],
    });
    expect(projectPsa(data, '2027/28').estimatedPence).toBeGreaterThan(0);
  });
  it('projects annual interest on the anniversary and lets a planned payment replace that period estimate', () => {
    const data = context({
      accounts: [account({ interestPayment: 'annually' })],
      entries: [],
      snapshots: [
        {
          id: 'balance',
          userId: 'owner',
          accountId: 'saver',
          balancePence: 1_000_000,
          recordedOn: '2026-04-03',
          note: null,
          createdAt: '2026-04-03T00:00:00Z',
        },
      ],
      rates: [
        {
          id: 'rate',
          userId: 'owner',
          accountId: 'saver',
          aerBps: 500,
          effectiveFrom: '2026-04-03',
          isBonus: false,
          bonusEndsOn: null,
        },
      ],
    });
    expect(projectPsa(data).estimatedPence).toBe(50_000);
    data.entries = [
      entry({
        isPlanned: true,
        contributedOn: '2027-04-03',
        amountPence: 55_000,
      }),
    ];
    expect(projectPsa(data)).toMatchObject({
      plannedPence: 55_000,
      estimatedPence: 0,
      projectedTotalPence: 55_000,
    });
  });
  it('does not invent taxable April accrual when monthly payment falls after 5 April, or invent unknown projections', () => {
    const data = context({ asOf: '2027-04-01', entries: [] });
    expect(projectPsa(data).estimatedPence).toBe(0);
    expect(projectPsa(context({ entries: [] })).missingAccountIds).toEqual([
      'saver',
    ]);
    const missingMaturity = projectPsa(
      context({
        entries: [],
        accounts: [account({ interestPayment: 'at_maturity' })],
      })
    );
    expect(missingMaturity.missingAccountIds).toEqual(['saver']);
  });
  it('de-duplicates the 80% and 100% reminder keys by tax year and preserves partial preference updates', () => {
    const data = {
      ...context({ taxBandByYear: { '2026/27': 'higher' } }),
      providers: [],
    };
    const reminders = psaAllowanceReminders(data);
    expect(reminders.map((row) => row.key)).toEqual([
      'psa:2026/27:80',
      'psa:2026/27:100',
    ]);
    expect(
      newReminders(reminders, [reminders[0]!.key, reminders[1]!.key])
    ).toEqual([]);
    expect(
      psaAllowanceReminders({
        ...data,
        entries: [entry({ amountPence: 40_000 })],
      })
    ).toHaveLength(1);
    expect(
      psaAllowanceReminders({
        ...data,
        taxBandByYear: { '2026/27': 'additional' },
      }).map((row) => row.key)
    ).toEqual(['psa:2026/27:100']);
    expect(
      userSettingsUpdateSchema.parse({ dateOfBirth: '1990-01-01' })
    ).toEqual({ dateOfBirth: '1990-01-01' });
  });
});
