import {
  isaAllowanceQuerySchema,
  londonDate,
  projectPsa,
  psaResponseSchema,
  ukTaxYear,
} from '@finance/shared';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { loadReminderContext } from '../notifications/service';
import { actor, HttpError, parseInput } from '../savings/http';

export function registerPsaRoutes(app: Hono<ApiEnv>) {
  app.get('/api/psa', async (c) => {
    const { db, userId } = actor(c);
    const query = parseInput(isaAllowanceQuerySchema, {
      tax_year: c.req.query('tax_year'),
    });
    const today = londonDate();
    const taxYear = query.tax_year ?? ukTaxYear(today);
    if (taxYear < '2017/18')
      throw new HttpError(400, 'Savings tax rules are available from 2017/18.');
    const context = await loadReminderContext(db, userId, today);
    return c.json(psaResponseSchema.parse(projectPsa(context, taxYear)), 200, {
      'Cache-Control': 'no-store',
    });
  });
}
