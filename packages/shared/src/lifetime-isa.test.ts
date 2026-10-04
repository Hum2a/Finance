import { describe, expect, it } from 'vitest';
import { accountCreateSchema, accountSchema, contributionSchema, type Contribution } from './savings';
import { activityEntrySchema, activityIsaSubscriptions, activityWarnings } from './activity';
import { firstHomeEligibilityDate, lifetimeIsaBonus, lifetimeIsaEligibility, plannedLifetimeIsaBonus, summariseLifetimeIsa, withdrawalCharge } from './lifetime-isa';
import { lifetimeIsaAllowanceReminders, lifetimeIsaBonusReminders, newReminders, type ReminderContext } from './reminders';

const account = accountSchema.parse({ ...accountCreateSchema.parse({ providerId: 'skipton', name: 'Lifetime ISA',
  type: 'lifetime_isa', isIsa: true, isaType: 'lifetime', openedOn: '2025-01-01' }),
  id: 'lisa', userId: 'owner', createdAt: '2025-01-01T00:00:00Z' });
function entry(patch: Record<string, unknown> = {}): Contribution {
  return contributionSchema.parse({ id: 'deposit', accountId: 'lisa', userId: 'owner', amountPence: 400_000,
    contributedOn: '2026-04-06', taxYear: '2026/27', kind: 'deposit', isaTreatment: 'subscription',
    isIsaSubscription: true, affectsBalance: true, note: null, ...patch });
}
function context(entries: Contribution[] = [], patch: Partial<ReminderContext> = {}): ReminderContext {
  return { asOf: '2027-02-01', dateOfBirth: '1996-01-01', accounts: [account], entries,
    providers: [], snapshots: [], rates: [], ...patch };
}
function bonus(patch: Record<string, unknown> = {}) {
  return entry({ id: 'bonus', amountPence: 25_000, kind: 'government_bonus', contributedOn: '2026-05-01',
    isaTreatment: 'none', isIsaSubscription: false, bonusForTaxYear: '2026/27', ...patch });
}
describe('Lifetime ISA', () => {
  it('caps bonus entitlement at £1,000 across all LISAs and keeps true contribution totals', () => {
    const second = { ...account, id: 'second' };
    const summary = summariseLifetimeIsa(context([entry(), entry({ id: 'extra', accountId: second.id, amountPence: 100_000 })], { accounts: [account, second] }));
    expect(summary.current).toMatchObject({ contributionsPence: 500_000, bonusDuePence: 100_000, bonusPendingPence: 100_000, remainingContributionRoomPence: 0 });
    expect(summary.totalContributionsPence).toBe(500_000);
  });
  it('separates earned pending, received and planned bonuses without using ISA allowance', () => {
    const ctx = context([entry(), bonus(), bonus({ id: 'plan', amountPence: 75_000, isPlanned: true })]);
    expect(summariseLifetimeIsa(ctx).current).toMatchObject({ bonusDuePence: 100_000, bonusReceivedPence: 25_000, bonusPendingPence: 75_000 });
    expect(activityIsaSubscriptions(ctx.accounts, ctx.entries, '2026/27', ctx.asOf)[0]?.amountPence).toBe(400_000);
  });
  it('attributes an April bonus to the previous contribution year and keeps the real payment tax year', () => {
    const deposit = entry({ contributedOn: '2027-04-03' });
    const plan = plannedLifetimeIsaBonus(context(), deposit)!;
    expect(plan).toMatchObject({ contributedOn: '2027-05-01', taxYear: '2027/28', bonusForTaxYear: '2026/27', amountPence: 100_000 });
    const received = contributionSchema.parse({ ...plan, id: 'paid', userId: 'owner', isPlanned: false });
    const summary = summariseLifetimeIsa(context([deposit, received], { asOf: '2027-05-02' }));
    expect(summary.byTaxYear.find((y) => y.taxYear === '2026/27')).toMatchObject({ bonusPendingPence: 0, bonusReceivedPence: 100_000 });
    const stillPending = summariseLifetimeIsa(context([deposit], { asOf: '2027-05-02' }));
    expect(stillPending.current.bonusPendingPence).toBe(0);
    expect(stillPending.totalBonusPendingPence).toBe(100_000);
  });
  it('charges £2,500 on £10,000 with £7,500 net and £500 own-money loss', () => {
    expect(withdrawalCharge(1_000_000)).toEqual({ chargePence: 250_000, netReceivedPence: 750_000, ownContributionLostPence: 50_000 });
    expect(withdrawalCharge(0).chargePence).toBe(0);
    expect(() => withdrawalCharge(-1)).toThrow();
    expect(() => withdrawalCharge(1.5)).toThrow();
  });
  it('rounds half pennies up once and distributes cumulative annual rounding consistently', () => {
    expect(lifetimeIsaBonus(2)).toBe(1);
    expect(withdrawalCharge(2)).toMatchObject({ chargePence: 1, netReceivedPence: 1 });
    const ctx = context([entry({ amountPence: 1 }), entry({ id: 'second', amountPence: 1 })]);
    expect(summariseLifetimeIsa(ctx).current.bonusDuePence).toBe(1);
  });
  it('stops eligible contributions at the 50th birthday while permitting an earlier bonus to arrive', () => {
    const ctx = context([entry({ id: 'before', contributedOn: '2026-06-09', amountPence: 200_000 }),
      entry({ id: 'birthday', contributedOn: '2026-06-10', amountPence: 200_000 }), bonus({ amountPence: 50_000, contributedOn: '2026-07-01' })], { dateOfBirth: '1976-06-10' });
    const summary = summariseLifetimeIsa(ctx);
    expect(summary).toMatchObject({ canContribute: false, stopsOn: '2026-06-10', stopsTaxYear: '2026/27', futureBonusPotentialPence: 0 });
    expect(summary.current).toMatchObject({ contributionsPence: 400_000, bonusDuePence: 50_000, bonusReceivedPence: 50_000, bonusPendingPence: 0 });
    expect(plannedLifetimeIsaBonus(ctx, entry({ contributedOn: '2026-06-10' }))).toBeNull();
  });
  it('allows opening only at 18–39, and leaves unknown age explicit', () => {
    expect(lifetimeIsaEligibility('2008-10-02', '2026-10-01').canOpen).toBe(false);
    expect(lifetimeIsaEligibility('2008-10-02', '2026-10-02').canOpen).toBe(true);
    expect(lifetimeIsaEligibility('1986-10-02', '2026-10-01').canOpen).toBe(true);
    expect(lifetimeIsaEligibility('1986-10-02', '2026-10-02').canOpen).toBe(false);
    expect(summariseLifetimeIsa(context([], { dateOfBirth: null })).futureBonusPotentialPence).toBeNull();
  });
  it('estimates future bonus room through the final eligible part-year, excluding a birthday on 6 April', () => {
    const ctx = context([entry({ amountPence: 300_000 })], { dateOfBirth: '1977-04-06' });
    expect(summariseLifetimeIsa(ctx).futureBonusPotentialPence).toBe(25_000);
    expect(summariseLifetimeIsa({ ...ctx, dateOfBirth: '1977-04-07' }).futureBonusPotentialPence).toBe(125_000);
  });
  it('uses the first logged payment for the 12-month date, clamps leap days, and labels an opening-date fallback', () => {
    expect(firstHomeEligibilityDate('2024-02-29')).toBe('2025-02-28');
    expect(summariseLifetimeIsa(context([entry()]), account.id)).toMatchObject({ firstHomeEligibleOn: '2027-04-06', firstHomeDateAssumed: false });
    expect(summariseLifetimeIsa(context(), account.id)).toMatchObject({ firstHomeEligibleOn: '2026-01-01', firstHomeDateAssumed: true });
  });
  it('offers only the eligible capped increment, reserves planned contributions and does not infer paid bonuses', () => {
    const ctx = context([entry({ amountPence: 390_000 })]);
    expect(plannedLifetimeIsaBonus(ctx, entry({ id: 'new', amountPence: 20_000, contributedOn: '2026-06-01' }))?.amountPence).toBe(2500);
    expect(plannedLifetimeIsaBonus(context([entry({ isPlanned: true })]), entry({ id: 'next', contributedOn: '2026-06-01' }))).toBeNull();
    expect(summariseLifetimeIsa(context([entry({ isPlanned: true })])).current.bonusDuePence).toBe(0);
  });
  it('rejects bonuses using allowance, detached from a LISA or not affecting the balance', () => {
    expect(activityEntrySchema.safeParse({ ...bonus(), affectsBalance: false }).success).toBe(false);
    expect(activityEntrySchema.safeParse({ ...bonus(), isaTreatment: 'subscription' }).success).toBe(false);
    expect(activityWarnings({ ...account, type: 'easy_access', isIsa: false, isaType: null }, bonus(), '2027-02-01')).toContain('Government bonuses can only be recorded on a Lifetime ISA.');
  });
});
describe('Lifetime ISA reminders', () => {
  it('checks outstanding earned bonus after 60 days, offsets received amounts and de-duplicates it', () => {
    const ctx = context([entry({ amountPence: 100_000 }), bonus({ amountPence: 10_000 })], { asOf: '2026-06-06' });
    const reminders = lifetimeIsaBonusReminders(ctx);
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.detail).toContain('£150.00');
    expect(newReminders(reminders, [reminders[0]!.key])).toEqual([]);
    expect(lifetimeIsaBonusReminders({ ...ctx, asOf: '2026-06-05' })).toEqual([]);
    expect(lifetimeIsaBonusReminders(context([entry(), bonus({ amountPence: 100_000 })]))).toEqual([]);
  });
  it('reminds once from February until 5 April, honours unused room and excludes savers aged 50+', () => {
    expect(lifetimeIsaAllowanceReminders(context([], { asOf: '2027-01-31' }))).toEqual([]);
    const ctx = context([entry({ amountPence: 300_000 })]);
    expect(lifetimeIsaAllowanceReminders(ctx)[0]).toMatchObject({ key: 'lisa-room:2026/27', type: 'lisaAllowance' });
    expect(lifetimeIsaAllowanceReminders(ctx)[0]?.detail).toContain('£250.00');
    expect(lifetimeIsaAllowanceReminders(context([entry()]))).toEqual([]);
    expect(lifetimeIsaAllowanceReminders(context([], { dateOfBirth: '1970-01-01' }))).toEqual([]);
    expect(lifetimeIsaAllowanceReminders(context([], { asOf: '2027-04-06' }))).toEqual([]);
  });
});
