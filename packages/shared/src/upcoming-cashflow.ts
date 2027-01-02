import { z } from 'zod';
import {
  billOccurrencesSliced,
  booleanParam,
  parseMultiValue,
  resolveBillSource,
  OVERDUE_BILL_STATUSES,
  type BillGraphData,
  type BillSourceNameMap,
  type BillSourceRef,
  type QueryResult,
} from './bill-queries';
import { billReserve } from './bills';
import { addCalendarDays, calendarDaysBetween, daysInCalendarMonth } from './calendar';
import {
  creditCardFigures,
  creditStatementProgress,
  suggestedDueDate,
  suggestedStatementDate,
  type CreditBalanceSnapshot,
  type CreditCard,
  type CreditEntry,
  type CreditStatement,
} from './credit';
import { calendarDateSchema, isConnectionStale, type Contribution, type SavingsAccount } from './savings';
import { londonDate } from './tax-year';

export const upcomingIncludeValues = [
  'bills',
  'cards',
  'regular_savers',
  'penny_challenge',
  'loans',
] as const;
export type UpcomingIncludeKind = (typeof upcomingIncludeValues)[number];

export const upcomingSourceKindValues = ['account', 'card', 'none'] as const;
export const upcomingCardAmountValues = ['statement_remaining', 'minimum', 'direct_debit'] as const;

const csvInput = z.union([z.string(), z.array(z.string())]).optional();

export const upcomingCashflowQuerySchema = z
  .object({
    from: calendarDateSchema.optional(),
    to: calendarDateSchema.optional(),
    asOf: calendarDateSchema.optional(),
    include: csvInput,
    includeOverdue: booleanParam.optional(),
    includePaid: booleanParam.optional(),
    sourceKind: csvInput,
    sourceId: csvInput,
    cardAmount: z.enum(upcomingCardAmountValues).default('statement_remaining'),
    groupBy: z.enum(['source', 'date']).default('source'),
    sortDir: z.enum(['asc', 'desc']).default('asc'),
    view: z.enum(['compact', 'full']).default('compact'),
  })
  .strict();

export type UpcomingCashflowQuery = z.infer<typeof upcomingCashflowQuerySchema>;

export type UpcomingItem = {
  id: string;
  kind:
    | 'bill'
    | 'subscription'
    | 'one_off'
    | 'card_repayment'
    | 'regular_saver_deposit'
    | 'penny_challenge'
    | 'loan_payment';
  name: string;
  dueOn: string;
  amountPence: number | null;
  remainingPence: number | null;
  estimated: boolean;
  status: string;
  paid: boolean;
  source: BillSourceRef | null;
  sourceInferred: boolean;
  optional?: boolean;
  targetId?: string;
  personalPence?: number | null;
  overdue: boolean;
};

export type UpcomingSourceGroup = {
  source: BillSourceRef | null;
  balancePence: number | null;
  balanceRecordedOn: string | null;
  balanceStale: boolean;
  /** Sync provenance of the funding source (PRJ-2524). */
  connectionStatus: string | null;
  connectionStale: boolean;
  /** Source ids whose bank connection is down / needs renewal. */
  staleSources: string[];
  items: UpcomingItem[];
  count: number;
  duePence: number;
  optionalPence: number;
  pennyChallengePence: number;
  unknownCount: number;
  projectedBalancePence: number | null;
  shortfallPence: number | null;
  firstShortfallOn: string | null;
  hasUnknownAmounts: boolean;
};

export type UpcomingDayGroup = {
  date: string;
  items: UpcomingItem[];
  duePence: number;
  unknownCount: number;
};

export type UpcomingCashflowAccountInput = {
  account: SavingsAccount;
  balancePence: number | null;
  balanceRecordedOn: string | null;
  balanceStale: boolean;
};

export type UpcomingCashflowInput = {
  bills: BillGraphData;
  accounts: readonly UpcomingCashflowAccountInput[];
  contributions: readonly Contribution[];
  cards: readonly CreditCard[];
  cardEntries: readonly CreditEntry[];
  cardStatements: readonly CreditStatement[];
  cardSnapshots: readonly CreditBalanceSnapshot[];
};

