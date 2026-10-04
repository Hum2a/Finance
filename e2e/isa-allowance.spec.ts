import { expect, test } from '@playwright/test';

test('selects the 2027 cash allowance and saves the age exemption in both themes', async ({
  page,
}, testInfo) => {
  test.skip(
    process.env.PLAYWRIGHT_NO_SERVER === '1',
    'needs the seeded local API'
  );
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  const email = 'owner@humza.website';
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
  await page.request.patch('/api/settings', { data: { dateOfBirth: null } });
  // This authenticated request triggers the e2e server's isolated future fixture.
  await page.request.get('/api/isa/allowance?tax_year=2027/28');
  await page.getByTestId('nav-dashboard').click();
  await expect(page.getByTestId('isa-next-year-note')).toContainText('£12,000');
  await expect(page.getByTestId('isa-cash-meter')).toHaveCount(0);
  await page.getByLabel('ISA tax year').selectOption('2027/28');
  await expect(page.getByTestId('isa-cash-meter')).toContainText(
    'Cash ISA £5,000.00 of £12,000.00'
  );
  await expect(page.getByTestId('isa-overall-meter')).toContainText(
    '£5,000.00 of £20,000.00'
  );
  await expect(page.getByTestId('isa-card')).toContainText(
    'Assuming you are under 65'
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('isa-light.png'),
    fullPage: true,
  });
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({
    path: testInfo.outputPath('isa-dark.png'),
    fullPage: true,
  });
  await page.getByTestId('nav-settings').click();
  await page.getByLabel('Date of birth', { exact: true }).fill('1963-04-05');
  await page.getByRole('button', { name: 'Save ISA settings' }).click();
  await expect(page.getByTestId('isa-settings').getByRole('status')).toHaveText(
    'ISA settings saved.'
  );
  await page.reload();
  await expect(page.getByLabel('Date of birth', { exact: true })).toHaveValue(
    '1963-04-05'
  );
  await page.getByTestId('nav-dashboard').click();
  await page.getByLabel('ISA tax year').selectOption('2027/28');
  await expect(page.getByTestId('isa-overall-meter')).toContainText(
    '£5,000.00 of £20,000.00'
  );
  await expect(page.getByTestId('isa-cash-meter')).toHaveCount(0);
  await expect(page.getByTestId('isa-card')).not.toContainText(
    'Assuming you are under 65'
  );
});
