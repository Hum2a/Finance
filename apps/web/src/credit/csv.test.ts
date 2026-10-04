import { describe, expect, it } from 'vitest';
import { creditCardSchema, type CreditOverview } from '@finance/shared';
import { previewCreditImport } from './csv';
const card = creditCardSchema.parse({
  id: 'card',
  userId: 'owner',
  createdAt: '2026-09-01T12:00:00Z',
  name: 'Card',
  issuer: 'Amex',
  creditLimitPence: 100000,
  openedOn: '2026-09-01',
  openingRecordedOn: '2026-09-01',
});
const data: CreditOverview = {
  asOf: '2026-10-01',
  cards: [card],
  entries: [],
  statements: [],
  accounts: [],
  providers: [],
};
describe('credit-card import preview', () => {
  it('preserves exact pence, quoted merchants, refunds and planned status while detecting duplicates', () => {
    const rows = previewCreditImport(
      'date,amount,type,merchant,status\n2026-09-02,10.01,purchase,"Shop, Ltd",posted\n2026-09-02,10.01,purchase,"Shop, Ltd",posted\n2026-09-03,0.51,refund,Shop,posted\n2026-11-01,25,payment,,planned',
      'card',
      data
    );
    expect(rows[0]?.entry).toMatchObject({ amountPence: 1001, merchant: 'Shop, Ltd' });
    expect(rows[1]?.duplicate).toBe(true);
    expect(rows[2]?.entry?.amountPence).toBe(-51);
    expect(rows[3]?.entry?.status).toBe('planned');
  });
  it('rejects invalid dates, future posted movements and linked records before saving', () => {
    for (const text of [
      'date,amount\n2026-02-30,10',
      'date,amount\n2026-11-01,10',
      'date,amount,card_id\n2026-09-02,10,other',
      'date,amount,funding_account_id\n2026-09-02,10,cash',
      'date,amount,type\n2026-09-02,10,transfer_in',
    ])
      expect(previewCreditImport(text, 'card', data)[0]?.error).not.toBe('');
    expect(() =>
      previewCreditImport('date,amount\n' + '2026-09-02,10\n'.repeat(201), 'card', data)
    ).toThrow('200');
  });
});
