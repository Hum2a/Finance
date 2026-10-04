/** Registers /sw.js in production and reports a waiting update to the toast. */
export const UPDATE_EVENT = 'finance:sw-update';

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').then((registration) => {
      const announce = () => {
        if (registration.waiting && navigator.serviceWorker.controller)
          window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: registration }));
      };
      announce();
      registration.addEventListener('updatefound', () => {
        registration.installing?.addEventListener('statechange', announce);
      });
    });
  });
}

/** Activates the waiting worker, then reloads once it takes control. */
export function applyUpdate(registration: ServiceWorkerRegistration): void {
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
}
