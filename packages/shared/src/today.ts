/**
 * Pure integer-pence, Europe/London date-safe builders for:
 * - Today home actionable list (PRJ-2123)
 * - Deadline email / digest summary (PRJ-2089)
 */
import { calendarDaysBetween } from './calendar';
import { formatPence } from './money';

export type TodayItemKind =
  | 'bill_overdue'
  | 'bill_due'
  | 'card_due'
  | 'stale_balance'
  | 'trial_ending'
  | 'cancellation_deadline'
  | 'price_rise'
  | 'decision_needed';

export type TodayPriority = 'critical' | 'high' | 'medium' | 'low';

export type TodayActionItem = {
  id: string;
  kind: TodayItemKind;
  priority: TodayPriority;
  title: string;
  subtitle: string;
  dueOn: string | null;
  daysUntil: number | null;
  amountPence: number | null;
  estimated: boolean;
  route: string;
};

export type TodayActionInput = {
  /** Current Europe/London calendar date (`YYYY-MM-DD`). */
  todayOn: string;
  /** How many days ahead count as "due soon" (default 14). */
  lookaheadDays?: number;
  bills?: readonly {
    id: string;
    name: string;
    dueOn: string;
    amountPence: number | null;
    estimated?: boolean;
  }[];
  cards?: readonly {
    id: string;
    name: string;
    dueOn: string;
    minimumPence: number | null;
  }[];
  staleAccounts?: readonly {
    id: string;
    name: string;
    lastRecordedOn: string | null;
    staleAfterDays: number;
  }[];
  deadlines?: readonly {
    id: string;
    kind: 'trial_ending' | 'cancellation_deadline' | 'price_rise';
    title: string;
    dueOn: string;
    amountPence?: number | null;
    estimated?: boolean;
    route?: string;
  }[];
  decisions?: readonly {
    id: string;
    title: string;
    subtitle: string;
    route: string;
    priority?: TodayPriority;
  }[];
};

export type TodayActionList = {
  todayOn: string;
  lookaheadDays: number;
  items: TodayActionItem[];
  counts: {
    total: number;
    overdue: number;
    dueSoon: number;
    stale: number;
    deadlines: number;
    decisions: number;
  };
  /** Sum of known non-null due/overdue bill & card amounts in integer pence. */
  totalKnownDuePence: number;
  /** True when at least one due/overdue item has an unknown amount. */
  hasUnknownAmounts: boolean;
};

const PRIORITY_RANK: Record<TodayPriority, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

