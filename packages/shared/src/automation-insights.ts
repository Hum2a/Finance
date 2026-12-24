/**
 * Pure integer-pence automation & intelligence helpers: merchant normalisation,
 * price-change & duplicate-charge detection, payday reconciliation, data
 * freshness score, real-term forecast and invoice payment matching.
 */

/** PRJ-2095: Normalise raw bank/Emma merchant descriptions for matching & grouping. */
export function normaliseMerchant(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(card|purchase|pos|deb|dd|so|bacs|fps|faster payment|ref|www\.|\.co\.uk|\.com)\b/gi, ' ')
    .replace(/\d{2}\/\d{2}(\/\d{2,4})?/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** PRJ-2095: Suggest a category from prior user-corrected merchant history. */
export function suggestCategoryFromHistory(
  description: string,
  history: { description: string; categoryId: string }[]
): { categoryId: string; confidenceBps: number; matches: number } | null {
  const key = normaliseMerchant(description);
  if (!key) return null;
  const counts = new Map<string, number>();
  let total = 0;
  for (const row of history) {
    if (normaliseMerchant(row.description) === key) {
      counts.set(row.categoryId, (counts.get(row.categoryId) ?? 0) + 1);
      total += 1;
    }
  }
  if (total === 0) return null;
  let bestId = '';
  let bestCount = 0;
  for (const [id, c] of counts.entries()) {
    if (c > bestCount) {
      bestId = id;
      bestCount = c;
    }
  }
  return {
    categoryId: bestId,
    confidenceBps: Number((BigInt(bestCount) * 10_000n + BigInt(total) / 2n) / BigInt(total)),
    matches: total,
  };
}

/** PRJ-2096: Detect subscription price changes across consecutive posted receipts. */
export function detectSubscriptionPriceChanges(
  receipts: { billId: string; paidOn: string; amountPence: number }[]
): { billId: string; previousOn: string; previousPence: number; latestOn: string; latestPence: number; deltaPence: number; deltaBps: number | null }[] {
  const byBill = new Map<string, { paidOn: string; amountPence: number }[]>();
  for (const r of receipts) {
    const list = byBill.get(r.billId) ?? [];
    list.push({ paidOn: r.paidOn, amountPence: r.amountPence });
    byBill.set(r.billId, list);
  }
  const changes: { billId: string; previousOn: string; previousPence: number; latestOn: string; latestPence: number; deltaPence: number; deltaBps: number | null }[] = [];
  for (const [billId, list] of byBill.entries()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.paidOn.localeCompare(b.paidOn));
    const prev = list[list.length - 2]!;
    const latest = list[list.length - 1]!;
    if (prev.amountPence !== latest.amountPence) {
      const deltaPence = latest.amountPence - prev.amountPence;
      const deltaBps = prev.amountPence > 0 ? Number((BigInt(deltaPence) * 10_000n) / BigInt(prev.amountPence)) : null;
      changes.push({ billId, previousOn: prev.paidOn, previousPence: prev.amountPence, latestOn: latest.paidOn, latestPence: latest.amountPence, deltaPence, deltaBps });
    }
  }
  return changes;
}

/** PRJ-2096: Detect likely duplicate charges (same normalised merchant, same amount, within windowDays). */
export function detectDuplicateCharges(
  txns: { id: string; description: string; postedOn: string; amountPence: number }[],
  windowDays = 3
): { merchantKey: string; amountPence: number; firstId: string; duplicateId: string; daysApart: number }[] {
  const sorted = [...txns].sort((a, b) => a.postedOn.localeCompare(b.postedOn) || a.id.localeCompare(b.id));
  const out: { merchantKey: string; amountPence: number; firstId: string; duplicateId: string; daysApart: number }[] = [];
  const lastSeen = new Map<string, { id: string; postedOn: string; amountPence: number; key: string }>();
  for (const t of sorted) {
    const key = normaliseMerchant(t.description);
    if (!key) continue;
    const bucket = `${key}|${t.amountPence}`;
    const prev = lastSeen.get(bucket);
    if (prev) {
      const diffMs = new Date(`${t.postedOn}T00:00:00Z`).getTime() - new Date(`${prev.postedOn}T00:00:00Z`).getTime();
      const daysApart = Math.round(diffMs / 86_400_000);
      if (daysApart >= 0 && daysApart <= windowDays) {
        out.push({ merchantKey: key, amountPence: t.amountPence, firstId: prev.id, duplicateId: t.id, daysApart });
      }
    }
    lastSeen.set(bucket, { id: t.id, postedOn: t.postedOn, amountPence: t.amountPence, key });
  }
  return out;
}

