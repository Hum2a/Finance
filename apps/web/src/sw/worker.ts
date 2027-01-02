// Service worker entry. Built to /sw.js as a classic script (no imports remain
// after bundling). The version placeholder is replaced at build time.
import { OFFLINE_URL, SHELL_URLS, cacheName, isCacheable, parsePushPayload, staleCaches, swStrategy } from './routes';

type ExtendableEventLike = Event & { waitUntil(promise: Promise<unknown>): void };
type FetchEventLike = ExtendableEventLike & { request: Request; respondWith(response: Promise<Response>): void };
type PushEventLike = ExtendableEventLike & {
  data: { json(): unknown; text(): string } | null;
};
type NotificationClickEventLike = ExtendableEventLike & {
  notification: { close(): void; data?: unknown };
};
type WindowClientLike = {
  url: string;
  focus(): Promise<unknown>;
  navigate(url: string): Promise<unknown>;
};
type WorkerScope = {
  location: Location;
  skipWaiting(): Promise<void>;
  registration: {
    showNotification(title: string, options: Record<string, unknown>): Promise<void>;
  };
  clients: {
    claim(): Promise<void>;
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<WindowClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  };
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEventLike) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEventLike) => void): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  addEventListener(type: 'push', listener: (event: PushEventLike) => void): void;
  addEventListener(type: 'notificationclick', listener: (event: NotificationClickEventLike) => void): void;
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

scope.addEventListener('push', (event) => {
  let payload: unknown = null;
  try {
    payload = event.data?.json() ?? null;
  } catch {
    payload = null;
  }
  const notification = parsePushPayload(payload);
  event.waitUntil(
    scope.registration.showNotification(notification.title, {
      body: notification.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'finance-attention',
      data: { path: notification.path },
    }),
  );
});

scope.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data;
  const path =
    data && typeof data === 'object' && 'path' in data
      ? parsePushPayload({ path: (data as { path: unknown }).path }).path
      : '/dashboard';
  const target = new URL(path, scope.location.origin).href;
  event.waitUntil(
    scope.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clients) => {
        const existing = clients.find(
          (client) => new URL(client.url).origin === scope.location.origin,
        );
        if (existing) {
          await existing.navigate(target).catch(() => undefined);
          return existing.focus();
        }
        return scope.clients.openWindow(target);
      }),
  );
});
