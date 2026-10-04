import { formatPence } from '@finance/shared';

/** Drop a typed or pasted currency or percent sign so the adornment stays outside the value. */
export function stripUnit(value: string): string {
  return value.replace(/[£%]/g, '');
}

/** Pounds for an editable field: same digits as `formatPence`, without the £ sign. */
export function poundsField(pence: number): string {
  return stripUnit(formatPence(pence));
}