export type UpcomingCashflowResponse = {
  asOf: string;
  from: string;
  to: string;
  groupBy: 'source' | 'date';
  groups?: UpcomingSourceGroup[];
  days?: UpcomingDayGroup[];
  totals: {
    count: number;
    duePence: number;
    unknownCount: number;
    shortfallPence: number;
    sourcesShort: number;
    unassignedCount: number;
  };
  estimated: true;
  assumptions: string[];
  notes: string[];
};

function endOfMonth(date: string): string {
  const [y, m] = date.split('-').map(Number);
  const next = m === 12 ? [y! + 1, 1] : [y!, m! + 1];
  const nextFirst = `${String(next[0]).padStart(4, '0')}-${String(next[1]).padStart(2, '0')}-01`;
  return addCalendarDays(nextFirst, -1);
}

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endYm = to.slice(0, 7);
  while (true) {
    const ym = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
    if (ym > endYm) break;
    out.push(ym);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

function clampDayInMonth(ym: string, day: number): string {
  const maxDay = daysInCalendarMonth(`${ym}-01`);
  return `${ym}-${String(Math.min(Math.max(1, day), maxDay)).padStart(2, '0')}`;
}

export function buildUpcomingCashflow(
  data: UpcomingCashflowInput,
  rawQuery: unknown,
  nowToday = londonDate(),
): QueryResult<UpcomingCashflowResponse> {
  const parsed = upcomingCashflowQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid input', issues: parsed.error.flatten() };
  }
  const q = parsed.data;
  const asOf = q.asOf ?? nowToday;
  const from = q.from ?? asOf;
  const to = q.to ?? endOfMonth(from);
  if (from > to) {
    return {
      ok: false,
      error: 'Invalid input',
      issues: { formErrors: ['from cannot be after to.'], fieldErrors: {} },
    };
  }
  if (calendarDaysBetween(from, to) > 366) {
    return {
      ok: false,
      error: 'Invalid input',
      issues: { formErrors: ['Range cannot exceed 366 days.'], fieldErrors: {} },
    };
  }

  const includeRaw = parseMultiValue(q.include);
  const includeAllowed = new Set<string>(upcomingIncludeValues);
  for (const val of includeRaw) {
    if (!includeAllowed.has(val)) {
      return {
        ok: false,
        error: 'Invalid input',
        issues: {
          formErrors: [`Invalid include value "${val}". Allowed: ${upcomingIncludeValues.join(', ')}.`],
          fieldErrors: {},
        },
      };
    }
  }
  const includeSet = new Set<UpcomingIncludeKind>(
    includeRaw.length > 0 ? (includeRaw as UpcomingIncludeKind[]) : [...upcomingIncludeValues],
  );

  const sourceKindsRaw = parseMultiValue(q.sourceKind);
  const sourceKindAllowed = new Set<string>(upcomingSourceKindValues);
  for (const val of sourceKindsRaw) {
    if (!sourceKindAllowed.has(val)) {
      return {
        ok: false,
        error: 'Invalid input',
        issues: {
          formErrors: [`Invalid sourceKind value "${val}". Allowed: ${upcomingSourceKindValues.join(', ')}.`],
          fieldErrors: {},
        },
      };
    }
  }
  const sourceKindSet = new Set<string>(sourceKindsRaw);
  const sourceIdSet = new Set<string>(parseMultiValue(q.sourceId));

  const includeOverdue = q.includeOverdue ?? true;
  const includePaid = q.includePaid ?? false;

  const accountById = new Map(data.accounts.map((a) => [a.account.id, a]));
  const cardById = new Map(data.cards.map((c) => [c.id, c]));
  const sourceNames: BillSourceNameMap = {
    accounts: new Map(data.accounts.map((a) => [a.account.id, a.account.name])),
    cards: new Map(data.cards.map((c) => [c.id, c.name || c.issuer])),
  };

  const items: UpcomingItem[] = [];

  // 1. Bills / subscriptions / one-offs
  if (includeSet.has('bills')) {
    const computeFrom = includeOverdue ? addCalendarDays(from, -740) : from;
    const occs = billOccurrencesSliced(
      {
        bills: data.bills.bills,
        revisions: data.bills.revisions,
        overrides: data.bills.overrides,
        allocations: data.bills.allocations,
      },
      computeFrom,
      to,
      asOf,
    );
    const billById = new Map(data.bills.bills.map((b) => [b.id, b]));
    for (const occ of occs) {
      const bill = billById.get(occ.billId);
      if (!bill || bill.archivedAt != null) continue;
      const settled = occ.status === 'paid' || occ.status === 'skipped' || occ.status === 'waived';
      if (!includePaid && settled) continue;
      if (occ.dueOn < from) {
        if (!includeOverdue) continue;
        if (!(OVERDUE_BILL_STATUSES as readonly string[]).includes(occ.status)) continue;
      }
      const reserve = occ.config.shareBps < 10000 ? billReserve(occ, asOf) : null;
      items.push({
        id: `bill:${occ.id}`,
        kind: bill.type,
        name: bill.name,
        dueOn: occ.dueOn,
        amountPence: occ.amountPence,
        remainingPence: occ.remainingPence,
        estimated: occ.config.variable === true,
        status: occ.status,
        paid: occ.status === 'paid',
        source: resolveBillSource(occ.config.source, sourceNames),
        sourceInferred: false,
        ...(reserve && q.view === 'full' ? { personalPence: reserve.personalPence } : {}),
        overdue: occ.dueOn < asOf && (OVERDUE_BILL_STATUSES as readonly string[]).includes(occ.status),
      });
    }
  }

  // 2. Credit-card repayments
  if (includeSet.has('cards')) {
    for (const card of data.cards) {
      if (card.archivedAt != null || card.status === 'closed') continue;
      const lastRepayment = [...data.cardEntries]
        .filter(
          (e) =>
            e.cardId === card.id &&
            e.kind === 'payment' &&
            e.status === 'posted' &&
            e.fundingAccountId != null,
        )
        .sort((a, b) => b.postedOn.localeCompare(a.postedOn) || b.id.localeCompare(a.id))[0];
      const inferredSource: BillSourceRef | null = lastRepayment?.fundingAccountId
        ? {
            kind: 'account',
            id: lastRepayment.fundingAccountId,
            name: sourceNames.accounts.get(lastRepayment.fundingAccountId) ?? null,
          }
        : null;

      const configuredSource: BillSourceRef | null = card.directDebitAccountId
        ? {
            kind: 'account',
            id: card.directDebitAccountId,
            name: sourceNames.accounts.get(card.directDebitAccountId) ?? null,
          }
        : null;
      const repaymentSource = configuredSource ?? inferredSource;
      const sourceInferred = configuredSource == null && inferredSource != null;

      const cardStmts = data.cardStatements.filter((s) => s.cardId === card.id);
      let coveredWindow = false;
      for (const stmt of cardStmts) {
        const progress = creditStatementProgress(stmt, data.cardEntries, data.cardStatements, asOf);
        const inWindow = stmt.dueOn >= from && stmt.dueOn <= to;
        const isOverdueUnpaid =
          includeOverdue &&
          stmt.dueOn < from &&
          progress.status !== 'paid' &&
          progress.status !== 'superseded';
        if (!inWindow && !isOverdueUnpaid) continue;
        coveredWindow = true;
        if (!includePaid && (progress.status === 'paid' || progress.status === 'superseded')) continue;

        let remainingPence: number | null = progress.remainingPence;
        if (q.cardAmount === 'minimum') {
          remainingPence = progress.minimumRemainingPence;
        } else if (q.cardAmount === 'direct_debit') {
          if (card.directDebit === 'minimum') remainingPence = progress.minimumRemainingPence;
          else if (card.directDebit === 'fixed') remainingPence = card.directDebitAmountPence ?? progress.remainingPence;
          else remainingPence = progress.remainingPence;
        }
        items.push({
          id: `card:${stmt.id}`,
          kind: 'card_repayment',
          name: `${card.name || card.issuer} statement repayment`,
          dueOn: stmt.dueOn,
          amountPence: stmt.balancePence,
          remainingPence,
          estimated: q.cardAmount === 'direct_debit' && card.directDebit === 'fixed',
          status: progress.status,
          paid: progress.status === 'paid',
          source: repaymentSource,
          sourceInferred,
          overdue: progress.status === 'overdue',
        });
      }
      if (!coveredWindow && card.statementDay) {
        const suggestedStmtOn = suggestedStatementDate(card, asOf);
        const suggestedDue = suggestedDueDate(suggestedStmtOn, card);
        if (suggestedDue >= from && suggestedDue <= to) {
          const estAmount = card.expectedMonthlyRepaymentPence ?? null;
          items.push({
            id: `card:${card.id}:${suggestedDue}`,
            kind: 'card_repayment',
            name: `${card.name || card.issuer} repayment (no statement)`,
            dueOn: suggestedDue,
            amountPence: estAmount,
            remainingPence: estAmount,
            estimated: true,
            status: 'no_statement',
            paid: false,
            source: repaymentSource,
            sourceInferred,
            overdue: false,
          });
        }
      }
    }
  }

  const months = monthsBetween(from, to);

  // 3. Regular-saver deposits
  if (includeSet.has('regular_savers')) {
    for (const accInfo of data.accounts) {
      const acc = accInfo.account;
      if (acc.archivedAt != null || acc.status !== 'active' || acc.type !== 'regular_saver' || !acc.depositDay) {
        continue;
      }
      for (const ym of months) {
        const dueOn = clampDayInMonth(ym, acc.depositDay);
        if (dueOn < from || dueOn > to) continue;
        const paidThisMonth = data.contributions.some(
          (c) =>
            c.accountId === acc.id &&
            !c.isPlanned &&
            (c.kind === 'deposit' || c.kind === 'transfer_in') &&
            c.contributedOn.startsWith(ym),
        );
        if (!includePaid && paidThisMonth) continue;
        const amt = acc.monthlyLimitPence ?? null;
        const saverSource: BillSourceRef | null = acc.fundingAccountId
          ? {
              kind: 'account',
              id: acc.fundingAccountId,
              name: sourceNames.accounts.get(acc.fundingAccountId) ?? null,
            }
          : null;
        items.push({
          id: `saver:${acc.id}:${dueOn}`,
          kind: 'regular_saver_deposit',
          name: `${acc.name} regular saver deposit`,
          dueOn,
          amountPence: amt,
          remainingPence: paidThisMonth ? 0 : amt,
          estimated: true,
          status: paidThisMonth ? 'paid' : 'planned',
          paid: paidThisMonth,
          source: saverSource,
          sourceInferred: false,
          optional: true,
          ...(q.view === 'full' ? { targetId: acc.id } : {}),
          overdue: !paidThisMonth && dueOn < asOf,
        });
      }
    }
  }

  // 4. Penny challenge daily deposits
  if (includeSet.has('penny_challenge')) {
    for (const accInfo of data.accounts) {
      const acc = accInfo.account;
      const pc = acc.pennyChallenge;
      if (acc.archivedAt != null || acc.status !== 'active' || !pc || !pc.enabled) continue;
      const endOn = addCalendarDays(pc.startOn, pc.lengthDays - 1);
      const start = from > pc.startOn ? from : pc.startOn;
      const stop = to < endOn ? to : endOn;
      if (start > stop) continue;
      const pennySource: BillSourceRef = pc.fundingAccountId
        ? {
            kind: 'account',
            id: pc.fundingAccountId,
            name: sourceNames.accounts.get(pc.fundingAccountId) ?? null,
          }
        : { kind: 'account', id: acc.id, name: acc.name };
      const depositDates = new Set(
        data.contributions
          .filter(
            (c) =>
              c.accountId === acc.id &&
              !c.isPlanned &&
              (c.kind === 'deposit' || c.kind === 'transfer_in')
          )
          .map((c) => c.contributedOn)
      );
      for (let d = start; d <= stop; d = addCalendarDays(d, 1)) {
        const dayNum = calendarDaysBetween(pc.startOn, d) + 1;
        let mult = pc.multiplier ?? 1;
        if (pc.schedule && pc.schedule.length > 0) {
          const sorted = [...pc.schedule].sort((a, b) => a.fromDay - b.fromDay);
          for (const step of sorted) {
            if (dayNum >= step.fromDay) mult = step.multiplier;
          }
        }
        const amountPence = dayNum * pc.incrementPence * mult;
        const paid = depositDates.has(d);
        if (!includePaid && paid) continue;
        const status = paid ? 'paid' : d < asOf ? 'missed' : 'planned';
        items.push({
          id: `penny:${acc.id}:${d}`,
          kind: 'penny_challenge',
          name: `${acc.name} penny challenge (day ${dayNum})`,
          dueOn: d,
          amountPence,
          remainingPence: paid ? 0 : amountPence,
          estimated: false,
          status,
          paid,
          source: pennySource,
          sourceInferred: false,
          overdue: !paid && d < asOf,
        });
      }
    }
  }

  // 5. Loan payments
  if (includeSet.has('loans')) {
    for (const accInfo of data.accounts) {
      const acc = accInfo.account;
      if (acc.archivedAt != null || acc.status !== 'active') continue;
      if (acc.type !== 'loan' && acc.type !== 'student_loan') continue;
      const monthly = acc.monthlyPaymentPence ?? null;
      if (!monthly || monthly <= 0) continue;
      const payDay = Number(acc.openedOn.slice(8, 10)) || 1;
      for (const ym of months) {
        const dueOn = clampDayInMonth(ym, payDay);
        if (dueOn < from || dueOn > to) continue;
        if (acc.endsOn && dueOn > acc.endsOn) continue;
        items.push({
          id: `loan:${acc.id}:${dueOn}`,
          kind: 'loan_payment',
          name: `${acc.name} loan payment`,
          dueOn,
          amountPence: monthly,
          remainingPence: monthly,
          estimated: true,
          status: 'planned',
          paid: false,
          source: null,
          sourceInferred: false,
          overdue: dueOn < asOf,
        });
      }
    }
  }

  // Apply source filters
  const filtered = items.filter((item) => {
    const kind = item.source?.kind ?? 'none';
    if (sourceKindSet.size > 0 && !sourceKindSet.has(kind)) return false;
    if (sourceIdSet.size > 0 && (!item.source || !sourceIdSet.has(item.source.id))) return false;
    return true;
  });

  const sortedItems = [...filtered].sort(
    (a, b) => a.dueOn.localeCompare(b.dueOn) || a.id.localeCompare(b.id),
  );

  // Build totals
  const unpaidItems = sortedItems.filter((i) => !i.paid);
  const totalDuePence = unpaidItems
    .filter((i) => !i.optional && i.remainingPence != null)
    .reduce((sum, i) => sum + i.remainingPence!, 0);
  const totalUnknownCount = unpaidItems.filter((i) => !i.optional && i.remainingPence == null).length;
  const unassignedCount = unpaidItems.filter((i) => i.source == null).length;

  const baseAssumptions =
    q.view === 'compact'
      ? ['Projected balances use latest known balances minus unpaid known-amount items due in the window.']
      : [
          'Projected balances use latest known balances minus unpaid known-amount items due in the window.',
          'Card funding accounts are inferred from the most recent posted repayment when available.',
          'Regular-saver deposits are marked optional; penny-challenge moves count against the challenge account.',
          'Monzo Flex or unmodelled buy-now-pay-later plans appear only if stored as a bill or loan account.',
        ];
  const notes = [
    'Card charges and direct debits dated on weekends or bank holidays may post on the next working day.',
  ];

  if (q.groupBy === 'date') {
    const byDay = new Map<string, UpcomingItem[]>();
    for (const item of sortedItems) {
      const list = byDay.get(item.dueOn);
      if (list) list.push(item);
      else byDay.set(item.dueOn, [item]);
    }
    const days: UpcomingDayGroup[] = [...byDay.entries()]
      .sort(([a], [b]) => (q.sortDir === 'desc' ? b.localeCompare(a) : a.localeCompare(b)))
      .map(([date, list]) => ({
        date,
        items: list,
        duePence: list
          .filter((i) => !i.paid && !i.optional && i.remainingPence != null)
          .reduce((s, i) => s + i.remainingPence!, 0),
        unknownCount: list.filter((i) => !i.paid && !i.optional && i.remainingPence == null).length,
      }));
    return {
      ok: true,
      data: {
        asOf,
        from,
        to,
        groupBy: 'date',
        days,
        totals: {
          count: unpaidItems.length,
          duePence: totalDuePence,
          unknownCount: totalUnknownCount,
          shortfallPence: 0,
          sourcesShort: 0,
          unassignedCount,
        },
        estimated: true,
        assumptions: baseAssumptions,
        notes,
      },
    };
  }

  // groupBy === 'source'
  const bySource = new Map<string, { source: BillSourceRef | null; items: UpcomingItem[] }>();
  for (const item of sortedItems) {
    const key = item.source ? `${item.source.kind}:${item.source.id}` : 'unassigned';
    const existing = bySource.get(key) ?? { source: item.source, items: [] };
    existing.items.push(item);
    bySource.set(key, existing);
  }

  const groups: UpcomingSourceGroup[] = [...bySource.values()].map(({ source, items: groupItems }) => {
    let balancePence: number | null = null;
    let balanceRecordedOn: string | null = null;
    let balanceStale = false;
    let connectionStatus: string | null = null;
    if (source?.kind === 'account') {
      const info = accountById.get(source.id);
      if (info) {
        balancePence = info.balancePence;
        balanceRecordedOn = info.balanceRecordedOn;
        balanceStale = info.balanceStale;
        connectionStatus = info.account.connectionStatus ?? null;
      }
    } else if (source?.kind === 'card') {
      const card = cardById.get(source.id);
      if (card) {
        const figs = creditCardFigures(card, data.cardEntries, data.cardStatements, asOf, data.cardSnapshots);
        balancePence = figs.debtPence;
        balanceRecordedOn = figs.latestStatement?.statementOn ?? null;
        connectionStatus = card.connectionStatus ?? null;
      }
    }
    const connectionStale = isConnectionStale(connectionStatus);

    const duePence = groupItems
      .filter((i) => !i.paid && !i.optional && i.kind !== 'penny_challenge' && i.remainingPence != null)
      .reduce((s, i) => s + i.remainingPence!, 0);
    const optionalPence = groupItems
      .filter((i) => !i.paid && i.optional && i.remainingPence != null)
      .reduce((s, i) => s + i.remainingPence!, 0);
    const pennyChallengePence = groupItems
      .filter((i) => !i.paid && i.kind === 'penny_challenge' && i.remainingPence != null)
      .reduce((s, i) => s + i.remainingPence!, 0);
    const unknownCount = groupItems.filter((i) => !i.paid && !i.optional && i.remainingPence == null).length;

    // Running-balance shortfall matching paymentCoverageForecast rules
    let projectedBalancePence: number | null = null;
    let shortfallPence: number | null = null;
    let firstShortfallOn: string | null = null;
    if (source?.kind === 'account' && balancePence != null) {
      let running = balancePence;
      let maxShortfall = 0;
      for (const item of groupItems) {
        if (item.paid || item.optional || item.remainingPence == null) continue;
        running -= item.remainingPence;
        if (running < 0) {
          if (firstShortfallOn === null) firstShortfallOn = item.dueOn;
          if (-running > maxShortfall) maxShortfall = -running;
        }
      }
      projectedBalancePence = balancePence - duePence - pennyChallengePence;
      shortfallPence = Math.max(0, maxShortfall);
    }

    return {
      source,
      balancePence,
      balanceRecordedOn,
      balanceStale,
      connectionStatus,
      connectionStale,
      staleSources: connectionStale && source ? [source.id] : [],
      items: groupItems,
      count: groupItems.length,
      duePence,
      optionalPence,
      pennyChallengePence,
      unknownCount,
      projectedBalancePence,
      shortfallPence,
      firstShortfallOn,
      hasUnknownAmounts: unknownCount > 0,
    };
  });

  groups.sort((a, b) => {
    if (a.source == null && b.source == null) return 0;
    if (a.source == null) return 1;
    if (b.source == null) return -1;
    const na = a.source.name ?? a.source.id;
    const nb = b.source.name ?? b.source.id;
    const cmp = na.localeCompare(nb, 'en', { sensitivity: 'base' });
    return (q.sortDir === 'desc' ? -cmp : cmp) || a.source.id.localeCompare(b.source.id);
  });

  const shortfallPence = groups.reduce((s, g) => s + (g.shortfallPence ?? 0), 0);
  const sourcesShort = groups.filter((g) => (g.shortfallPence ?? 0) > 0).length;

  return {
    ok: true,
    data: {
      asOf,
      from,
      to,
      groupBy: 'source',
      groups,
      totals: {
        count: unpaidItems.length,
        duePence: totalDuePence,
        unknownCount: totalUnknownCount,
        shortfallPence,
        sourcesShort,
        unassignedCount,
      },
      estimated: true,
      assumptions: baseAssumptions,
      notes,
    },
  };
}
