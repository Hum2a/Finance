import { describe, expect, it } from 'vitest';
import {
  buildListEnvelope,
  compareNullableNumber,
  compareNullableString,
  projectFields,
  validateEnumFilter,
  validateFieldsParam,
} from './list-queries';

describe('list-queries', () => {
  it('validates enum filters and fields projections', () => {
    expect(validateEnumFilter('status', 'active,closed', ['active', 'closed'])).toEqual({
      ok: true,
      values: ['active', 'closed'],
    });
    expect(validateEnumFilter('status', 'bogus', ['active', 'closed']).ok).toBe(false);
    expect(validateFieldsParam('id,name', ['id', 'name', 'type'])).toEqual({
      ok: true,
      fields: ['id', 'name'],
    });
    expect(validateFieldsParam('id,secret', ['id', 'name']).ok).toBe(false);
    expect(projectFields({ id: '1', name: 'A', extra: true }, ['id', 'name'])).toEqual({
      id: '1',
      name: 'A',
    });
  });

  it('sorts nulls last in both directions', () => {
    const nums = [null, 50, 10, null, 30];
    expect([...nums].sort((a, b) => compareNullableNumber(a, b, 'asc'))).toEqual([
      10, 30, 50, null, null,
    ]);
    expect([...nums].sort((a, b) => compareNullableNumber(a, b, 'desc'))).toEqual([
      50, 30, 10, null, null,
    ]);
    const strs = [null, 'b', 'a'];
    expect([...strs].sort((a, b) => compareNullableString(a, b, 'desc'))).toEqual(['b', 'a', null]);
  });

  it('paginates with deterministic hasMore and nextOffset', () => {
    const env = buildListEnvelope([1, 2, 3, 4, 5], { limit: 2, offset: 2 });
    expect(env).toEqual({
      items: [3, 4],
      total: 5,
      limit: 2,
      offset: 2,
      hasMore: true,
      nextOffset: 4,
    });
    const last = buildListEnvelope([1, 2, 3], { limit: 2, offset: 2 });
    expect(last.hasMore).toBe(false);
    expect(last.nextOffset).toBeNull();
  });
});
