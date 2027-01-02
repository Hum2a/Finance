import { z } from 'zod';
import {
  billOccurrences,
  billSummary,
  type Bill,
  type BillAllocation,
  type BillAttention,
  type BillConfig,
  type BillEvidence,
  type BillOccurrence,
  type BillOverride,
  type BillRevision,
} from './bills';
import { addCalendarDays, calendarDaysBetween } from './calendar';
import { normalisePageRequest, paginateArray } from './pagination';
import { calendarDateSchema } from './savings';
import { londonDate } from './tax-year';

export const billOccurrenceStatusValues = [
  'upcoming',
  'due',
  'needs_confirmation',
  'partial',
  'paid',
  'skipped',
  'waived',
  'failed',
  'unpaid',
  'superseded',
  'no_charge',
] as const;
export type BillOccurrenceStatus = (typeof billOccurrenceStatusValues)[number];

export const UNPAID_BILL_STATUSES: readonly BillOccurrenceStatus[] = [
  'upcoming',
  'due',
  'needs_confirmation',
  'partial',
  'failed',
  'unpaid',
];

export const OVERDUE_BILL_STATUSES: readonly BillOccurrenceStatus[] = [
  'needs_confirmation',
  'partial',
  'failed',
  'unpaid',
];

export const billTypeValues = ['bill', 'subscription', 'one_off'] as const;
export const billSourceKindValues = ['account', 'card', 'none'] as const;
export const billMethodValues = [
  'direct_debit',
  'card',
  'standing_order',
  'manual',
  'unknown',
] as const;
export const billWorkspaceSectionValues = [
  'bills',
  'revisions',
  'overrides',
  'allocations',
  'attention',
  'evidence',
] as const;
export type BillWorkspaceSection = (typeof billWorkspaceSectionValues)[number];

export const BILL_OCCURRENCE_COMPACT_FIELDS = [
  'id',
  'billId',
  'name',
  'type',
  'dueOn',
  'originalOn',
  'amountPence',
  'remainingPence',
  'paidPence',
  'refundsPence',
  'reimbursementsPence',
  'status',
  'estimated',
  'variable',
  'minPence',
  'maxPence',
  'essential',
  'method',
  'source',
  'categoryId',
  'tags',
  'shareBps',
  'archived',
  'overdue',
] as const;

export const BILL_OCCURRENCE_FULL_FIELDS = [
  ...BILL_OCCURRENCE_COMPACT_FIELDS,
  'revisionId',
  'ordinal',
  'disposition',
  'settled',
  'note',
  'allocations',
  'config',
] as const;

export const BILL_LIST_FIELDS = [
  'id',
  'name',
  'type',
  'archived',
  'template',
  'version',
  'frequency',
  'interval',
  'amountPence',
  'variable',
  'essential',
  'method',
  'source',
  'categoryId',
  'tags',
  'nextDueOn',
  'nextAmountPence',
  'endOn',
  'cancellation',
] as const;

const idSchema = z.string().min(1);
const csvInput = z.union([z.string(), z.array(z.string())]).optional();

export const booleanParam = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    if (lower === 'true' || lower === '1') return true;
    if (lower === 'false' || lower === '0') return false;
  }
  return val;
}, z.boolean());

