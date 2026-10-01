import { describe, expect, it } from 'vitest';
import { createDb } from './index';

describe('createDb', () => {
  it('builds a client from the connection string it is given', () => {
    const db = createDb('postgresql://user:pass@localhost:5432/finance');
    expect(db).toBeDefined();
  });
});
