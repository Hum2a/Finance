/**
 * Pure integer-pence household Money OS helpers: import coverage, idle-cash
 * moves, maturity action planning, tax what-if deltas, daily brief and cited
 * monthly review builders.
 */

/** PRJ-2094: Summarise import coverage and staleness per account. */
export function importCoverageSummary(
  accounts: { id: string; name: string; lastImportedOn: string | null; duplicateCount: number; rowCount: number }[],
  todayOn: string,
  staleAfterDays = 14
): {
  accounts: { id: string; name: string; lastImportedOn: string | null; daysSinceImport: number | null; stale: boolean; duplicateRateBps: number | null }[];
  staleCount: number;
  missingCount: number;
} {
  const todayMs = new Date(`${todayOn}T00:00:00Z`).getTime();
  let staleCount = 0;
  let missingCount = 0;
  const rows = accounts.map((a) => {
    const daysSinceImport = a.lastImportedOn
      ? Math.max(0, Math.round((todayMs - new Date(`${a.lastImportedOn}T00:00:00Z`).getTime()) / 86_400_000))
      : null;
    const stale = daysSinceImport === null || daysSinceImport > staleAfterDays;
    if (daysSinceImport === null) missingCount += 1;
    else if (stale) staleCount += 1;
    const duplicateRateBps =
      a.rowCount > 0 ? Number((BigInt(Math.max(0, a.duplicateCount)) * 10_000n + BigInt(a.rowCount) / 2n) / BigInt(a.rowCount)) : null;
    return { id: a.id, name: a.name, lastImportedOn: a.lastImportedOn, daysSinceImport, stale, duplicateRateBps };
  });
  return { accounts: rows, staleCount, missingCount };
}

/** PRJ-2107: Quantify annual interest gained by moving eligible idle cash to a benchmark rate. */
export function idleCashMoves(input: {
  accounts: { id: string; name: string; balancePence: number; aerBps: number; locked: boolean }[];
  benchmarkAerBps: number;
}): {
  moves: { id: string; name: string; balancePence: number; rateGapBps: number; annualGainPence: number }[];
  totalAnnualGainPence: number;
  estimated: true;
} {
  let totalAnnualGainPence = 0;
  const moves = input.accounts
    .filter((a) => !a.locked && a.balancePence > 0 && a.aerBps < input.benchmarkAerBps)
    .map((a) => {
      const rateGapBps = input.benchmarkAerBps - a.aerBps;
      const annualGainPence = Number((BigInt(a.balancePence) * BigInt(rateGapBps) + 5_000n) / 10_000n);
      totalAnnualGainPence += annualGainPence;
      return { id: a.id, name: a.name, balancePence: a.balancePence, rateGapBps, annualGainPence };
    })
    .sort((a, b) => b.annualGainPence - a.annualGainPence);
  return { moves, totalAnnualGainPence, estimated: true };
}

/** PRJ-2108: Compare maturity/bonus-expiry options by 12-month interest in integer pence. */
export function maturityActionPlan(input: {
  balancePence: number;
  maturesOn: string;
  stayAerBps: number;
  options: { id: string; name: string; aerBps: number }[];
}): {
  maturesOn: string;
  stayAnnualInterestPence: number;
  rankedOptions: { id: string; name: string; aerBps: number; annualInterestPence: number; gainVsStayPence: number }[];
  estimated: true;
} {
  const annual = (bps: number) => Number((BigInt(Math.max(0, input.balancePence)) * BigInt(Math.max(0, bps)) + 5_000n) / 10_000n);
  const stayAnnualInterestPence = annual(input.stayAerBps);
  const rankedOptions = input.options
    .map((o) => {
      const annualInterestPence = annual(o.aerBps);
      return { ...o, annualInterestPence, gainVsStayPence: annualInterestPence - stayAnnualInterestPence };
    })
    .sort((a, b) => b.annualInterestPence - a.annualInterestPence);
  return { maturesOn: input.maturesOn, stayAnnualInterestPence, rankedOptions, estimated: true };
}

