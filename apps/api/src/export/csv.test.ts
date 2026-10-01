import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';
import { zipStore } from './zip';

describe('csv and zip export', () => {
  it('quotes commas and doubled quotes', () => {
    expect(toCsv(['name', 'notes'], [{ name: 'A, B', notes: 'say "hi"' }])).toBe('name,notes\n"A, B","say ""hi"""\n');
  });

  it('writes a store-method zip that contains the file name', () => {
    const zip = zipStore([{ name: 'providers.csv', bytes: new TextEncoder().encode('id\n') }]);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    expect(new TextDecoder().decode(zip)).toContain('providers.csv');
  });
});
