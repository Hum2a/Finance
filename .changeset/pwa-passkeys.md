---
'@finance/shared': minor
'@finance/db': minor
'@finance/api': minor
'@finance/web': minor
---

Make the app installable and add passkey sign-in. A service worker caches only the static app shell (never `/api/*`), keeps pages network-first so deploys show up, shows a plain offline screen instead of stale numbers, cleans up old caches, and offers "Update available – reload" when a new version is waiting. Passkeys can be added, renamed and removed in Settings after signing in with an email code, and used from the login page; the single allowed user rule still holds, passkey events are audited, and verification is rate-limited. Apply migrations 0012 and 0013 before publishing.
