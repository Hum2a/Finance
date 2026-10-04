/**
 * Shared by Worker responses and the static asset `_headers` file (`apps/web/public/_headers`).
 * `style-src 'unsafe-inline'` is required for React `style` attributes.
 * Scripts stay same-origin: no third-party script hosts.
 */
export const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    'upgrade-insecure-requests',
  ].join('; '),
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
} as const;

/** The service worker must be revalidated on every load so a deploy is noticed. */
export const SERVICE_WORKER_HEADERS = {
  'Cache-Control': 'no-cache',
} as const;

export function cloudflareHeadersFile(): string {
  const lines = ['/*'];
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    lines.push(`  ${name}: ${value}`);
  }
  lines.push('/sw.js');
  for (const [name, value] of Object.entries(SERVICE_WORKER_HEADERS)) lines.push(`  ${name}: ${value}`);
  return `${lines.join('\n')}\n`;
}

export function applySecurityHeaders(headers: { set(name: string, value: string): void }): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
}
