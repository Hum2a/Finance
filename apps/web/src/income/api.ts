import { incomeResponseSchema } from '@finance/shared';
import { request } from '../sheet/api';
export const loadIncome = (taxYear?: string) =>
  request(
    `/api/income${taxYear ? `?tax_year=${encodeURIComponent(taxYear)}` : ''}`
  ).then((r) => incomeResponseSchema.parse(r));
export const INCOME_KEY = ['income'];
