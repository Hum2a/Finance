/**
 * Service worker routing. Pure so it can be tested outside a worker.
 *
 * Only the static app shell is cached. Nothing under /api/ is ever cached,
 * and neither is any non-GET or cross-origin request, so no financial data
 * can be served from cache. Pages are network-first (deploys show up at
 * once); offline they get a plain offline screen, never stale numbers.
 * Hashed build assets are cache-first.
 */
export type SwStrategy = 'network-only' | 'network-first' | 'cache-first';

export const CACHE_PREFIX = 'finance-shell-';
export const OFFLINE_URL = '/offline.html';

/** Precached on install. Hashed /assets/ files are cached as they are first used. */
export const SHELL_URLS = [OFFLINE_URL, '/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'] as const;

const STATIC_FILES = new Set<string>(SHELL_URLS);

export function swStrategy(request: { url: string; method: string; mode?: string }, origin: string): SwStrategy {
  if (request.method !== 'GET') return 'network-only';
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return 'network-only';
  }
  if (url.origin !== origin) return 'network-only';
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return 'network-only';
  if (url.pathname === '/sw.js') return 'network-only';
  if (request.mode === 'navigate') return 'network-first';
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/banks/') || STATIC_FILES.has(url.pathname))
    return 'cache-first';
  return 'network-only';
}

/** Only complete, same-origin, storable responses go in the cache. */
export function isCacheable(response: { ok: boolean; type: string; headers: { get(name: string): string | null } }): boolean {
  if (!response.ok || response.type !== 'basic') return false;
  const control = response.headers.get('cache-control') ?? '';
  return !/no-store|private/i.test(control);
}

export function cacheName(version: string): string {
  return `${CACHE_PREFIX}${version}`;
}

/** Caches from older deploys, deleted when the new worker activates. */
export function staleCaches(keys: readonly string[], version: string): string[] {
  return keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== cacheName(version));
}

export type PushNotification = { title: string; body: string; path: string };

/**
 * Parses a Web Push payload for display. Anything malformed falls back to a
 * generic Finance notification, and the click target is always a
 * same-origin path so a payload can never send the user off-site.
 */
export function parsePushPayload(value: unknown): PushNotification {
  const fallback: PushNotification = {
    title: 'Finance',
    body: 'Something needs your attention.',
    path: '/dashboard',
  };
  if (!value || typeof value !== 'object') return fallback;
  const record = value as Record<string, unknown>;
  const title =
    typeof record.title === 'string' && record.title.trim()
      ? record.title.slice(0, 120)
      : fallback.title;
  const body =
    typeof record.body === 'string' && record.body.trim()
      ? record.body.slice(0, 300)
      : fallback.body;
  const path =
    typeof record.path === 'string' &&
    /^\/(?!\/)/.test(record.path) &&
    !record.path.startsWith('/api/')
      ? record.path.slice(0, 200)
      : fallback.path;
  return { title, body, path };
}