/** PRJ-2116: Compare baseline vs what-if marginal tax liability in integer pence. */
export function taxWhatIfDelta(input: {
  incomeDeltaPence: number;
  marginalRateBps: number;
  isaShieldedPence?: number;
}): {
  taxableDeltaPence: number;
  taxDeltaPence: number;
  netTakeHomeDeltaPence: number;
  estimated: true;
} {
  const shielded = Math.max(0, input.isaShieldedPence ?? 0);
  const taxableDeltaPence = input.incomeDeltaPence - shielded;
  const raw = BigInt(taxableDeltaPence) * BigInt(input.marginalRateBps);
  const taxDeltaPence = raw >= 0n ? Number((raw + 5_000n) / 10_000n) : Number((raw - 5_000n) / 10_000n);
  return {
    taxableDeltaPence,
    taxDeltaPence,
    netTakeHomeDeltaPence: input.incomeDeltaPence - taxDeltaPence,
    estimated: true,
  };
}

/** PRJ-2147: Build a structured daily Money OS brief. */
export function buildDailyMoneyBrief(input: {
  dateOn: string;
  netWorthPence: number;
  liquidCashPence: number;
  creditDebtPence: number;
  billsDueNext7DaysPence: number;
  staleAccountCount: number;
}): {
  dateOn: string;
  headline: string;
  metrics: { label: string; valuePence?: number; valueCount?: number }[];
  attention: string[];
} {
  const attention: string[] = [];
  if (input.billsDueNext7DaysPence > input.liquidCashPence) {
    attention.push('Upcoming 7-day bills exceed liquid cash balance.');
  }
  if (input.staleAccountCount > 0) {
    attention.push(`${input.staleAccountCount} account(s) have stale or missing balances.`);
  }
  if (input.creditDebtPence > 0) {
    attention.push('Review credit card balances and due dates before statement close.');
  }
  return {
    dateOn: input.dateOn,
    headline: `Money brief for ${input.dateOn}: ${attention.length} item(s) to check`,
    metrics: [
      { label: 'Net worth', valuePence: input.netWorthPence },
      { label: 'Liquid cash', valuePence: input.liquidCashPence },
      { label: 'Credit debt', valuePence: input.creditDebtPence },
      { label: 'Bills due (7d)', valuePence: input.billsDueNext7DaysPence },
      { label: 'Stale accounts', valueCount: input.staleAccountCount },
    ],
    attention,
  };
}

/** PRJ-2148: Build a cited monthly review markdown summary from exact integer-pence figures. */
export function buildCitedMonthlyReview(input: {
  month: string;
  netWorthPence: number;
  incomePence: number;
  spendingPence: number;
  billsPence: number;
  creditDebtPence: number;
}): { month: string; markdown: string; citedFigures: Record<string, number> } {
  const gbp = (pence: number) => `${pence < 0 ? '-' : ''}£${(Math.abs(pence) / 100).toFixed(2)}`;
  const surplusPence = input.incomePence - input.spendingPence - input.billsPence;
  const markdown = [
    `# Finance Monthly Review — ${input.month}`,
    '',
    `- **Net worth**: ${gbp(input.netWorthPence)} (\`/api/net-worth/history\`)`,
    `- **Income**: ${gbp(input.incomePence)} (\`/api/income\`)`,
    `- **Bills**: ${gbp(input.billsPence)} (\`/api/bills\`)`,
    `- **Spending**: ${gbp(input.spendingPence)} (\`/api/transactions\`)`,
    `- **Estimated cash surplus**: ${gbp(surplusPence)}`,
    `- **Credit debt**: ${gbp(input.creditDebtPence)} (\`/api/credit\`)`,
  ].join('\n');
  return {
    month: input.month,
    markdown,
    citedFigures: {
      netWorthPence: input.netWorthPence,
      incomePence: input.incomePence,
      billsPence: input.billsPence,
      spendingPence: input.spendingPence,
      surplusPence,
      creditDebtPence: input.creditDebtPence,
    },
  };
}
