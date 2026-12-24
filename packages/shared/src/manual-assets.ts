/**
 * Multi-currency account and manual asset valuation helpers (property, crypto, other holdings) (PRJ-2131).
 */

export type ManualAssetKind = 'property' | 'crypto' | 'investment' | 'vehicle' | 'other';

export interface ManualAssetHolding {
  readonly id: string;
  readonly name: string;
  readonly kind: ManualAssetKind;
  readonly currency: string; // ISO-4217 uppercase
  readonly valueMinor: number; // minor units in `currency`
  readonly valuedDate: string; // YYYY-MM-DD
}

export function valueManualAssetsInGbpPence(
  holdings: readonly ManualAssetHolding[],
  fxRatesToGbp: Readonly<Record<string, number>> = {},
): {
  readonly totalGbpPence: number;
  readonly byKindPence: Record<string, number>;
  readonly missingFxCurrencies: string[];
} {
  let totalGbpPence = 0;
  const byKindPence: Record<string, number> = {};
  const missing = new Set<string>();

  for (const h of holdings) {
    const cur = h.currency.toUpperCase();
    let gbpPence: number;
    if (cur === 'GBP') {
      gbpPence = Math.round(h.valueMinor);
    } else {
      const rate = fxRatesToGbp[cur];
      if (!rate || !Number.isFinite(rate) || rate <= 0) {
        missing.add(cur);
        continue;
      }
      gbpPence = Math.round(h.valueMinor * rate);
    }
    totalGbpPence += gbpPence;
    byKindPence[h.kind] = (byKindPence[h.kind] ?? 0) + gbpPence;
  }

  return {
    totalGbpPence,
    byKindPence,
    missingFxCurrencies: [...missing].sort(),
  };
}
