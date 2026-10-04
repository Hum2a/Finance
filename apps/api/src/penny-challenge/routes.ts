import { londonDate, pennyChallengeConfigSchema } from '@finance/shared';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { actor, parseInput, readJson, write } from '../savings/http';
import { accountJson } from '../savings/rows';
import { catchUpPennyChallenges, configurePennyChallenge } from './service';

export function registerPennyChallengeRoutes(app: Hono<ApiEnv>) {
  app.post('/api/penny-challenges/catch-up', async (c) => {
    const { db, userId } = actor(c);
    return c.json(await catchUpPennyChallenges(db, userId, londonDate()), 200, { 'Cache-Control': 'no-store' });
  });
  app.put('/api/accounts/:id/penny-challenge', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(pennyChallengeConfigSchema, await readJson(c));
    const row = await write(() => configurePennyChallenge(db, userId, c.req.param('id'), input, londonDate()));
    return c.json(accountJson(row));
  });
}
