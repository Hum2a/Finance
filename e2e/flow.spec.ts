import { expect, test } from '@playwright/test';

const email = 'owner@humza.website';

test.describe('signed-in savings flow', () => {
  test('signs in with the dev OTP, adds an account, and saves a balance', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop flow');
    test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'needs the e2e API');
    const accountName = `Flow ${Date.now()}`;
    await page.goto('/login');
    await page.getByTestId('login-email').fill(email);
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-code')).toBeVisible();

    const otpResponse = await page.request.get(
      `/api/auth/test/otp?email=${encodeURIComponent(email)}`
    );
    expect(otpResponse.ok()).toBe(true);
    const { otp } = (await otpResponse.json()) as { otp: string };
    expect(otp).toMatch(/^\d{6}$/);

    await page.getByTestId('login-code').fill(otp);
    await page.getByTestId('login-code-submit').click();
    await expect(page.getByTestId('sheet')).toBeVisible();

    await page.getByTestId('add-account').click();
    const drawer = page.getByTestId('account-drawer');
    await drawer.getByTestId('bank-picker').click();
    await page.getByRole('option', { name: 'Add another provider', exact: true }).click();
    await drawer.getByLabel('Provider name').fill('E2E Bank');
    await drawer.getByLabel('Account', { exact: true }).fill(accountName);
    await drawer.getByRole('button', { name: 'Add account' }).click();
    await expect(page.getByText(accountName)).toBeVisible();

    const balance = page.getByLabel(`New balance for ${accountName}`);
    await balance.click();
    await balance.press('Enter');
    await balance.fill('1234.56');
    await balance.press('Enter');
    await expect(page.getByTestId('save-changes')).toHaveText('Save 1 change');
    await page.getByTestId('save-changes').click();
    await expect(page.getByTestId('save-changes')).toBeDisabled();
    await expect(page.getByTestId('footer-total')).toContainText('£1,234.56');

    await page.getByTestId('nav-audit').click();
    const log = page.getByTestId('audit-log');
    await expect(log).toContainText('OTP requested');
    await expect(log).toContainText('Login');
    await expect(log).toContainText('Bulk update');
    await expect(page.getByTestId('nav-audit')).toHaveAttribute('aria-current', 'page');
    await page.screenshot({
      path: testInfo.outputPath('activity.png'),
      fullPage: true,
    });
  });
});