/** Merge comma-separated values and repeated query keys, trim, drop empties, de-duplicate. */
export function parseMultiValue(input: string | readonly string[] | undefined): string[] {
  if (input === undefined) return [];
  const raw = Array.isArray(input) ? input : [input];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw) {
    for (const piece of String(part).split(',')) {
      const trimmed = piece.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

/** Validate a raw URLSearchParams-like query record into an object with string | string[] values. */
export function queryRecordFromEntries(
  getAll: (key: string) => string[],
  keys: readonly string[],
): Record<string, string | string[]> {
  const rec: Record<string, string | string[]> = {};
  for (const key of keys) {
    const vals = getAll(key);
    if (vals.length === 1) rec[key] = vals[0]!;
    else if (vals.length > 1) rec[key] = vals;
  }
  return rec;
}

export const billOccurrencesQuerySchema = z
  .object({
    from: calendarDateSchema.optional(),
    to: calendarDateSchema.optional(),
    asOf: calendarDateSchema.optional(),
    status: csvInput,
    unpaidOnly: booleanParam.optional(),
    includeOverdue: booleanParam.optional(),
    billId: csvInput,
    type: csvInput,
    sourceKind: csvInput,
    sourceId: csvInput,
    method: csvInput,
    categoryId: csvInput,
    essential: booleanParam.optional(),
    variable: booleanParam.optional(),
    tag: csvInput,
    q: z.string().trim().min(1).max(100).optional(),
    minAmountPence: z.coerce.number().int().min(0).optional(),
    maxAmountPence: z.coerce.number().int().min(0).optional(),
    includeUnknownAmount: booleanParam.optional(),
    includeArchived: booleanParam.optional(),
    includeTemplates: booleanParam.optional(),
    view: z.enum(['compact', 'full']).default('compact'),
    fields: csvInput,
    sortBy: z
      .enum(['dueOn', 'amountPence', 'remainingPence', 'name', 'status', 'paidPence'])
      .default('dueOn'),
    sortDir: z.enum(['asc', 'desc']).default('asc'),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).max(100000).default(0),
  })
  .strict();

export type BillOccurrencesQuery = z.infer<typeof billOccurrencesQuerySchema>;

export const billListQuerySchema = z
  .object({
    asOf: calendarDateSchema.optional(),
    type: csvInput,
    sourceKind: csvInput,
    sourceId: csvInput,
    method: csvInput,
    categoryId: csvInput,
    essential: booleanParam.optional(),
    variable: booleanParam.optional(),
    tag: csvInput,
    q: z.string().trim().min(1).max(100).optional(),
    includeArchived: booleanParam.optional(),
    includeTemplates: booleanParam.optional(),
    activeOn: calendarDateSchema.optional(),
    sortBy: z.enum(['name', 'amountPence', 'nextDueOn', 'type']).default('name'),
    sortDir: z.enum(['asc', 'desc']).default('asc'),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    offset: z.coerce.number().int().min(0).max(100000).default(0),
    fields: csvInput,
  })
  .strict();

export type BillListQuery = z.infer<typeof billListQuerySchema>;

export const billDetailQuerySchema = z
  .object({
    from: calendarDateSchema.optional(),
    to: calendarDateSchema.optional(),
    asOf: calendarDateSchema.optional(),
    includeEvidence: booleanParam.optional(),
    view: z.enum(['compact', 'full']).default('compact'),
  })
  .strict();

export type BillDetailQuery = z.infer<typeof billDetailQuerySchema>;

export type BillSourceRef = {
  kind: 'account' | 'card';
  id: string;
  name: string | null;
};

export type BillOccurrenceCompact = {
  id: string;
  billId: string;
  name: string;
  type: (typeof billTypeValues)[number];
  dueOn: string;
  originalOn: string;
  amountPence: number | null;
  remainingPence: number | null;
  paidPence: number;
  refundsPence: number;
  reimbursementsPence: number;
  status: BillOccurrenceStatus;
  estimated: boolean;
  variable: boolean;
  minPence: number | null;
  maxPence: number | null;
  essential: boolean;
  method: (typeof billMethodValues)[number];
  source: BillSourceRef | null;
  categoryId: string | null;
  tags: string[];
  shareBps: number;
  archived: boolean;
  overdue: boolean;
};

export type BillOccurrenceFull = BillOccurrenceCompact & {
  revisionId: string;
  ordinal: number;
  disposition: string;
  settled: boolean;
  note: string | null;
  allocations: {
    id: string;
    kind: BillAllocation['kind'];
    amountPence: number;
    transactionId: string | null;
    creditEntryId: string | null;
  }[];
  config: BillConfig;
};

export type BillListItem = {
  id: string;
  name: string;
  type: (typeof billTypeValues)[number];
  archived: boolean;
  template: boolean;
  version: number;
  frequency: BillConfig['frequency'];
  interval: number;
  amountPence: number | null;
  variable: boolean;
  essential: boolean;
  method: BillConfig['method'];
  source: BillSourceRef | null;
  categoryId: string | null;
  tags: string[];
  nextDueOn: string | null;
  nextAmountPence: number | null;
  endOn: string | null;
  cancellation: BillConfig['cancellation'];
};

export type BillGraphData = {
  bills: Bill[];
  revisions: BillRevision[];
  overrides: BillOverride[];
  allocations: BillAllocation[];
  attention: BillAttention[];
};

export type BillSourceNameMap = {
  accounts: ReadonlyMap<string, string>;
  cards: ReadonlyMap<string, string>;
};

export function resolveBillSource(
  source: BillConfig['source'],
  names?: BillSourceNameMap,
): BillSourceRef | null {
  if (!source) return null;
  const map = source.kind === 'account' ? names?.accounts : names?.cards;
  return {
    kind: source.kind,
    id: source.id,
    name: map?.get(source.id) ?? null,
  };
}

export function defaultMonthWindow(today = londonDate()): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number);
  const from = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
  const nextMonth = m === 12 ? [y! + 1, 1] : [y!, m! + 1];
  const nextFirst = `${String(nextMonth[0]).padStart(4, '0')}-${String(nextMonth[1]).padStart(2, '0')}-01`;
  return { from, to: addCalendarDays(nextFirst, -1) };
}

