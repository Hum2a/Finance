import { expect, test } from '@playwright/test';

test('saves email preferences and sends a mocked test digest with keyboard access in both themes', async ({
  page,
}, testInfo) => {
  test.skip(
    process.env.PLAYWRIGHT_NO_SERVER === '1',
    'needs the local e2e API'
  );
  const email = 'owner@humza.website';
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.goto('/login');
  await page.getByTestId('login-email').fill(email);
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-code')).toBeVisible();
  const otp = await (
    await page.request.get(
      `/api/auth/test/otp?email=${encodeURIComponent(email)}`
    )
  ).json();
  await page.getByTestId('login-code').fill(otp.otp);
  await page.getByTestId('login-code-submit').click();
  await expect(page.getByTestId('sheet')).toBeVisible();
  await page.getByTestId('nav-settings').click();
  await expect(page.getByRole('heading', { name: 'Settings.' })).toBeVisible();
  const digest = page.getByRole('switch', { name: 'Sunday savings digest' });
  const original = await digest.getAttribute('aria-checked');
  await digest.focus();
  await digest.press('Space');
  await expect(digest).toHaveAttribute(
    'aria-checked',
    original === 'true' ? 'false' : 'true'
  );
  await expect(page.getByRole('status')).toContainText(
    'Email preference saved.'
  );
  await page.reload();
  await expect(digest).toHaveAttribute(
    'aria-checked',
    original === 'true' ? 'false' : 'true'
  );
  await page.getByRole('button', { name: 'Send test digest now' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Test digest sent. Check your inbox.'
  );
  const audit = await (await page.request.get('/api/audit')).json();
  expect(
    audit.events.some(
      (event: { action: string; detail?: { kind?: string } }) =>
        event.action === 'notification_sent' && event.detail?.kind === 'weekly'
    )
  ).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('settings-light.png'),
    fullPage: true,
  });
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({
    path: testInfo.outputPath('settings-dark.png'),
    fullPage: true,
  });
});
