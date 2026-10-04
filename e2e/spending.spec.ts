import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { signIn } from './support/sign-in';

const fixture = fileURLToPath(new URL('../packages/shared/src/__fixtures__/monzo-sample.csv', import.meta.url));


test('import a Monzo CSV, map columns, and always categorise a merchant', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop flow against the e2e API');
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'needs the e2e API');
  await signIn(page);
  const suffix = Date.now();
  const provider = (await (
    await page.request.post('/api/providers', { data: { name: `Monzo ${suffix}`, colour: '#ff4f40', notes: null } })
  ).json()) as { id: string };
  const account = (await (
    await page.request.post('/api/accounts', {
      data: { providerId: provider.id, name: `Current ${suffix}`, type: 'current_account', isIsa: false, isaType: null, openedOn: '2020-01-01' },
    })
  ).json()) as { id: string };

  await page.goto('/spending');
  await page.getByRole('tab', { name: 'Import' }).click();
  await page.getByTestId('import-file').setInputFiles(fixture);
  await expect(page.getByTestId('import-source')).toHaveValue('monzo_csv');
  await expect(page.getByTestId('map-date')).toHaveValue('Date');
  await expect(page.getByTestId('map-merchant')).toHaveValue('Name');
  // Change a mapping and change it back: the preview follows the mapping.
  await page.getByTestId('map-merchant').selectOption('');
  await expect(page.getByTestId('import-preview')).toContainText('TESCO STORES 1234');
  await page.getByTestId('map-merchant').selectOption('Name');
  await page.getByTestId('import-account').selectOption(account.id);
  await expect(page.getByTestId('import-errors')).toContainText('Line 6: This row is in USD');
  await expect(page.getByTestId('import-confirm')).toHaveText(/Import 5 transactions/);
  await page.getByTestId('import-confirm').click();
  await expect(page.getByRole('status').filter({ hasText: 'Imported 5 transactions' })).toBeVisible();

  // Re-importing the same file adds nothing.
  await page.getByRole('tab', { name: 'Import' }).click();
  await page.getByTestId('import-file').setInputFiles(fixture);
  await page.getByTestId('import-account').selectOption(account.id);
  await expect(page.getByTestId('import-confirm')).toHaveText(/Import 0 transactions/);

  await page.getByRole('tab', { name: 'Transactions' }).click();
  for (let step = 0; step < 36 && (await page.getByTestId('spending-month').textContent()) !== 'September 2026'; step += 1)
    await page.getByRole('button', { name: 'Previous month' }).click();
  const table = page.getByTestId('transaction-table');
  const tescoRows = table.locator('tr', { hasText: 'Tesco' });
  await expect(tescoRows).toHaveCount(2);
  await tescoRows.first().getByRole('combobox').first().selectOption({ label: 'Bills' });
  await expect(tescoRows.first().getByRole('combobox').first()).toHaveValue(/.+/);
  await tescoRows.first().getByRole('button', { name: 'Always categorise Tesco as Bills' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Tesco will always be Bills' })).toBeVisible();
  for (const row of await tescoRows.all())
    await expect(row.getByRole('combobox').first().locator('option:checked')).toHaveText('Bills');

  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.getByTestId('spending-by-category')).toContainText('Bills');
  await expect(page.getByTestId('spending-income')).toContainText('£2,500.00');
});