function validateEnumValues<T extends string>(
  param: string,
  values: readonly string[],
  allowed: readonly T[],
): { ok: true; values: T[] } | { ok: false; error: string } {
  const allowedSet = new Set<string>(allowed);
  const invalid = values.filter((v) => !allowedSet.has(v));
  if (invalid.length > 0) {
    return {
      ok: false,
      error: `Invalid ${param} value(s): ${invalid.join(', ')}. Allowed: ${allowed.join(', ')}.`,
    };
  }
  return { ok: true, values: values as T[] };
}

function validateIdValues(
  param: string,
  values: readonly string[],
  allowNone = false,
): { ok: true; values: string[] } | { ok: false; error: string } {
  for (const v of values) {
    if (allowNone && v === 'none') continue;
    if (!idSchema.safeParse(v).success) {
      return { ok: false, error: `Invalid ${param} value: ${v}` };
    }
  }
  return { ok: true, values: [...values] };
}

function validateFields(
  values: readonly string[],
  allowed: readonly string[],
): { ok: true; fields: string[] } | { ok: false; error: string } {
  if (values.length === 0) return { ok: true, fields: [] };
  const set = new Set(allowed);
  const invalid = values.filter((f) => !set.has(f));
  if (invalid.length > 0) {
    return {
      ok: false,
      error: `Unknown fields: ${invalid.join(', ')}. Allowed: ${allowed.join(', ')}.`,
    };
  }
  return { ok: true, fields: [...values] };
}

const ATTENTION_RANK: readonly string[] = [
  'failed',
  'unpaid',
  'needs_confirmation',
  'partial',
  'due',
  'upcoming',
  'paid',
  'skipped',
  'waived',
];

function statusRank(status: string): number {
  const idx = ATTENTION_RANK.indexOf(status);
  return idx < 0 ? 9 : idx;
}

function compareNullableNum(a: number | null, b: number | null, desc: boolean): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return desc ? b - a : a - b;
}

/** Compute billOccurrences across any span by slicing into <= 740-day windows. */
export function billOccurrencesSliced(
  data: Pick<BillGraphData, 'bills' | 'revisions' | 'overrides' | 'allocations'>,
  from: string,
  to: string,
  asOf: string,
): BillOccurrence[] {
  if (from > to) return [];
  if (calendarDaysBetween(from, to) <= 740) {
    return billOccurrences(data, from, to, asOf);
  }
  const byId = new Map<string, BillOccurrence>();
  let cursor = from;
  while (cursor <= to) {
    const sliceEndRaw = addCalendarDays(cursor, 740);
    const sliceEnd = sliceEndRaw < to ? sliceEndRaw : to;
    for (const row of billOccurrences(data, cursor, sliceEnd, asOf)) {
      byId.set(row.id, row);
    }
    if (sliceEnd >= to) break;
    cursor = addCalendarDays(sliceEnd, 1);
  }
  return [...byId.values()].sort(
    (a, b) => a.dueOn.localeCompare(b.dueOn) || a.id.localeCompare(b.id),
  );
}

export function mapBillOccurrence(
  occ: BillOccurrence,
  bill: Bill,
  allocationsByOcc: ReadonlyMap<string, BillAllocation[]>,
  overrideByOcc: ReadonlyMap<string, BillOverride>,
  asOf: string,
  view: 'compact' | 'full',
  names?: BillSourceNameMap,
): BillOccurrenceCompact | BillOccurrenceFull {
  const overdue =
    occ.dueOn < asOf && (OVERDUE_BILL_STATUSES as readonly string[]).includes(occ.status);
  const compact: BillOccurrenceCompact = {
    id: occ.id,
    billId: occ.billId,
    name: bill.name,
    type: bill.type,
    dueOn: occ.dueOn,
    originalOn: occ.originalOn,
    amountPence: occ.amountPence,
    remainingPence: occ.remainingPence,
    paidPence: occ.paidPence,
    refundsPence: occ.refundsPence,
    reimbursementsPence: occ.reimbursementsPence,
    status: occ.status,
    estimated: occ.config.variable === true,
    variable: occ.config.variable === true,
    minPence: occ.config.minPence,
    maxPence: occ.config.maxPence,
    essential: occ.config.essential,
    method: occ.config.method,
    source: resolveBillSource(occ.config.source, names),
    categoryId: occ.config.categoryId,
    tags: occ.config.tags,
    shareBps: occ.config.shareBps,
    archived: bill.archivedAt != null,
    overdue,
  };
  if (view === 'compact') return compact;
  const override = overrideByOcc.get(occ.id);
  return {
    ...compact,
    revisionId: occ.revisionId,
    ordinal: occ.ordinal,
    disposition: override?.disposition ?? 'normal',
    settled: override?.settled ?? false,
    note: override?.note ?? null,
    allocations: (allocationsByOcc.get(occ.id) ?? []).map((a) => ({
      id: a.id,
      kind: a.kind,
      amountPence: a.amountPence,
      transactionId: a.transactionId,
      creditEntryId: a.creditEntryId,
    })),
    config: occ.config,
  };
}

