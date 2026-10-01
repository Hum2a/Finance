# 16 · Installable app (PWA) and passkey sign-in

Make the app installable on my phone and let me sign in with a passkey instead of waiting for an email code.

## PWA

- Web app manifest (name, short name, icons in the Finance green, `display: standalone`, theme colours for light and dark) and Apple touch icons.
- A service worker that caches only the static app shell (built assets). It must never cache `/api/*` responses or anything containing financial data. Network-first for `index.html` so deploys show up. Version the cache and clean old ones on activate.
- Must work with the strict CSP in `SECURITY_HEADERS` (`script-src 'self'`). Register the worker from a same-origin file; update `public/_headers` and the lint check if needed.
- An "Update available – reload" toast when a new worker is waiting.
- Offline: show a clear offline screen rather than stale numbers.

## Passkeys

- Use Better Auth's passkey support. Check the current Better Auth docs for the plugin/package name and setup; the version in this repo may need it added.
- Passkeys can only be registered by an already signed-in user (via email code first), from Settings: list, add, rename, and remove passkeys.
- The login page offers "Sign in with passkey" alongside the email code. The `ALLOWED_EMAIL` rule still holds: a passkey belongs to the single allowed user and no new users can be created via passkey.
- The relying party ID is `finance.humza.website` in production and `127.0.0.1`/`localhost` locally, derived from `WEB_ORIGIN`.
- Add audit events `passkey_added`, `passkey_removed`, and passkey logins (no credential material in `detail`).
- Rate-limit passkey verification attempts using the existing KV rate limiter.

## Tests

Vitest for service worker routing rules (API never cached) and RP ID derivation. Playwright: the manifest is served, and passkey registration and login using Chromium's virtual authenticator (CDP `WebAuthn.addVirtualAuthenticator`).

Update AGENTS.md (auth rules 7–10) and run `npm run agents:sync`.
