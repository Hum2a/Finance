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

  it('protects spreadsheet text while retaining numeric negative pence', () => {
    expect(toCsv(['name', 'amount'], [{ name: '=HYPERLINK("x")', amount: -1250 }])).toBe('name,amount\n"\'=HYPERLINK(""x"")",-1250\n');
    expect(toCsv(['text'], [{ text: '+sum(1)' }, { text: '@formula' }, { text: '\tformula' }])).toBe("text\n'+sum(1)\n'@formula\n'\tformula\n");
  });
});
