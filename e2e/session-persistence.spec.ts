import { expect, test } from '@playwright/test';
import { OWNER_EMAIL, signIn } from './support/sign-in';

test('reopening the site or login restores a valid session without another email', async ({
  page,
  context,
  browser,
}, testInfo) => {
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'Needs the isolated API');
  await signIn(page);
  const cookie = (await context.cookies()).find((c) =>
    c.name.endsWith('better-auth.session_token')
  )!;
  expect(cookie.httpOnly).toBe(true);
  expect(cookie.expires).toBeGreaterThan(Date.now() / 1000 + 89 * 86400);
  await page.goto('/bills');
  await expect(page.getByTestId('bills')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('bills')).toBeVisible();
  await page.goto('/login?returnTo=%2Fbills');
  await expect(page).toHaveURL(/\/bills$/);
  await expect(page.getByTestId('bills')).toBeVisible();
  const reopened = await browser.newContext({
    storageState: await context.storageState(),
    ...testInfo.project.use,
  });
  try {
    const tab = await reopened.newPage();
    await tab.goto(new URL('/bills', page.url()).href);
    await expect(tab.getByTestId('bills')).toBeVisible();
    await expect(tab.getByTestId('login-email')).toHaveCount(0);
  } finally {
    await reopened.close();
  }
});

test('temporary sign-in checks offer a retry and keep the session', async ({
  page,
}) => {
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'Needs the isolated API');
  await signIn(page);
  let interrupted = true;
  await page.route('**/api/me', (route) =>
    interrupted
      ? route.fulfill({
          status: 503,
          json: { error: 'Could not check your sign-in. Try again shortly.' },
        })
      : route.continue()
  );
  await page.goto('/bills');
  await expect(page.getByRole('alert')).toContainText(
    'Could not open your workspace'
  );
  await expect(page).toHaveURL(/\/bills$/);
  await expect(page.getByTestId('login-email')).toHaveCount(0);
  interrupted = false;
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByTestId('bills')).toBeVisible();
  interrupted = true;
  await page.goto('/login?returnTo=%2Fbills');
  await expect(page.getByRole('alert')).toContainText(
    'Could not check your saved sign-in'
  );
  interrupted = false;
  await page
    .getByRole('button', { name: 'Try saved sign-in again', exact: true })
    .click();
  await expect(page.getByTestId('bills')).toBeVisible();
});

test('real sign-out is respected and signing back in returns to the requested page', async ({
  page,
  context,
}) => {
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'Needs the isolated API');
  await signIn(page);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByTestId('login-email')).toBeVisible();
  expect(
    (await context.cookies()).some((c) =>
      c.name.endsWith('better-auth.session_token')
    )
  ).toBe(false);
  await page.goto('/bills');
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fbills$/);
  await page.getByTestId('login-email').fill(OWNER_EMAIL);
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-code')).toBeVisible();
  const response = await page.request.get(
    `/api/auth/test/otp?email=${encodeURIComponent(OWNER_EMAIL)}`
  );
  expect(response.ok()).toBe(true);
  const { otp } = await response.json();
  await page.getByTestId('login-code').fill(otp);
  await page.getByTestId('login-code-submit').click();
  await expect(page).toHaveURL(/\/bills$/);
  await expect(page.getByTestId('bills')).toBeVisible();
});