function projectRecord<T extends Record<string, unknown>>(
  row: T,
  fields: readonly string[],
): Partial<T> {
  if (fields.length === 0) return row;
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f in row) out[f] = row[f];
  }
  return out as Partial<T>;
}

export type QueryResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; issues?: Record<string, unknown> };

export function buildBillOccurrencesResponse(
  data: BillGraphData,
  rawQuery: unknown,
  names?: BillSourceNameMap,
  nowToday = londonDate(),
): QueryResult<{
  asOf: string;
  from: string;
  to: string;
  items: Record<string, unknown>[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
  summary: {
    count: number;
    expectedPence: number;
    expectedUnknownCount: number;
    paidPence: number;
    remainingPence: number;
    unknownCount: number;
    byStatus: Record<string, number>;
    bySource: {
      sourceKind: 'account' | 'card' | 'none';
      sourceId: string | null;
      sourceName: string | null;
      count: number;
      remainingPence: number;
      unknownCount: number;
    }[];
  };
}> {
  const parsed = billOccurrencesQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid input', issues: parsed.error.flatten() };
  }
  const q = parsed.data;
  const asOf = q.asOf ?? nowToday;
  const month = defaultMonthWindow(asOf);
  const from = q.from ?? month.from;
  const to = q.to ?? month.to;

  if (from > to) {
    return { ok: false, error: 'Invalid input', issues: { formErrors: ['from cannot be after to.'], fieldErrors: {} } };
  }
  if (calendarDaysBetween(from, to) > 740) {
    return { ok: false, error: 'Invalid input', issues: { formErrors: ['Range cannot exceed 740 days.'], fieldErrors: {} } };
  }
  if (q.minAmountPence !== undefined && q.maxAmountPence !== undefined && q.minAmountPence > q.maxAmountPence) {
    return { ok: false, error: 'Invalid input', issues: { formErrors: ['minAmountPence cannot exceed maxAmountPence.'], fieldErrors: {} } };
  }

  const statusesRaw = parseMultiValue(q.status);
  const statusesRes = validateEnumValues('status', statusesRaw, billOccurrenceStatusValues);
  if (!statusesRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [statusesRes.error], fieldErrors: {} } };

  const typesRes = validateEnumValues('type', parseMultiValue(q.type), billTypeValues);
  if (!typesRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [typesRes.error], fieldErrors: {} } };

  const sourceKindsRes = validateEnumValues('sourceKind', parseMultiValue(q.sourceKind), billSourceKindValues);
  if (!sourceKindsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [sourceKindsRes.error], fieldErrors: {} } };

  const methodsRes = validateEnumValues('method', parseMultiValue(q.method), billMethodValues);
  if (!methodsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [methodsRes.error], fieldErrors: {} } };

  const billIdsRes = validateIdValues('billId', parseMultiValue(q.billId));
  if (!billIdsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [billIdsRes.error], fieldErrors: {} } };

  const sourceIdsRes = validateIdValues('sourceId', parseMultiValue(q.sourceId));
  if (!sourceIdsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [sourceIdsRes.error], fieldErrors: {} } };

  const categoryIdsRes = validateIdValues('categoryId', parseMultiValue(q.categoryId), true);
  if (!categoryIdsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [categoryIdsRes.error], fieldErrors: {} } };

  const tags = parseMultiValue(q.tag);
  const fieldsAllowed = q.view === 'full' ? BILL_OCCURRENCE_FULL_FIELDS : BILL_OCCURRENCE_COMPACT_FIELDS;
  const fieldsRaw = parseMultiValue(q.fields);
  // Allow requesting any valid full field when fields is explicitly passed
  const fieldsRes = validateFields(fieldsRaw, BILL_OCCURRENCE_FULL_FIELDS);
  if (!fieldsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [fieldsRes.error], fieldErrors: {} } };
  const needsFullForFields =
    fieldsRes.fields.length > 0 &&
    fieldsRes.fields.some((f) => !(BILL_OCCURRENCE_COMPACT_FIELDS as readonly string[]).includes(f));
  const effectiveView: 'compact' | 'full' = needsFullForFields || q.view === 'full' ? 'full' : 'compact';
  void fieldsAllowed;

  const includeOverdue = q.includeOverdue ?? false;
  const includeArchived = q.includeArchived ?? false;
  const includeUnknownAmount = q.includeUnknownAmount ?? true;
  const unpaidOnly = q.unpaidOnly ?? false;

  const computeFrom = includeOverdue ? addCalendarDays(from, -740) : from;
  const rawOccurrences = billOccurrencesSliced(
    {
      bills: data.bills,
      revisions: data.revisions,
      overrides: data.overrides,
      allocations: data.allocations,
    },
    computeFrom,
    to,
    asOf,
  );

  const billById = new Map(data.bills.map((b) => [b.id, b]));
  const statusSet = new Set<string>(statusesRes.values);
  if (unpaidOnly) {
    if (statusSet.size === 0) {
      for (const s of UNPAID_BILL_STATUSES) statusSet.add(s);
    } else {
      for (const s of [...statusSet]) {
        if (!(UNPAID_BILL_STATUSES as readonly string[]).includes(s)) statusSet.delete(s);
      }
    }
  }
  const typeSet = new Set<string>(typesRes.values);
  const sourceKindSet = new Set<string>(sourceKindsRes.values);
  const methodSet = new Set<string>(methodsRes.values);
  const billIdSet = new Set<string>(billIdsRes.values);
  const sourceIdSet = new Set<string>(sourceIdsRes.values);
  const categoryIdSet = new Set<string>(categoryIdsRes.values);
  const tagSet = new Set<string>(tags.map((t) => t.toLowerCase()));
  const search = q.q?.toLowerCase() ?? null;

  const filtered = rawOccurrences.filter((occ) => {
    const bill = billById.get(occ.billId);
    if (!bill) return false;
    if (!includeArchived && bill.archivedAt != null) return false;
    if (occ.dueOn < from) {
      if (!includeOverdue) return false;
      if (!(OVERDUE_BILL_STATUSES as readonly string[]).includes(occ.status)) return false;
    }
    if (statusSet.size > 0 || unpaidOnly) {
      if (!statusSet.has(occ.status)) return false;
    }
    if (billIdSet.size > 0 && !billIdSet.has(occ.billId)) return false;
    if (typeSet.size > 0 && !typeSet.has(bill.type)) return false;
    if (sourceKindSet.size > 0) {
      const kind = occ.config.source?.kind ?? 'none';
      if (!sourceKindSet.has(kind)) return false;
    }
    if (sourceIdSet.size > 0) {
      if (!occ.config.source || !sourceIdSet.has(occ.config.source.id)) return false;
    }
    if (methodSet.size > 0 && !methodSet.has(occ.config.method)) return false;
    if (categoryIdSet.size > 0) {
      const cat = occ.config.categoryId ?? 'none';
      if (!categoryIdSet.has(cat)) return false;
    }
    if (q.essential !== undefined && occ.config.essential !== q.essential) return false;
    if (q.variable !== undefined && (occ.config.variable === true) !== q.variable) return false;
    if (tagSet.size > 0 && !occ.config.tags.some((t) => tagSet.has(t.toLowerCase()))) return false;
    if (search) {
      const hay = [bill.name, ...(occ.config.aliases ?? [])].join(' ').toLowerCase();
      if (!hay.includes(search)) return false;
    }
    if (occ.amountPence == null) {
      if (!includeUnknownAmount) return false;
    } else {
      if (q.minAmountPence !== undefined && occ.amountPence < q.minAmountPence) return false;
      if (q.maxAmountPence !== undefined && occ.amountPence > q.maxAmountPence) return false;
    }
    return true;
  });

  const desc = q.sortDir === 'desc';
  const sorted = [...filtered].sort((a, b) => {
    const ba = billById.get(a.billId)!;
    const bb = billById.get(b.billId)!;
    let primary = 0;
    switch (q.sortBy) {
      case 'dueOn':
        primary = desc ? b.dueOn.localeCompare(a.dueOn) : a.dueOn.localeCompare(b.dueOn);
        break;
      case 'amountPence':
        primary = compareNullableNum(a.amountPence, b.amountPence, desc);
        break;
      case 'remainingPence':
        primary = compareNullableNum(a.remainingPence, b.remainingPence, desc);
        break;
      case 'paidPence':
        primary = desc ? b.paidPence - a.paidPence : a.paidPence - b.paidPence;
        break;
      case 'name': {
        const cmp = ba.name.localeCompare(bb.name, 'en', { sensitivity: 'base' });
        primary = desc ? -cmp : cmp;
        break;
      }
      case 'status': {
        const cmp = statusRank(a.status) - statusRank(b.status);
        primary = desc ? -cmp : cmp;
        break;
      }
    }
    return (
      primary ||
      a.dueOn.localeCompare(b.dueOn) ||
      ba.name.localeCompare(bb.name, 'en', { sensitivity: 'base' }) ||
      a.id.localeCompare(b.id)
    );
  });

  const allocationsByOcc = new Map<string, BillAllocation[]>();
  for (const a of data.allocations) {
    const list = allocationsByOcc.get(a.occurrenceId);
    if (list) list.push(a);
    else allocationsByOcc.set(a.occurrenceId, [a]);
  }
  const overrideByOcc = new Map<string, BillOverride>(data.overrides.map((o) => [o.id, o]));

  const pageReq = normalisePageRequest({ limit: q.limit, offset: q.offset }, { defaultLimit: 100, maxLimit: 500 });
  const paged = paginateArray(sorted, pageReq);
  const items = paged.items.map((occ) => {
    const mapped = mapBillOccurrence(occ, billById.get(occ.billId)!, allocationsByOcc, overrideByOcc, asOf, effectiveView, names);
    return projectRecord(mapped as unknown as Record<string, unknown>, fieldsRes.fields);
  });

  const baseSummary = billSummary(sorted);
  const byStatus: Record<string, number> = {};
  const bySourceMap = new Map<
    string,
    {
      sourceKind: 'account' | 'card' | 'none';
      sourceId: string | null;
      sourceName: string | null;
      count: number;
      remainingPence: number;
      unknownCount: number;
    }
  >();
  for (const occ of sorted) {
    byStatus[occ.status] = (byStatus[occ.status] ?? 0) + 1;
    const src = resolveBillSource(occ.config.source, names);
    const key = src ? `${src.kind}:${src.id}` : 'none:';
    const existing = bySourceMap.get(key) ?? {
      sourceKind: src ? src.kind : 'none',
      sourceId: src ? src.id : null,
      sourceName: src ? src.name : null,
      count: 0,
      remainingPence: 0,
      unknownCount: 0,
    };
    existing.count += 1;
    if (occ.remainingPence == null) existing.unknownCount += 1;
    else existing.remainingPence += occ.remainingPence;
    bySourceMap.set(key, existing);
  }

  return {
    ok: true,
    data: {
      asOf,
      from,
      to,
      items,
      total: sorted.length,
      limit: pageReq.limit,
      offset: pageReq.offset,
      hasMore: pageReq.offset + items.length < sorted.length,
      nextOffset: pageReq.offset + items.length < sorted.length ? pageReq.offset + items.length : null,
      summary: {
        count: sorted.length,
        ...baseSummary,
        byStatus,
        bySource: [...bySourceMap.values()].sort(
          (a, b) =>
            a.sourceKind.localeCompare(b.sourceKind) ||
            (a.sourceName ?? '').localeCompare(b.sourceName ?? '', 'en', { sensitivity: 'base' }) ||
            (a.sourceId ?? '').localeCompare(b.sourceId ?? ''),
        ),
      },
    },
  };
}

