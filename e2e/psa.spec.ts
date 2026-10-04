import { expect, test } from '@playwright/test';

test('saves the higher band and displays the seeded PSA excess in both themes', async ({
  page,
}, testInfo) => {
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'needs the local API');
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
  const provider = await (
    await page.request.post('/api/providers', {
      data: {
        name: `PSA bank ${testInfo.project.name} ${crypto
          .randomUUID()
          .slice(0, 8)}`,
        colour: '#22c55e',
        notes: null,
      },
    })
  ).json();
  const account = await (
    await page.request.post('/api/accounts', {
      data: {
        providerId: provider.id,
        name: `Interest saver ${testInfo.project.name}`,
        type: 'easy_access',
        isIsa: false,
        isaType: null,
        openedOn: '2026-04-06',
        interestPayment: 'annually',
      },
    })
  ).json();
  const { asOf } = await (await page.request.get('/api/activity')).json();
  const yearStart =
    Number(asOf.slice(0, 4)) - (asOf.slice(5) < '04-06' ? 1 : 0);
  const taxYear = `${yearStart}/${String((yearStart + 1) % 100).padStart(
    2,
    '0'
  )}`;
  const saved = await page.request.post('/api/contributions/bulk', {
    data: {
      entries: [
        {
          id: crypto.randomUUID(),
          entry: {
            accountId: account.id,
            amountPence: 60_000,
            kind: 'interest',
            contributedOn: asOf,
            taxYear,
            isIsaSubscription: false,
            isaTreatment: 'none',
            isPlanned: false,
            affectsBalance: false,
            note: 'PSA browser scenario',
          },
        },
      ],
    },
  });
  expect(saved.status()).toBe(201);
  await page.getByTestId('nav-settings').click();
  const settings = page.getByTestId('tax-settings');
  await settings.getByLabel('Savings tax band').selectOption('higher');
  await settings.getByLabel('Other annual taxable income').fill('60000');
  await settings
    .getByRole('button', { name: 'Save savings tax settings' })
    .click();
  await expect(settings.getByRole('status')).toHaveText(
    'Savings tax settings saved.'
  );
  await page.reload();
  await expect(settings.getByLabel('Savings tax band')).toHaveValue('higher');
  await page.getByTestId('nav-dashboard').click();
  const panel = page.getByTestId('psa-panel');
  await expect(panel).toHaveAttribute('data-tone', 'warning');
  await expect(panel).toContainText('Higher rate · PSA £500.00');
  await expect(page.getByTestId('psa-warning')).toContainText(
    'Projected over by'
  );
  await expect(panel).toContainText(account.name);
  await panel.getByText('Projection assumptions', { exact: true }).click();
  await expect(panel).toContainText('Only interest paid or credited');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('psa-light.png'),
    fullPage: true,
  });
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({
    path: testInfo.outputPath('psa-dark.png'),
    fullPage: true,
  });
  // Exercise the account drawer's real save path for payment timing.
  await page.getByTestId('nav-accounts').click();
  await page.getByTestId(`edit-account-${account.id}`).click();
  await expect(page.getByTestId('taxable-interest-note')).toBeVisible();
  await expect(page.getByLabel('Interest payment')).toHaveValue('annually');
  await page.getByLabel('Interest payment').selectOption('monthly');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByTestId('account-drawer')).toHaveCount(0);
  const updated = await (await page.request.get('/api/accounts')).json();
  expect(
    updated.find((item: { id: string }) => item.id === account.id)
      .interestPayment
  ).toBe('monthly');
});
