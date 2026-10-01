import { readFileSync } from 'node:fs';

const headers = readFileSync(new URL('../apps/web/public/_headers', import.meta.url), 'utf8');
const wrangler = readFileSync(new URL('../apps/api/wrangler.toml', import.meta.url), 'utf8');
const html = readFileSync(new URL('../apps/web/index.html', import.meta.url), 'utf8');

const failures = [];

if (!headers.includes("script-src 'self'")) failures.push('CSP script-src must be self');
if (!headers.includes('X-Frame-Options: DENY')) failures.push('missing X-Frame-Options DENY');
if (!headers.includes('Referrer-Policy: no-referrer')) failures.push('missing Referrer-Policy');
if (!headers.includes('Strict-Transport-Security: max-age=31536000; includeSubDomains')) {
  failures.push('missing HSTS');
}
const policy = headers.split('\n').find((line) => line.includes('Content-Security-Policy:'));
if (policy && /https?:\/\//.test(policy)) failures.push('CSP must not name a third-party origin');
if (/<script[^>]+src=["']https?:/i.test(html)) failures.push('index.html loads a third-party script');

if (!/^name\s*=\s*"finance"$/m.test(wrangler)) failures.push('Worker name must be finance');
if (!wrangler.includes('pattern = "finance.humza.website/*"')) {
  failures.push('Worker route must be finance.humza.website/*');
}
if (!wrangler.includes('directory = "../web/dist"')) failures.push('Worker assets must be the Vite build');
if (!wrangler.includes('not_found_handling = "single-page-application"')) {
  failures.push('Worker assets must use SPA fallback');
}
if (!wrangler.includes('run_worker_first = [ "/api/*" ]')) {
  failures.push('Worker must run first for /api/*');
}
if (!/^workers_dev\s*=\s*false/m.test(wrangler)) failures.push('workers.dev must be off');

for (const line of wrangler.split('\n')) {
  const trimmed = line.trim();
  if (trimmed.startsWith('#')) continue;
  if (/^OTP_TEST_HOOK\s*=/.test(trimmed)) failures.push('OTP_TEST_HOOK must not be set in wrangler.toml');
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
