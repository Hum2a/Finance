import { formatPence } from '../packages/shared/src/money';
import { expect, test } from '@playwright/test';

test('adds a client and invoice, marks it paid and updates the tax estimate and reserve target', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'needs the local API');
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.goto('/login');
  await page.getByTestId('login-email').fill('owner@humza.website');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-code')).toBeVisible();
  const otp = await (
    await page.request.get('/api/auth/test/otp?email=owner%40humza.website')
  ).json();
  await page.getByTestId('login-code').fill(otp.otp);
  await page.getByTestId('login-code-submit').click();
  await expect(page.getByTestId('sheet')).toBeVisible();
  const activity = await (await page.request.get('/api/activity')).json();
  const provider = await (
    await page.request.post('/api/providers', {
      data: {
        name: `Tax bank ${crypto.randomUUID()}`,
        colour: '#22c55e',
        notes: null,
      },
    })
  ).json();
  const pot = await (
    await page.request.post('/api/accounts', {
      data: {
        providerId: provider.id,
        name: `Tax pot ${testInfo.project.name}`,
        type: 'easy_access',
        isIsa: false,
        isaType: null,
        openedOn: activity.asOf,
      },
    })
  ).json();
  expect(
    (
      await page.request.post('/api/balances/bulk', {
        data: [
          {
            account_id: pot.id,
            balance_pence: 500_000,
            recorded_on: activity.asOf,
          },
        ],
      })
    ).status()
  ).toBe(200);
  await page.getByTestId('nav-income').click();
  await expect(page.getByTestId('income-page')).toBeVisible();
  const initial = await (await page.request.get('/api/income')).json();
  await page.getByRole('tab', { name: 'Clients', exact: true }).click();
  await page.getByRole('button', { name: 'Add client', exact: true }).click();
  const dialog = page.getByTestId('income-dialog');
  const name = `Studio ${crypto.randomUUID().slice(0, 8)}`;
  await dialog.getByLabel('Client name').fill(name);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('tab', { name: 'Invoices', exact: true }).click();
  await page.getByRole('button', { name: 'Add invoice', exact: true }).click();
  await dialog
    .getByRole('combobox', { name: 'Client', exact: true })
    .selectOption({ label: name });
  const number = `INV-${crypto.randomUUID().slice(0, 8)}`;
  await dialog.getByLabel('Invoice number').fill(number);
  await dialog.getByRole('textbox', { name: 'Amount £', exact: true }).fill('25,000');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const invoice = page.getByRole('listitem').filter({ hasText: number });
  await invoice.getByRole('button', { name: 'Mark as paid' }).click();
  await expect(dialog.getByLabel('Paid on')).toHaveValue(activity.asOf);
  await dialog.getByRole('button', { name: 'Confirm payment' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(invoice).toContainText('paid');
  const data = await (await page.request.get('/api/income')).json();
  expect(data.summary.incomePence - initial.summary.incomePence).toBe(
    2_500_000
  );
  await expect(page.getByTestId('income-profit')).toContainText(
    formatPence(data.summary.profitPence)
  );
  await expect(page.getByTestId('income-liability')).toContainText(
    formatPence(data.summary.totalPence)
  );
  await page.getByLabel('Tax pot account').selectOption(pot.id);
  await page.getByRole('button', { name: 'Save tax preferences' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Saved.' })
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Tax pot', exact: true })
  ).toContainText('£5,000.00');
  await expect(page.getByTestId('tax-reserve-target')).toContainText(
    formatPence(data.summary.taxPot.setAsideTargetToDatePence)
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true);
  await expect(
    page.getByRole('progressbar', { name: 'Tax reserve funding' })
  ).toHaveAttribute(
    'max',
    String(data.summary.taxPot.setAsideTargetToDatePence)
  );
  await page.getByText('Yearly salary total (alternative to payment records)', { exact: true }).click();
  await page.getByRole('button', { name: 'Monthly', exact: true }).click();
  await page.getByTestId('salary-gross').fill('3000');
  await page.getByTestId('salary-paye').fill('400');
  await expect(page.getByTestId('salary-equivalent')).toContainText('£36,000.00');
  await expect(page.getByTestId('salary-equivalent')).toContainText('£4,800.00');
  await page.getByRole('button', { name: 'Save tax preferences' }).click();
  await expect(page.getByTestId('income-salary')).toContainText('£36,000.00');
  const withSalary = await (await page.request.get('/api/income')).json();
  expect(withSalary.summary.salaryGrossPence).toBe(3_600_000);
  expect(withSalary.summary.salaryPayePence).toBe(480_000);
  await expect(page.getByTestId('income-liability')).toContainText(
    formatPence(withSalary.summary.totalPence)
  );
  await page.screenshot({
    path: testInfo.outputPath('income-light.png'),
    fullPage: true,
  });
  await page.getByTestId('theme-toggle').click();
  await page.screenshot({
    path: testInfo.outputPath('income-dark.png'),
    fullPage: true,
  });
  await page.getByTestId('nav-dashboard').click();
  await expect(
    page.getByRole('region', { name: 'Tax pot', exact: true })
  ).toContainText('£5,000.00');
});
