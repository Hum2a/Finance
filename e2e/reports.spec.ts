import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  lastCompletedTaxYear,
  reportTaxYearPath,
} from '../packages/shared/src/report';
import { adjacentTaxYear } from '../packages/shared/src/self-assessment';

test('opens the completed tax-year report, switches year, downloads CSV and prints cleanly', async ({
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
  const year = lastCompletedTaxYear(activity.asOf),
    prior = adjacentTaxYear(year, -1),
    start = Number(year.slice(0, 4));
  const providerResponse = await page.request.post('/api/providers', {
    data: {
      name: `Report bank ${crypto.randomUUID()}`,
      colour: '#32684b',
      notes: null,
    },
  });
  expect(providerResponse.status()).toBe(201);
  const provider = await providerResponse.json();
  const name = `Report saver ${testInfo.project.name} ${crypto
    .randomUUID()
    .slice(0, 6)}`;
  const accountResponse = await page.request.post('/api/accounts', {
    data: {
      providerId: provider.id,
      name,
      type: 'easy_access',
      isIsa: false,
      isaType: null,
      openedOn: `${start - 1}-04-06`,
    },
  });
  expect(accountResponse.status()).toBe(201);
  const account = await accountResponse.json();
  for (const [date, amount, taxYear] of [
    [`${start + 1}-04-05`, 12345, year],
    [`${start}-04-05`, 2222, prior],
  ] as const) {
    expect(
      (
        await page.request.post('/api/contributions/bulk', {
          data: {
            entries: [
              {
                id: crypto.randomUUID(),
                entry: {
                  accountId: account.id,
                  kind: 'interest',
                  amountPence: amount,
                  contributedOn: date,
                  taxYear,
                  isaTreatment: 'none',
                  affectsBalance: true,
                  isPlanned: false,
                  note: null,
                },
              },
            ],
          },
        })
      ).status()
    ).toBe(201);
  }
  await page.getByTestId('nav-reports').click();
  await expect(
    page.getByRole('heading', { name: `Tax-year report ${year}`, exact: true })
  ).toBeVisible();
  await expect(page.getByTestId('nav-reports')).toHaveAttribute(
    'aria-current',
    'page'
  );
  const taxable = page.locator('section').filter({
    has: page.getByRole('heading', {
      name: 'Non-ISA interest received',
      exact: true,
    }),
  });
  await expect(
    taxable.getByRole('row').filter({ hasText: name })
  ).toContainText('£123.45');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download CSV' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(
    `finance-tax-year-${reportTaxYearPath(year)}.csv`
  );
  const path = await download.path();
  const csv = await readFile(path!, 'utf8');
  expect(csv).toContain('section,tax_year');
  expect(csv).toContain(name);
  expect(csv).toContain('interest_received,12345');
  await page
    .getByRole('combobox', { name: 'Tax year', exact: true })
    .selectOption(prior);
  await expect(
    page.getByRole('heading', { name: `Tax-year report ${prior}`, exact: true })
  ).toBeVisible();
  await expect(
    taxable.getByRole('row').filter({ hasText: name })
  ).toContainText('£22.22');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('report-light.png'),
    fullPage: true,
  });
  await page.getByTestId('theme-toggle').click();
  expect(
    await page.getByRole('link', { name: 'Download CSV' }).evaluate((el) => {
      const style = getComputedStyle(el);
      return style.color !== style.backgroundColor;
    })
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('report-dark.png'),
    fullPage: true,
  });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.sidebar')).toBeHidden();
  await expect(page.locator('.workspace-bar')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Download CSV' })).toBeHidden();
  await expect(taxable).toBeVisible();
  expect(
    await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  ).toBe('rgb(255, 255, 255)');
});