/** Build a deduplicated, priority-sorted Today actionable list (PRJ-2123). */
export function buildTodayActionList(input: TodayActionInput): TodayActionList {
  const { todayOn, lookaheadDays = 14 } = input;
  const items: TodayActionItem[] = [];
  const seen = new Set<string>();
  let totalKnownDuePence = 0;
  let hasUnknownAmounts = false;

  const push = (item: TodayActionItem) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    items.push(item);
  };

  for (const bill of input.bills ?? []) {
    const daysUntil = calendarDaysBetween(todayOn, bill.dueOn);
    if (daysUntil > lookaheadDays) continue;
    const overdue = daysUntil < 0;
    const priority: TodayPriority = overdue ? 'critical' : daysUntil <= 3 ? 'high' : 'medium';
    if (bill.amountPence === null) hasUnknownAmounts = true;
    else totalKnownDuePence += bill.amountPence;

    push({
      id: `bill:${bill.id}:${bill.dueOn}`,
      kind: overdue ? 'bill_overdue' : 'bill_due',
      priority,
      title: bill.name,
      subtitle: overdue
        ? `Overdue by ${Math.abs(daysUntil)} day(s) (due ${bill.dueOn})`
        : daysUntil === 0
          ? 'Due today'
          : `Due in ${daysUntil} day(s) (${bill.dueOn})`,
      dueOn: bill.dueOn,
      daysUntil,
      amountPence: bill.amountPence,
      estimated: Boolean(bill.estimated),
      route: '/bills',
    });
  }

  for (const card of input.cards ?? []) {
    const daysUntil = calendarDaysBetween(todayOn, card.dueOn);
    if (daysUntil > lookaheadDays) continue;
    const overdue = daysUntil < 0;
    const priority: TodayPriority = overdue ? 'critical' : daysUntil <= 3 ? 'high' : 'medium';
    if (card.minimumPence === null) hasUnknownAmounts = true;
    else totalKnownDuePence += card.minimumPence;

    push({
      id: `card:${card.id}:${card.dueOn}`,
      kind: 'card_due',
      priority,
      title: `${card.name} payment due`,
      subtitle: overdue
        ? `Overdue by ${Math.abs(daysUntil)} day(s) (due ${card.dueOn})`
        : daysUntil === 0
          ? 'Card payment due today'
          : `Card payment due in ${daysUntil} day(s) (${card.dueOn})`,
      dueOn: card.dueOn,
      daysUntil,
      amountPence: card.minimumPence,
      estimated: false,
      route: '/cards',
    });
  }

  for (const deadline of input.deadlines ?? []) {
    const daysUntil = calendarDaysBetween(todayOn, deadline.dueOn);
    if (daysUntil > lookaheadDays) continue;
    const priority: TodayPriority = daysUntil < 0 ? 'critical' : daysUntil <= 5 ? 'high' : 'medium';
    push({
      id: `deadline:${deadline.kind}:${deadline.id}:${deadline.dueOn}`,
      kind: deadline.kind,
      priority,
      title: deadline.title,
      subtitle: daysUntil < 0
        ? `Passed ${Math.abs(daysUntil)} day(s) ago (${deadline.dueOn})`
        : daysUntil === 0
          ? 'Deadline today'
          : `Deadline in ${daysUntil} day(s) (${deadline.dueOn})`,
      dueOn: deadline.dueOn,
      daysUntil,
      amountPence: deadline.amountPence ?? null,
      estimated: Boolean(deadline.estimated),
      route: deadline.route ?? '/bills',
    });
  }

  for (const account of input.staleAccounts ?? []) {
    const ageDays = account.lastRecordedOn
      ? calendarDaysBetween(account.lastRecordedOn, todayOn)
      : null;
    if (ageDays !== null && ageDays <= account.staleAfterDays) continue;
    push({
      id: `stale:${account.id}`,
      kind: 'stale_balance',
      priority: ageDays === null ? 'high' : 'medium',
      title: `Update ${account.name}`,
      subtitle: ageDays === null
        ? 'No balance recorded yet'
        : `Last updated ${ageDays} day(s) ago (${account.lastRecordedOn})`,
      dueOn: null,
      daysUntil: null,
      amountPence: null,
      estimated: false,
      route: '/quick-update',
    });
  }

  for (const decision of input.decisions ?? []) {
    push({
      id: `decision:${decision.id}`,
      kind: 'decision_needed',
      priority: decision.priority ?? 'medium',
      title: decision.title,
      subtitle: decision.subtitle,
      dueOn: null,
      daysUntil: null,
      amountPence: null,
      estimated: false,
      route: decision.route,
    });
  }

  items.sort((a, b) => {
    const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    if (pr !== 0) return pr;
    const da = a.daysUntil ?? Number.POSITIVE_INFINITY;
    const db = b.daysUntil ?? Number.POSITIVE_INFINITY;
    if (da !== db) return da - db;
    return a.title.localeCompare(b.title);
  });

  const overdue = items.filter((i) => i.daysUntil !== null && i.daysUntil < 0).length;
  const dueSoon = items.filter(
    (i) => (i.kind === 'bill_due' || i.kind === 'card_due') && i.daysUntil !== null && i.daysUntil >= 0,
  ).length;
  const stale = items.filter((i) => i.kind === 'stale_balance').length;
  const deadlines = items.filter(
    (i) => i.kind === 'trial_ending' || i.kind === 'cancellation_deadline' || i.kind === 'price_rise',
  ).length;
  const decisions = items.filter((i) => i.kind === 'decision_needed').length;

  return {
    todayOn,
    lookaheadDays,
    items,
    counts: { total: items.length, overdue, dueSoon, stale, deadlines, decisions },
    totalKnownDuePence,
    hasUnknownAmounts,
  };
}

export type DeadlineDigest = {
  digestKey: string;
  dateOn: string;
  subject: string;
  itemCount: number;
  lines: string[];
  totalKnownDuePence: number;
  hasUnknownAmounts: boolean;
};

/**
 * Build a deterministic, privacy-safe deadline digest for email reminders (PRJ-2089).
 * Covers overdue/upcoming bills, card dues, trial endings, cancellation notices, and price rises.
 */
export function buildDeadlineDigest(input: TodayActionInput & { kind?: 'daily' | 'weekly' }): DeadlineDigest {
  const digestKind = input.kind ?? 'daily';
  const todayList = buildTodayActionList(input);
  const relevant = todayList.items.filter(
    (item) =>
      item.kind === 'bill_overdue' ||
      item.kind === 'bill_due' ||
      item.kind === 'card_due' ||
      item.kind === 'trial_ending' ||
      item.kind === 'cancellation_deadline' ||
      item.kind === 'price_rise',
  );

  const lines = relevant.map((item) => {
    const amount = item.amountPence === null
      ? 'amount unknown'
      : `${formatPence(item.amountPence)}${item.estimated ? ' (est.)' : ''}`;
    return `${item.title} — ${item.subtitle} · ${amount}`;
  });

  const subject = relevant.length === 0
    ? `Finance ${digestKind} deadlines (${input.todayOn}): nothing due`
    : `Finance ${digestKind} deadlines (${input.todayOn}): ${relevant.length} item(s)`;

  return {
    digestKey: `deadlines:${digestKind}:${input.todayOn}`,
    dateOn: input.todayOn,
    subject,
    itemCount: relevant.length,
    lines,
    totalKnownDuePence: todayList.totalKnownDuePence,
    hasUnknownAmounts: todayList.hasUnknownAmounts,
  };
}
