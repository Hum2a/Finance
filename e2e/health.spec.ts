import { expect, test } from '@playwright/test';

test('signed-out visitors are sent to the login page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByTestId('login-email')).toBeVisible();
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg');
  const icon = await page.request.get('/favicon.svg');
  expect(icon.ok()).toBeTruthy();
  expect(icon.headers()['content-type'] ?? '').toContain('image/svg+xml');
});

test('a spaced email code is entered as six digits', async ({ page }) => {
  let otp = '';
  await page.route('**/api/auth/login/request', (route) =>
    route.fulfill({ json: { message: 'Check your email for a link.' } }),
  );
  await page.route('**/api/auth/sign-in/email-otp', async (route) => {
    otp = (route.request().postDataJSON() as { otp: string }).otp;
    await route.fulfill({ status: 200, json: {} });
  });
  await page.goto('/login');
  await page.getByTestId('login-email').fill('owner@example.com');
  await page.getByTestId('login-submit').click();
  const code = page.getByTestId('login-code');
  await expect(code).toBeVisible();
  await expect(page.locator('.code-slots__slot')).toHaveCount(6);
  await code.fill('5 5 6 1 7 6');
  await expect(page.locator('.code-slots__digit')).toHaveText(['5', '5', '6', '1', '7', '6']);
  await page.getByTestId('login-code-submit').click();
  await expect.poll(() => otp).toBe('556176');
});

test('resend asks for a new email and code', async ({ page }) => {
  const emails: string[] = [];
  await page.route('**/api/auth/login/request', async (route) => {
    emails.push((route.request().postDataJSON() as { email: string }).email);
    await route.fulfill({ json: { message: "If this address is registered, you'll get an email." } });
  });
  await page.goto('/login');
  await page.getByTestId('login-email').fill('owner@example.com');
  await page.getByTestId('login-submit').click();
  await page.getByTestId('login-code').fill('123456');
  await expect(page.locator('.code-slots__digit')).toHaveText(['1', '2', '3', '4', '5', '6']);
  await page.getByTestId('login-resend').click();
  await expect.poll(() => emails).toEqual(['owner@example.com', 'owner@example.com']);
  await expect(page.getByTestId('login-message')).toHaveText(
    "If this address is registered, you'll get an email.",
  );
  await expect(page.locator('.code-slots__slot[data-filled]')).toHaveCount(0);
  await expect(page.getByTestId('login-code')).toBeVisible();
});

test('the app can be installed to a phone home screen', async ({ page }) => {
  await page.goto('/login');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest'
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    '/apple-touch-icon.png'
  );
  const manifest = await page.request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBeTruthy();
  const body = (await manifest.json()) as {
    display: string;
    start_url: string;
    icons: { src: string; sizes: string; purpose: string }[];
  };
  expect(body.display).toBe('standalone');
  expect(body.start_url).toBe('/');
  expect(body.icons.map((icon) => icon.purpose)).toEqual(['any', 'any', 'maskable']);
  for (const src of [...body.icons.map((icon) => icon.src), '/apple-touch-icon.png']) {
    const icon = await page.request.get(src);
    expect(icon.ok(), src).toBeTruthy();
    expect(icon.headers()['content-type'] ?? '', src).toContain('image/png');
  }
});
