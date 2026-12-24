/**
 * Subscription cancellation assistant: detect candidates, build cancel deep-links,
 * and verify cancellation evidence (PRJ-2149).
 */
import { calendarDaysBetween } from './calendar';

export interface SubscriptionCharge {
  readonly id: string;
  readonly merchant: string;
  readonly date: string; // YYYY-MM-DD
  readonly amountPence: number;
}

export interface CancellationProposal {
  readonly merchant: string;
  readonly monthlyEstimatePence: number;
  readonly annualEstimatePence: number;
  readonly chargeCount: number;
  readonly lastChargeDate: string;
  readonly cancelUrl: string | null;
  readonly reason: string;
}

const KNOWN_CANCEL_URLS: Record<string, string> = {
  netflix: 'https://www.netflix.com/cancelplan',
  spotify: 'https://www.spotify.com/account/subscription/',
  'google ai pro': 'https://one.google.com/settings',
  'google one': 'https://one.google.com/settings',
  adobe: 'https://account.adobe.com/plans',
  apple: 'https://apps.apple.com/account/subscriptions',
  'amazon prime': 'https://www.amazon.co.uk/mc/manageprime',
};

export function lookupCancelUrl(merchant: string): string | null {
  const key = merchant.trim().toLowerCase();
  for (const [needle, url] of Object.entries(KNOWN_CANCEL_URLS)) {
    if (key.includes(needle)) return url;
  }
  return null;
}

/**
 * Group recurring charges by normalised merchant name and propose cancellation candidates.
 */
export function detectCancellationCandidates(
  charges: readonly SubscriptionCharge[],
  minCharges = 2,
): CancellationProposal[] {
  const groups = new Map<string, SubscriptionCharge[]>();
  for (const c of charges) {
    const k = c.merchant.trim().toLowerCase();
    const list = groups.get(k) ?? [];
    list.push(c);
    groups.set(k, list);
  }

  const proposals: CancellationProposal[] = [];
  for (const list of groups.values()) {
    if (list.length < minCharges) continue;
    const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date));
    const total = sorted.reduce((acc, c) => acc + Math.abs(c.amountPence), 0);
    const avg = Math.round(total / sorted.length);
    const merchant = sorted[0]!.merchant;
    proposals.push({
      merchant,
      monthlyEstimatePence: avg,
      annualEstimatePence: avg * 12,
      chargeCount: sorted.length,
      lastChargeDate: sorted[0]!.date,
      cancelUrl: lookupCancelUrl(merchant),
      reason: `Recurring merchant charged ${sorted.length} times (~${avg}p/charge)`,
    });
  }

  return proposals.sort((a, b) => b.annualEstimatePence - a.annualEstimatePence);
}

/**
 * Verify whether a cancelled subscription has stayed charge-free for at least `graceDays` after cancellation.
 */
export function verifyCancellationEvidence(
  merchant: string,
  cancelledDate: string,
  charges: readonly SubscriptionCharge[],
  todayLondon: string,
  graceDays = 35,
): {
  readonly status: 'verified' | 'awaiting_cycle' | 'unexpected_charge';
  readonly unexpectedCharges: SubscriptionCharge[];
  readonly daysSinceCancelled: number;
} {
  const key = merchant.trim().toLowerCase();
  const unexpectedCharges = charges.filter(
    (c) => c.merchant.trim().toLowerCase() === key && c.date > cancelledDate,
  );
  const daysSinceCancelled = calendarDaysBetween(cancelledDate, todayLondon);
  if (unexpectedCharges.length > 0) {
    return { status: 'unexpected_charge', unexpectedCharges, daysSinceCancelled };
  }
  return {
    status: daysSinceCancelled >= graceDays ? 'verified' : 'awaiting_cycle',
    unexpectedCharges: [],
    daysSinceCancelled,
  };
}
