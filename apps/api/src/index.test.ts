import { describe, expect, it } from 'vitest';
import { app } from './index';

describe('GET /api/health', () => {
  it('returns the shared health payload', async () => {
    const response = await app.request('/api/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});
