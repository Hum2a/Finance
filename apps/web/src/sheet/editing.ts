export type EditField = 'balance' | 'aer' | 'notes';

export type Editing = {
  accountId: string;
  field: EditField;
  value: string;
};
