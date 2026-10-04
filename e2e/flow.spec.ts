import { expect, test } from '@playwright/test';
import { signIn } from './support/sign-in';

test.describe('signed-in savings flow', () => {
  for (const theme of ['light', 'dark'] as const) test(`adds PayPal and Revolut accounts from the catalogue in ${theme}`, async ({ page }, testInfo) => {
    test.setTimeout(60_000);
    test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'needs the e2e API');
    await page.emulateMedia({ reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference' });
    await signIn(page);
    await expect(page.getByTestId('sheet')).toBeVisible();
    if (await page.locator('html').getAttribute('data-theme') !== theme) await page.getByTestId('theme-toggle').click();
    for (const [name, alias] of [['PayPal', 'Pay Pal'], ['Revolut', 'Revolut UK']]) {
      await page.getByTestId('add-account').click();
      const drawer = page.getByTestId('account-drawer');
      await drawer.getByTestId('bank-picker').click();
      const search = page.getByRole('combobox', { name: 'Search banks' });
      await search.fill(alias!);
      const option = page.getByRole('option', { name: name!, exact: true });
      await expect(option).toBeVisible();
      if (name === 'PayPal') {
        await expect(option.locator('img')).toHaveAttribute('src', '/banks/paypal.png');
        await expect.poll(() => option.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      }
      await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}.png`) });
      await search.press('Enter');
      await expect(drawer.getByTestId('bank-picker')).toContainText(name!);
      await expect(drawer.getByTestId('bank-picker')).toBeFocused();
      const accountName = `${name} ${testInfo.project.name} ${theme} ${crypto.randomUUID().slice(0, 6)}`;
      await drawer.getByLabel('Account', { exact: true }).fill(accountName);
      await drawer.getByRole('button', { name: 'Add account', exact: true }).click();
      await expect(drawer).toHaveCount(0);
      await expect(page.getByLabel(`New balance for ${accountName}`, { exact: true })).toBeVisible();
      const providers = await (await page.request.get('/api/providers')).json();
      expect(providers.filter((p: { name: string }) => p.name === name)).toHaveLength(1);
    }
  });
  test('signs in with the dev OTP, adds an account, and saves a balance', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop flow');
    test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'needs the e2e API');
    const accountName = `Flow ${Date.now()}`;
    // Retries if a parallel spec's code replaces ours; the OTP route itself is checked in health and unit tests.
    await signIn(page);

    await page.getByTestId('add-account').click();
    const drawer = page.getByTestId('account-drawer');
    await drawer.getByTestId('bank-picker').click();
    await page.getByRole('button', { name: 'Add another provider', exact: true }).click();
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
