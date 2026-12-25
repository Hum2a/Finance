import { describe, expect, it } from 'vitest';
import { billConfigSchema, billOccurrences, type Bill, type BillRevision } from './bills';
import {
  buildBillDetailResponse,
  buildBillListResponse,
  buildBillOccurrencesResponse,
  parseMultiValue,
  type BillGraphData,
  type BillSourceNameMap,
} from './bill-queries';

function makeBill(id: string, name: string, type: Bill['type'] = 'bill', archivedAt: string | null = null): Bill {
  return {
    id,
    userId: 'u1',
    name,
    type,
    archivedAt,
    version: 1,
  };
}

function makeRev(
  id: string,
  billId: string,
  effectiveFrom: string,
  configPatch: Record<string, unknown>,
): BillRevision {
  return {
    id,
    userId: 'u1',
    billId,
    effectiveFrom,
    config: billConfigSchema.parse({
      anchorOn: '2026-12-01',
      amountPence: 1000,
      source: { kind: 'account', id: 'acc-1' },
      ...configPatch,
    }),
  };
}

const names: BillSourceNameMap = {
  accounts: new Map([
    ['acc-1', 'Monzo'],
    ['acc-2', 'HSBC'],
  ]),
  cards: new Map([['card-1', 'Halifax']]),
};

function sampleGraph(): BillGraphData {
  return {
    bills: [
      makeBill('b1', 'Google AI Pro', 'subscription'),
      makeBill('b2', 'Electric', 'bill'),
      makeBill('b3', 'Archived Gym', 'subscription', '2026-11-01T00:00:00.000Z'),
      makeBill('b4', 'Template Bill', 'bill'),
      makeBill('b5', 'No Source Water', 'bill'),
    ],
    revisions: [
      makeRev('r1', 'b1', '2026-12-01', {
        anchorOn: '2026-12-27',
        amountPence: 949,
        method: 'card',
        essential: false,
        source: { kind: 'card', id: 'card-1' },
        tags: ['ai', 'tools'],
      }),
      makeRev('r2', 'b2', '2026-12-01', {
        anchorOn: '2026-12-20',
        amountPence: null,
        variable: true,
        essential: true,
        method: 'direct_debit',
        source: { kind: 'account', id: 'acc-1' },
        tags: ['home'],
        aliases: ['Octopus Energy'],
      }),
      makeRev('r3', 'b3', '2026-11-01', {
        anchorOn: '2026-12-10',
        amountPence: 2500,
        source: { kind: 'account', id: 'acc-2' },
      }),
      makeRev('r4', 'b4', '2026-12-01', {
        anchorOn: '2026-12-15',
        amountPence: 500,
        template: true,
      }),
      makeRev('r5', 'b5', '2026-12-01', {
        anchorOn: '2026-12-29',
        amountPence: 3200,
        source: null,
      }),
    ],
    overrides: [],
    allocations: [],
    attention: [],
  };
}

describe('bill-queries', () => {
  it('merges csv and repeated multi-value params', () => {
    expect(parseMultiValue(['due, partial', 'due', ''])).toEqual(['due', 'partial']);
    expect(parseMultiValue('a, b, a')).toEqual(['a', 'b']);
    expect(parseMultiValue(undefined)).toEqual([]);
  });

  it('matches billOccurrences() statuses and excludes archived/template by default', () => {
    const graph = sampleGraph();
    const res = buildBillOccurrencesResponse(
      graph,
      { from: '2026-12-01', to: '2026-12-31', asOf: '2026-12-25' },
      names,
      '2026-12-25',
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const expected = billOccurrences(graph, '2026-12-01', '2026-12-31', '2026-12-25');
    expect(res.data.items.map((i) => [i.id, i.status])).toEqual(
      expected.map((e) => [e.id, e.status]),
    );
    expect(res.data.items.some((i) => i.billId === 'b3')).toBe(false);
    expect(res.data.items.some((i) => i.billId === 'b4')).toBe(false);
    expect(res.data.summary.unknownCount).toBe(1);
    expect(res.data.summary.bySource.find((s) => s.sourceKind === 'none')?.count).toBe(1);
  });

  it('filters by unpaidOnly, sourceKind, tag, alias search, and amount with nulls last', () => {
    const graph = sampleGraph();
    const unpaid = buildBillOccurrencesResponse(
      graph,
      { from: '2026-12-26', to: '2026-12-31', asOf: '2026-12-25', unpaidOnly: 'true', sourceKind: 'card,none' },
      names,
    );
    expect(unpaid.ok).toBe(true);
    if (!unpaid.ok) return;
    expect(unpaid.data.items.map((i) => i.billId)).toEqual(['b1', 'b5']);

    const byAlias = buildBillOccurrencesResponse(
      graph,
      { from: '2026-12-01', to: '2026-12-31', asOf: '2026-12-25', q: 'octopus' },
      names,
    );
    expect(byAlias.ok).toBe(true);
    if (!byAlias.ok) return;
    expect(byAlias.data.items.map((i) => i.billId)).toEqual(['b2']);

    const descNullsLast = buildBillOccurrencesResponse(
      graph,
      { from: '2026-12-01', to: '2026-12-31', asOf: '2026-12-25', sortBy: 'amountPence', sortDir: 'desc' },
      names,
    );
    expect(descNullsLast.ok).toBe(true);
    if (!descNullsLast.ok) return;
    expect(descNullsLast.data.items.map((i) => i.amountPence)).toEqual([3200, 949, null]);
  });

  it('rejects invalid params, unknown params, bad booleans, and >740 day spans', () => {
    const graph = sampleGraph();
    expect(buildBillOccurrencesResponse(graph, { form: '2026-12-01' }).ok).toBe(false);
    expect(buildBillOccurrencesResponse(graph, { unpaidOnly: 'maybe' }).ok).toBe(false);
    expect(buildBillOccurrencesResponse(graph, { from: '2026-12-31', to: '2026-12-01' }).ok).toBe(false);
    expect(buildBillOccurrencesResponse(graph, { from: '2024-01-01', to: '2026-12-31' }).ok).toBe(false);
    expect(buildBillOccurrencesResponse(graph, { fields: 'id,nonexistent' }).ok).toBe(false);
    expect(buildBillOccurrencesResponse(graph, { minAmountPence: 500, maxAmountPence: 100 }).ok).toBe(false);
  });

  it('supports fields projection, includeOverdue lookback, list and detail builders', () => {
    const graph = sampleGraph();
    const proj = buildBillOccurrencesResponse(
      graph,
      {
        from: '2026-12-26',
        to: '2026-12-31',
        asOf: '2026-12-25',
        includeOverdue: '1',
        fields: 'id,name,dueOn,status',
      },
      names,
    );
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    expect(proj.data.items.some((i) => i.name === 'Electric')).toBe(true);
    expect(Object.keys(proj.data.items[0]!).sort()).toEqual(['dueOn', 'id', 'name', 'status']);

    const list = buildBillListResponse(graph, { asOf: '2026-12-25', sortBy: 'nextDueOn' }, names);
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.data.total).toBe(3);

    expect(buildBillDetailResponse(graph, 'missing', {})).toBeNull();
    const detail = buildBillDetailResponse(
      graph,
      'b1',
      { from: '2026-12-01', to: '2026-12-31', asOf: '2026-12-25' },
      names,
    );
    expect(detail && detail.ok && detail.data.occurrences.length).toBe(1);
  });
});