export function currentRevisionForBill(
  revisions: readonly BillRevision[],
  billId: string,
  asOf: string,
): BillRevision | null {
  const list = revisions
    .filter((r) => r.billId === billId)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.id.localeCompare(b.id));
  if (list.length === 0) return null;
  let picked = list[0]!;
  for (const r of list) {
    if (r.effectiveFrom <= asOf) picked = r;
  }
  return picked;
}

export function estimateMonthlyEquivalentPence(config: BillConfig): number | null {
  if (config.amountPence == null || config.template) return null;
  const interval = Math.max(1, config.interval || 1);
  switch (config.frequency) {
    case 'months':
      return Math.round(config.amountPence / interval);
    case 'years':
      return Math.round(config.amountPence / (interval * 12));
    case 'weeks':
      return Math.round((config.amountPence * 52) / (interval * 12));
    case 'days':
      return Math.round((config.amountPence * 365) / (interval * 12));
    case 'dates':
      return Math.round((config.amountPence * Math.max(1, config.dates.length)) / 12);
    default:
      return null;
  }
}

export function buildBillListResponse(
  data: BillGraphData,
  rawQuery: unknown,
  names?: BillSourceNameMap,
  nowToday = londonDate(),
): QueryResult<{
  asOf: string;
  items: Record<string, unknown>[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  nextOffset: number | null;
  summary: {
    count: number;
    monthlyEquivalentPence: number;
  };
  excluded: {
    archived: number;
    templates: number;
    noRevision: number;
  };
}> {
  const parsed = billListQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid input', issues: parsed.error.flatten() };
  }
  const q = parsed.data;
  const asOf = q.asOf ?? nowToday;

  const typesRes = validateEnumValues('type', parseMultiValue(q.type), billTypeValues);
  if (!typesRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [typesRes.error], fieldErrors: {} } };
  const sourceKindsRes = validateEnumValues('sourceKind', parseMultiValue(q.sourceKind), billSourceKindValues);
  if (!sourceKindsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [sourceKindsRes.error], fieldErrors: {} } };
  const methodsRes = validateEnumValues('method', parseMultiValue(q.method), billMethodValues);
  if (!methodsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [methodsRes.error], fieldErrors: {} } };
  const sourceIdsRes = validateIdValues('sourceId', parseMultiValue(q.sourceId));
  if (!sourceIdsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [sourceIdsRes.error], fieldErrors: {} } };
  const categoryIdsRes = validateIdValues('categoryId', parseMultiValue(q.categoryId), true);
  if (!categoryIdsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [categoryIdsRes.error], fieldErrors: {} } };
  const fieldsRes = validateFields(parseMultiValue(q.fields), BILL_LIST_FIELDS);
  if (!fieldsRes.ok) return { ok: false, error: 'Invalid input', issues: { formErrors: [fieldsRes.error], fieldErrors: {} } };

  const includeArchived = q.includeArchived ?? false;
  const includeTemplates = q.includeTemplates ?? false;

  const nextWindowEnd = addCalendarDays(asOf, 740);
  const futureRows = billOccurrences(
    {
      bills: data.bills,
      revisions: data.revisions,
      overrides: data.overrides,
      allocations: data.allocations,
    },
    asOf,
    nextWindowEnd,
    asOf,
  );
  const nextByBill = new Map<string, BillOccurrence>();
  for (const row of futureRows) {
    if (!nextByBill.has(row.billId)) nextByBill.set(row.billId, row);
  }

  const typeSet = new Set<string>(typesRes.values);
  const sourceKindSet = new Set<string>(sourceKindsRes.values);
  const methodSet = new Set<string>(methodsRes.values);
  const sourceIdSet = new Set<string>(sourceIdsRes.values);
  const categoryIdSet = new Set<string>(categoryIdsRes.values);
  const tagSet = new Set<string>(parseMultiValue(q.tag).map((t) => t.toLowerCase()));
  const search = q.q?.toLowerCase() ?? null;

  let excludedArchived = 0;
  let excludedTemplates = 0;
  let excludedNoRevision = 0;
  const built: { item: BillListItem; monthlyEquivalentPence: number | null; config: BillConfig }[] = [];
  for (const bill of data.bills) {
    if (!includeArchived && bill.archivedAt != null) {
      excludedArchived++;
      continue;
    }
    const rev = currentRevisionForBill(data.revisions, bill.id, asOf);
    if (!rev) {
      excludedNoRevision++;
      continue;
    }
    const cfg = rev.config;
    if (!includeTemplates && cfg.template) {
      excludedTemplates++;
      continue;
    }
    if (typeSet.size > 0 && !typeSet.has(bill.type)) continue;
    if (sourceKindSet.size > 0 && !sourceKindSet.has(cfg.source?.kind ?? 'none')) continue;
    if (sourceIdSet.size > 0 && (!cfg.source || !sourceIdSet.has(cfg.source.id))) continue;
    if (methodSet.size > 0 && !methodSet.has(cfg.method)) continue;
    if (categoryIdSet.size > 0 && !categoryIdSet.has(cfg.categoryId ?? 'none')) continue;
    if (q.essential !== undefined && cfg.essential !== q.essential) continue;
    if (q.variable !== undefined && (cfg.variable === true) !== q.variable) continue;
    if (tagSet.size > 0 && !cfg.tags.some((t) => tagSet.has(t.toLowerCase()))) continue;
    if (search) {
      const hay = [bill.name, ...(cfg.aliases ?? [])].join(' ').toLowerCase();
      if (!hay.includes(search)) continue;
    }
    if (q.activeOn) {
      if (cfg.endOn && cfg.endOn < q.activeOn) continue;
      if (cfg.cancellation === 'confirmed' && cfg.cancellationOn && cfg.cancellationOn < q.activeOn) continue;
    }
    const next = nextByBill.get(bill.id) ?? null;
    built.push({
      item: {
        id: bill.id,
        name: bill.name,
        type: bill.type,
        archived: bill.archivedAt != null,
        template: cfg.template === true,
        version: bill.version,
        frequency: cfg.frequency,
        interval: cfg.interval,
        amountPence: cfg.amountPence,
        variable: cfg.variable === true,
        essential: cfg.essential,
        method: cfg.method,
        source: resolveBillSource(cfg.source, names),
        categoryId: cfg.categoryId,
        tags: cfg.tags,
        nextDueOn: next?.dueOn ?? null,
        nextAmountPence: next?.amountPence ?? null,
        endOn: cfg.endOn,
        cancellation: cfg.cancellation,
      },
      monthlyEquivalentPence: estimateMonthlyEquivalentPence(cfg),
      config: cfg,
    });
  }

  const desc = q.sortDir === 'desc';
  built.sort((a, b) => {
    let primary = 0;
    switch (q.sortBy) {
      case 'name': {
        const cmp = a.item.name.localeCompare(b.item.name, 'en', { sensitivity: 'base' });
        primary = desc ? -cmp : cmp;
        break;
      }
      case 'amountPence':
        primary = compareNullableNum(a.item.amountPence, b.item.amountPence, desc);
        break;
      case 'nextDueOn':
        if (a.item.nextDueOn == null && b.item.nextDueOn == null) primary = 0;
        else if (a.item.nextDueOn == null) primary = 1;
        else if (b.item.nextDueOn == null) primary = -1;
        else primary = desc ? b.item.nextDueOn.localeCompare(a.item.nextDueOn) : a.item.nextDueOn.localeCompare(b.item.nextDueOn);
        break;
      case 'type': {
        const cmp = a.item.type.localeCompare(b.item.type);
        primary = desc ? -cmp : cmp;
        break;
      }
    }
    return (
      primary ||
      a.item.name.localeCompare(b.item.name, 'en', { sensitivity: 'base' }) ||
      a.item.id.localeCompare(b.item.id)
    );
  });

  const pageReq = normalisePageRequest({ limit: q.limit, offset: q.offset }, { defaultLimit: 100, maxLimit: 500 });
  const slice = built.slice(pageReq.offset, pageReq.offset + pageReq.limit);
  const hasMore = pageReq.offset + slice.length < built.length;
  const monthlyEquivalentPence = built.reduce((sum, x) => sum + (x.monthlyEquivalentPence ?? 0), 0);

  return {
    ok: true,
    data: {
      asOf,
      items: slice.map((x) => projectRecord(x.item as unknown as Record<string, unknown>, fieldsRes.fields)),
      total: built.length,
      limit: pageReq.limit,
      offset: pageReq.offset,
      hasMore,
      nextOffset: hasMore ? pageReq.offset + slice.length : null,
      summary: {
        count: built.length,
        monthlyEquivalentPence,
      },
      excluded: {
        archived: excludedArchived,
        templates: excludedTemplates,
        noRevision: excludedNoRevision,
      },
    },
  };
}