/** PRJ-2099: Compare payday allocation plan against actual movements in integer pence. */
export function paydayPlanVsActual(
  lines: { bucket: string; plannedPence: number; actualPence: number }[]
): {
  lines: { bucket: string; plannedPence: number; actualPence: number; variancePence: number }[];
  totalPlannedPence: number;
  totalActualPence: number;
  totalVariancePence: number;
} {
  let totalPlannedPence = 0;
  let totalActualPence = 0;
  const rows = lines.map((l) => {
    totalPlannedPence += l.plannedPence;
    totalActualPence += l.actualPence;
    return { ...l, variancePence: l.actualPence - l.plannedPence };
  });
  return { lines: rows, totalPlannedPence, totalActualPence, totalVariancePence: totalActualPence - totalPlannedPence };
}

/** PRJ-2100: Compute a 0–100 data freshness score across active accounts. */
export function dataFreshnessScore(
  accounts: { id: string; daysSinceUpdate: number | null; staleAfterDays?: number }[]
): { score: number; freshCount: number; staleCount: number; missingCount: number; totalCount: number } {
  if (accounts.length === 0) return { score: 100, freshCount: 0, staleCount: 0, missingCount: 0, totalCount: 0 };
  let freshCount = 0;
  let staleCount = 0;
  let missingCount = 0;
  for (const a of accounts) {
    if (a.daysSinceUpdate === null) missingCount += 1;
    else if (a.daysSinceUpdate > (a.staleAfterDays ?? 30)) staleCount += 1;
    else freshCount += 1;
  }
  const score = Math.round((freshCount * 100) / accounts.length);
  return { score, freshCount, staleCount, missingCount, totalCount: accounts.length };
}

/** PRJ-2103: Multi-year nominal vs inflation-adjusted (real) forecast using Fisher equation in bps. */
export function realTermForecast(input: {
  openingPence: number;
  annualContributionPence: number;
  nominalAerBps: number;
  inflationCpiBps: number;
  years: number;
}): {
  years: number;
  nominalClosingPence: number;
  realClosingPence: number;
  realRateBps: number;
  estimated: true;
  assumptions: string[];
} {
  const nominal = 1 + input.nominalAerBps / 10_000;
  const inflation = 1 + input.inflationCpiBps / 10_000;
  const realRate = nominal / inflation - 1;
  const realRateBps = Math.round(realRate * 10_000);
  let nomBal = input.openingPence;
  let realBal = input.openingPence;
  for (let y = 0; y < Math.max(0, input.years); y += 1) {
    nomBal = Math.round((nomBal + input.annualContributionPence) * nominal);
    realBal = Math.round((realBal + input.annualContributionPence) * (1 + realRate));
  }
  return {
    years: input.years,
    nominalClosingPence: nomBal,
    realClosingPence: realBal,
    realRateBps,
    estimated: true,
    assumptions: [
      'Annual compounding approximation with constant nominal AER and CPI inflation.',
      'Real rate computed using Fisher relation: (1 + r_nom) / (1 + cpi) - 1.',
      'Excludes taxes, fees and investment volatility.',
    ],
  };
}

/** PRJ-2122: Match unpaid/sent invoices against incoming bank transactions by exact amount and date window. */
export function matchInvoicePayments(input: {
  invoices: { id: string; number: string; amountPence: number; issuedOn: string }[];
  transactions: { id: string; amountPence: number; postedOn: string; description: string }[];
  maxDaysAfterIssue?: number;
}): { invoiceId: string; transactionId: string; amountPence: number; daysToPay: number }[] {
  const maxDays = input.maxDaysAfterIssue ?? 90;
  const usedTxns = new Set<string>();
  const matches: { invoiceId: string; transactionId: string; amountPence: number; daysToPay: number }[] = [];
  for (const inv of input.invoices) {
    const issuedMs = new Date(`${inv.issuedOn}T00:00:00Z`).getTime();
    const candidates = input.transactions.filter((t) => {
      if (usedTxns.has(t.id) || t.amountPence !== inv.amountPence || t.amountPence <= 0) return false;
      const days = Math.round((new Date(`${t.postedOn}T00:00:00Z`).getTime() - issuedMs) / 86_400_000);
      return days >= 0 && days <= maxDays;
    });
    if (candidates.length === 1) {
      const txn = candidates[0]!;
      usedTxns.add(txn.id);
      const daysToPay = Math.round((new Date(`${txn.postedOn}T00:00:00Z`).getTime() - issuedMs) / 86_400_000);
      matches.push({ invoiceId: inv.id, transactionId: txn.id, amountPence: inv.amountPence, daysToPay });
    }
  }
  return matches;
}
