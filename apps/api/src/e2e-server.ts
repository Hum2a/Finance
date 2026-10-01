import { createServer, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { schema } from '@finance/db';
import { drizzle } from 'drizzle-orm/pglite';
import { createApp } from './app';
import { memoryRateLimitStore } from './auth/rate-limit';

const sqlPath = join(dirname(fileURLToPath(import.meta.url)), '../../../packages/db/migrations/0000_init.sql');
const sql = readFileSync(sqlPath, 'utf8').replaceAll('--> statement-breakpoint', '');
const client = new PGlite();
await client.exec(sql);
const db = drizzle(client, { schema });

const app = createApp(() => ({
  openDb: () => ({ db: db as never }),
  secret: 'e2e-secret-at-least-32-characters-long',
  allowedEmail: 'owner@humza.website',
  resendApiKey: 're_test',
  webOrigin: 'http://127.0.0.1:5173',
  secureCookies: false,
  rateLimit: memoryRateLimitStore(),
  testOtpHook: true,
  sendEmail: async () => {},
}));

const server = createServer((req, res) => {
  void handle(req, res);
});

server.listen(8787, '127.0.0.1', () => {
  console.log('e2e api http://127.0.0.1:8787');
});

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const body = Buffer.concat(chunks);
  const method = req.method ?? 'GET';
  const request = new Request(`http://127.0.0.1:8787${req.url ?? '/'}`, {
    method,
    headers: headersFrom(req.headers),
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
  });
  const response = await app.fetch(request);
  res.statusCode = response.status;
  const cookies = response.headers.getSetCookie();
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return;
    res.setHeader(key, value);
  });
  if (cookies.length > 0) res.setHeader('set-cookie', cookies);
  res.end(Buffer.from(await response.arrayBuffer()));
}

function headersFrom(incoming: IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(incoming)) {
    if (typeof value === 'string') headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(', '));
  }
  return headers;
}
