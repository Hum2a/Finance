# Sign-in and session persistence

Opening Finance restores a valid saved sign-in on this browser. Opening `/login` also checks the saved session and returns to the requested app page. Explicit **Sign out** ends the session and leaves the sign-in screen open.

Sessions last 90 days. Using the app renews the lifetime at most once per day. The API forwards Better Auth's renewal cookies so the browser expiry advances with the database expiry. Cookies remain first-party, httpOnly, SameSite=Lax and Secure on HTTPS. They are never stored in browser local storage. Clearing cookies, using another browser or revoking a session requires signing in again.

A temporary failure checking a session shows **Try again** instead of treating the person as signed out. The sign-in page offers **Try saved sign-in again** while also allowing email/passkey sign-in. Invalid, expired and revoked sessions still require authentication. After email-code or passkey sign-in, Finance returns to the original app page, including its filters; return destinations are limited to internal app pages.

For quick sign-in after expiry, add a passkey in **Settings**, then choose **Sign in with passkey** on the sign-in screen. Email codes and magic links remain available. Passkeys do not create accounts and can only be added to a signed-in account with a fresh session.

The session-persistence API tests run the actual Better Auth implementation against the full migration chain with forced row security. They cover browser/database renewal together, daily refresh limits, temporary database failure, expiry, sign-out and malformed cookies. Browser tests cover reopening with saved cookies, direct login-page restoration, retries and returning to Bills after signing in. Existing auth/passkey tests retain OTP limits, generic responses, ownership and passkey registration/sign-in coverage.