export function buildBillDetailResponse(
  data: BillGraphData,
  billId: string,
  rawQuery: unknown,
  names?: BillSourceNameMap,
  evidence?: BillEvidence[],
  evidenceTruncated?: boolean,
  nowToday = londonDate(),
): QueryResult<{
  bill: Bill;
  revisions: BillRevision[];
  occurrences: (BillOccurrenceCompact | BillOccurrenceFull)[];
  allocations: BillAllocation[];
  attention: BillAttention | null;
  evidence?: BillEvidence[];
  evidenceTruncated?: boolean;
}> | null {
  const bill = data.bills.find((b) => b.id === billId);
  if (!bill) return null;

  const parsed = billDetailQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid input', issues: parsed.error.flatten() };
  }
  const q = parsed.data;
  const asOf = q.asOf ?? nowToday;
  const month = defaultMonthWindow(asOf);
  const from = q.from ?? month.from;
  const to = q.to ?? month.to;
  if (from > to) {
    return { ok: false, error: 'Invalid input', issues: { formErrors: ['from cannot be after to.'], fieldErrors: {} } };
  }
  if (calendarDaysBetween(from, to) > 740) {
    return { ok: false, error: 'Invalid input', issues: { formErrors: ['Range cannot exceed 740 days.'], fieldErrors: {} } };
  }

  const revisions = data.revisions
    .filter((r) => r.billId === billId)
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.id.localeCompare(b.id));
  const overrides = data.overrides.filter((o) => o.billId === billId);
  const rawOcc = billOccurrencesSliced(
    { bills: [bill], revisions, overrides, allocations: data.allocations },
    from,
    to,
    asOf,
  );
  const occIds = new Set(rawOcc.map((o) => o.id));
  const overrideIds = new Set(overrides.map((o) => o.id));
  const allocations = data.allocations.filter((a) => occIds.has(a.occurrenceId) || overrideIds.has(a.occurrenceId));
  const allocationsByOcc = new Map<string, BillAllocation[]>();
  for (const a of allocations) {
    const list = allocationsByOcc.get(a.occurrenceId);
    if (list) list.push(a);
    else allocationsByOcc.set(a.occurrenceId, [a]);
  }

  const overrideByOcc = new Map<string, BillOverride>(overrides.map((o) => [o.id, o]));
  const occurrences = rawOcc.map((o) =>
    mapBillOccurrence(o, bill, allocationsByOcc, overrideByOcc, asOf, q.view, names),
  );
  const attention = data.attention.find((a) => a.id === billId) ?? null;

  return {
    ok: true,
    data: {
      bill,
      revisions,
      occurrences,
      allocations,
      attention,
      ...(q.includeEvidence ? { evidence: evidence ?? [], evidenceTruncated: Boolean(evidenceTruncated) } : {}),
    },
  };
}
