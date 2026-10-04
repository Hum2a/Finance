import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { accounts, contributions, providers, schema, setRlsContext, user, type RlsContext } from '@finance/db';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { createApp } from './app';
import { memoryRateLimitStore } from './auth/rate-limit';
import { migrationSql } from '../../../scripts/migrations.mjs';

const sql = migrationSql();
const apiPort = Number(process.env.FINANCE_E2E_API_PORT ?? 8787);
const webPort = Number(process.env.FINANCE_E2E_WEB_PORT ?? 5173);
const client = new PGlite();
await client.exec(sql);
await client.exec('SET ROLE finance_app');
const db = drizzle(client, { schema });

const app = createApp(() => ({
  openDb: () => ({
    db: db as never,
    setContext: (ctx: RlsContext) => setRlsContext(db, ctx),
  }),
  secret: 'e2e-secret-at-least-32-characters-long',
  resendApiKey: 're_test',
  webOrigin: `http://127.0.0.1:${webPort}`,
  secureCookies: false,
  // Many specs sign in during one run; the limiter itself is covered by unit tests.
  rateLimit: memoryRateLimitStore(1_000),
  testOtpHook: true,
  sendEmail: async () => {},
  sendNotification: async () => {},
}));

let requestGate = Promise.resolve();
const server = createServer((req, res) => {
  const run = requestGate.then(() => handle(req, res));
  requestGate = run.then(
    () => undefined,
    () => undefined,
  );
});

server.listen(apiPort, '127.0.0.1', () => {
  console.log(`e2e api http://127.0.0.1:${apiPort}`);
});

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const body = Buffer.concat(chunks);
  const method = req.method ?? 'GET';
  const request = new Request(`http://127.0.0.1:${apiPort}${req.url ?? '/'}`, {
    method,
    headers: headersFrom(req.headers),
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
  });
  const response = await app.fetch(request);
  // The ISA browser scenario selects a future year. Seed its posted subscription
  // only after an authenticated request, without changing the Worker's clock or
  // enabling a seed endpoint in the production app.
  if (response.ok && new URL(request.url).pathname === '/api/isa/allowance' &&
    new URL(request.url).searchParams.get('tax_year') === '2027/28') {
    await seedFutureIsa();
  }
  res.statusCode = response.status;
  const cookies = response.headers.getSetCookie();
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return;
    res.setHeader(key, value);
  });
  if (cookies.length > 0) res.setHeader('set-cookie', cookies);
  res.end(Buffer.from(await response.arrayBuffer()));
}

let futureIsaSeeded = false;
async function seedFutureIsa() {
  if (futureIsaSeeded) return;
  const [owner] = await db.select().from(user).where(eq(user.email, 'owner@humza.website'));
  if (!owner) return;
  const providerId = 'e2e-isa-provider';
  const accountId = 'e2e-2027-cash-isa';
  await db.insert(providers).values({ id: providerId, userId: owner.id, name: 'ISA test bank', colour: '#4ade80' }).onConflictDoNothing();
  await db.insert(accounts).values({ id: accountId, userId: owner.id, providerId,
    name: '2027 Cash ISA', type: 'cash_isa', isIsa: true, isaType: 'cash', openedOn: '2022-03-08' }).onConflictDoNothing();
  await db.insert(contributions).values({ id: 'e2e-2027-subscription', userId: owner.id, accountId,
    amountPence: 500_000, contributedOn: '2027-04-06', taxYear: '2027/28', kind: 'deposit',
    isIsaSubscription: true, isaTreatment: 'subscription', affectsBalance: false, note: '2027 ISA browser fixture' }).onConflictDoNothing();
  futureIsaSeeded = true;
}

function headersFrom(incoming: IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(incoming)) {
    if (typeof value === 'string') headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(', '));
  }
  return headers;
}
