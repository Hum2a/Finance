import { addCalendarDays, addCalendarMonths, calendarDaysBetween } from './calendar';
import { limitsForTaxYear, summariseIsaAllowance } from './isa-allowance';
import { activityIsaSubscriptions } from './activity';
import { calendarDateSchema, type Contribution, type SavingsAccount } from './savings';
import { ukTaxYear } from './tax-year';

/** Verified GOV.UK rules; timing is an editable planning estimate, not a payment promise. */
export const LIFETIME_ISA_RULES = {
  bonusRateBps: 2500,
  withdrawalChargeBps: 2500,
  minimumOpeningAge: 18,
  maximumOpeningAge: 39,
  contributionsStopAge: 50,
  retirementWithdrawalAge: 60,
  firstHomePriceLimitPence: 45_000_000,
  firstHomeWaitingMonths: 12,
  estimatedBonusDelayDays: 28,
  overdueBonusDays: 60,
  sources: {
    overview: 'https://www.gov.uk/lifetime-isa',
    eligibility: 'https://www.gov.uk/guidance/managing-lifetime-isa-applications-and-accounts',
    withdrawal: 'https://www.gov.uk/lifetime-isa/withdrawing-money-from-your-lifetime-isa',
    firstHome: 'https://www.gov.uk/guidance/lifetime-isa-withdrawals-for-a-first-time-residential-purchase',
    bonusTiming: 'https://www.gov.uk/guidance/digital-reporting-for-lifetime-isas',
  },
} as const;

/** Non-negative integer pence, rounded once to nearest penny; exact halves round up. */
function roundedFraction(pence: number, numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(pence) || pence < 0) throw new Error('Enter non-negative integer pence.');
  const result = Number((BigInt(pence) * BigInt(numerator) * 2n + BigInt(denominator)) / (2n * BigInt(denominator)));
  if (!Number.isSafeInteger(result)) throw new Error('Amount exceeds the supported range.');
  return result;
}
export function lifetimeIsaBonus(pence: number): number {
  return roundedFraction(pence, LIFETIME_ISA_RULES.bonusRateBps, 10_000);
}
export function withdrawalCharge(amountPence: number) {
  const chargePence = roundedFraction(amountPence, LIFETIME_ISA_RULES.withdrawalChargeBps, 10_000);
  // In a fully bonused pot with no growth, own money is 4/5 of the pot.
  // A 25% charge leaves 3/4: the difference is 1/20 of the withdrawn pot.
  return { chargePence, netReceivedPence: amountPence - chargePence,
    ownContributionLostPence: roundedFraction(amountPence, 1, 20) };
}
export function firstHomeEligibilityDate(openedOn: string): string {
  calendarDateSchema.parse(openedOn);
  return addCalendarMonths(openedOn, LIFETIME_ISA_RULES.firstHomeWaitingMonths);
}
export function lifetimeIsaEligibility(dateOfBirth: string | null, date: string) {
  calendarDateSchema.parse(date);
  if (!dateOfBirth) return { canOpen: null, canContribute: null, stopsOn: null, stopsTaxYear: null };
  calendarDateSchema.parse(dateOfBirth);
  const stopsOn = addCalendarMonths(dateOfBirth, LIFETIME_ISA_RULES.contributionsStopAge * 12);
  return {
    canOpen: date >= addCalendarMonths(dateOfBirth, LIFETIME_ISA_RULES.minimumOpeningAge * 12) &&
      date < addCalendarMonths(dateOfBirth, (LIFETIME_ISA_RULES.maximumOpeningAge + 1) * 12),
    canContribute: date >= addCalendarMonths(dateOfBirth, 18 * 12) && date < stopsOn,
    stopsOn, stopsTaxYear: ukTaxYear(stopsOn),
  };
}
export type LifetimeIsaContext = {
  accounts: readonly SavingsAccount[];
  entries: readonly Contribution[];
  asOf: string;
  dateOfBirth?: string | null | undefined;
};
type Entitlement = { entry: Contribution; eligiblePence: number; bonusPence: number };

/** Allocate the annual limit across ALL LISAs, in payment order, without counting plans. */
function entitlements(context: LifetimeIsaContext, includePlans = false): Entitlement[] {
  const ids = new Set(context.accounts.filter((a) => a.isIsa && a.isaType === 'lifetime').map((a) => a.id));
  const used = new Map<string, number>();
  return context.entries.filter((entry) => ids.has(entry.accountId) && entry.isaTreatment === 'subscription' &&
    entry.kind === 'deposit' && entry.amountPence > 0 && (includePlans || (!entry.isPlanned && entry.contributedOn <= context.asOf)))
    .sort((a, b) => a.contributedOn.localeCompare(b.contributedOn) || a.id.localeCompare(b.id))
    .map((entry) => {
      const prior = used.get(entry.taxYear) ?? 0;
      const limit = limitsForTaxYear(entry.taxYear).lifetimePence;
      const eligiblePence = lifetimeIsaEligibility(context.dateOfBirth ?? null, entry.contributedOn).canContribute === false
        ? 0 : Math.min(entry.amountPence, Math.max(0, limit - prior));
      used.set(entry.taxYear, prior + eligiblePence);
      // Round the year's cumulative entitlement once; distribute only the increment.
      return { entry, eligiblePence, bonusPence: lifetimeIsaBonus(prior + eligiblePence) - lifetimeIsaBonus(prior) };
    });
}

