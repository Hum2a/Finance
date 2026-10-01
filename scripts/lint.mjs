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

for (const line of wrangler.split('\n')) {
  const trimmed = line.trim();
  if (trimmed.startsWith('#')) continue;
  if (/^OTP_TEST_HOOK\s*=/.test(trimmed)) failures.push('OTP_TEST_HOOK must not be set in wrangler.toml');
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exit(1);
}
