import { parsePoundsToPence, type BillConfig } from '@finance/shared';

export const sourceValue = (s: BillConfig['source']) => (s ? `${s.kind}:${s.id}` : '');
export const parseSource = (s: string): BillConfig['source'] =>
  s ? { kind: s.startsWith('card:') ? 'card' : 'account', id: s.slice(s.indexOf(':') + 1) } : null;
export const pounds = (p: number | null | undefined) =>
  p == null ? '' : `${Math.floor(p / 100)}.${String(p % 100).padStart(2, '0')}`;
export const amount = (s: string) => {
  if (!s.trim()) return null;
  const p = parsePoundsToPence(s.trim());
  if (p == null || p < 0)
    throw Error('Enter a positive amount or zero, with up to two decimal places.');
  return p;
};
