---
'@finance/api': patch
'@finance/web': patch
---

Keep rolling session cookies in sync with database expiry, retry temporary sign-in checks, restore saved sessions when reopening, and return to the requested page after sign-in.
