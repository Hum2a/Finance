import { expect, type Page } from '@playwright/test';

export const OWNER_EMAIL = 'owner@humza.website';

/**
 * Signs in with the dev OTP hook. Specs run in parallel against one e2e API,
 * and a newer code for the same address replaces an older one, so a code
 * that loses that race is requested again.
 */
export async function signIn(page: Page, origin = ''): Promise<void> {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await page.goto(`${origin}/login`);
    await page.getByTestId('login-email').fill(OWNER_EMAIL);
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-code')).toBeVisible();
    const response = await page.request.get(`${origin}/api/auth/test/otp?email=${encodeURIComponent(OWNER_EMAIL)}`);
    const { otp } = (await response.json()) as { otp: string };
    await page.getByTestId('login-code').fill(otp);
    await page.getByTestId('login-code-submit').click();
    const signedIn = await page
      .getByTestId('sheet')
      .waitFor({ state: 'visible', timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    if (signedIn) return;
  }
  throw new Error('Could not sign in with the dev OTP');
}