export function summariseLifetimeIsa(context: LifetimeIsaContext, accountId?: string) {
  const eligible = entitlements(context);
  const ids = new Set(context.accounts.filter((a) => a.isIsa && a.isaType === 'lifetime' &&
    (!accountId || a.id === accountId)).map((a) => a.id));
  const posted = context.entries.filter((e) => ids.has(e.accountId) && !e.isPlanned && e.contributedOn <= context.asOf);
  const years = new Set([ukTaxYear(context.asOf), ...posted.map((e) => e.kind === 'government_bonus' ? e.bonusForTaxYear ?? e.taxYear : e.taxYear)]);
  const byTaxYear = [...years].sort().map((taxYear) => {
    const rows = posted.filter((e) => e.taxYear === taxYear && e.kind === 'deposit' && e.isaTreatment === 'subscription');
    const contributionsPence = rows.reduce((sum, e) => sum + Math.max(0, e.amountPence), 0);
    const due = eligible.filter((e) => ids.has(e.entry.accountId) && e.entry.taxYear === taxYear);
    const bonusDuePence = due.reduce((sum, e) => sum + e.bonusPence, 0);
    const bonusReceivedPence = posted.filter((e) => e.kind === 'government_bonus' &&
      (e.bonusForTaxYear ?? e.taxYear) === taxYear).reduce((sum, e) => sum + e.amountPence, 0);
    const limits = limitsForTaxYear(taxYear);
    const room = Math.max(0, summariseIsaAllowance(activityIsaSubscriptions(context.accounts, context.entries, taxYear, context.asOf), limits).lifetimeSubscriptionRoomPence);
    let receivedLeft = bonusReceivedPence;
    const pending = due.flatMap((e) => {
      const covered = Math.min(receivedLeft, e.bonusPence);
      receivedLeft -= covered;
      return e.bonusPence > covered ? [{ contributionId: e.entry.id, contributedOn: e.entry.contributedOn,
        pendingPence: e.bonusPence - covered, overdue: calendarDaysBetween(e.entry.contributedOn, context.asOf) > LIFETIME_ISA_RULES.overdueBonusDays }] : [];
    });
    return { taxYear, contributionsPence, bonusDuePence, bonusReceivedPence,
      bonusPendingPence: Math.max(0, bonusDuePence - bonusReceivedPence), remainingContributionRoomPence: room,
      remainingBonusRoomPence: lifetimeIsaBonus(room), pending };
  });
  const eligibility = lifetimeIsaEligibility(context.dateOfBirth ?? null, context.asOf);
  const current = byTaxYear.find((y) => y.taxYear === ukTaxYear(context.asOf))!;
  let futureBonusPotentialPence: number | null = null;
  if (eligibility.stopsOn) {
    futureBonusPotentialPence = 0;
    if (eligibility.canContribute) {
      futureBonusPotentialPence = current.remainingBonusRoomPence;
      const finalYear = Number(ukTaxYear(addCalendarDays(eligibility.stopsOn, -1)).slice(0, 4));
      for (let year = Number(current.taxYear.slice(0, 4)) + 1; year <= finalYear; year++)
        futureBonusPotentialPence += lifetimeIsaBonus(limitsForTaxYear(`${year}/${String((year + 1) % 100).padStart(2, '0')}`).lifetimePence);
    }
  }
  const account = accountId ? context.accounts.find((a) => a.id === accountId) : undefined;
  const firstPayment = posted.filter((e) => e.kind === 'deposit' && e.isaTreatment === 'subscription').sort((a, b) => a.contributedOn.localeCompare(b.contributedOn))[0]?.contributedOn;
  return { byTaxYear, current, ...eligibility, futureBonusPotentialPence,
    totalContributionsPence: byTaxYear.reduce((s, y) => s + y.contributionsPence, 0),
    totalBonusPence: byTaxYear.reduce((s, y) => s + y.bonusReceivedPence, 0),
    totalBonusPendingPence: byTaxYear.reduce((s, y) => s + y.bonusPendingPence, 0),
    firstHomeEligibleOn: account ? firstHomeEligibilityDate(firstPayment ?? account.openedOn) : null,
    firstHomeDateAssumed: !firstPayment,
  };
}

/** One explicit opt-in, saved atomically with the contribution; tax year follows the contribution. */
export function plannedLifetimeIsaBonus(context: LifetimeIsaContext, contribution: Contribution) {
  if (contribution.kind !== 'deposit' || contribution.isaTreatment !== 'subscription') return null;
  const augmented = { ...context, entries: [...context.entries.filter((e) => e.id !== contribution.id), contribution] };
  const item = entitlements(augmented, true).find((e) => e.entry.id === contribution.id);
  if (!item?.bonusPence) return null;
  const date = addCalendarDays(contribution.contributedOn, LIFETIME_ISA_RULES.estimatedBonusDelayDays);
  return { accountId: contribution.accountId, amountPence: item.bonusPence, contributedOn: date,
    taxYear: ukTaxYear(date), bonusForTaxYear: contribution.taxYear, kind: 'government_bonus' as const,
    affectsBalance: true, isaTreatment: 'none' as const, isIsaSubscription: false, isPlanned: true,
    transferId: null, note: `Expected bonus for contribution on ${contribution.contributedOn}. Timing is an estimate.` };
}
