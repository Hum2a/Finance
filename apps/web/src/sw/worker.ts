// Service worker entry. Built to /sw.js as a classic script (no imports remain
// after bundling). The version placeholder is replaced at build time.
import { OFFLINE_URL, SHELL_URLS, cacheName, isCacheable, staleCaches, swStrategy } from './routes';

type ExtendableEventLike = Event & { waitUntil(promise: Promise<unknown>): void };
type FetchEventLike = ExtendableEventLike & { request: Request; respondWith(response: Promise<Response>): void };
type WorkerScope = {
  location: Location;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEventLike) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEventLike) => void): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
};

const scope = self as unknown as WorkerScope;
const VERSION = '__FINANCE_SW_VERSION__';
const CACHE = cacheName(VERSION);

scope.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...SHELL_URLS])));
});

scope.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(staleCaches(keys, VERSION).map((key) => caches.delete(key))))
      .then(() => scope.clients.claim()),
  );
});

scope.addEventListener('message', (event) => {
  if (event.data && typeof event.data === 'object' && 'type' in event.data && event.data.type === 'SKIP_WAITING')
    void scope.skipWaiting();
});

scope.addEventListener('fetch', (event) => {
  const strategy = swStrategy(event.request, scope.location.origin);
  if (strategy === 'network-only') return;
  if (strategy === 'network-first') {
    event.respondWith(fetch(event.request).catch(async () => (await caches.match(OFFLINE_URL)) ?? Response.error()));
    return;
  }
  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ??
        fetch(event.request).then(async (response) => {
          if (isCacheable(response)) await (await caches.open(CACHE)).put(event.request, response.clone());
          return response;
        }),
    ),
  );
});
