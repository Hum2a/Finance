import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/sign-in';

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

function daysAgo(days: number): string {
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}


async function totalPence(page: Page): Promise<number> {
  const label = await page.locator('.summary-primary strong > span[aria-label]').getAttribute('aria-label');
  return Math.round(Number(label!.replace(/[£,]/g, '')) * 100);
}

test('mature a fixed term and roll it into a new easy-access account', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop flow against the e2e API');
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'needs the e2e API');
  await signIn(page);
  const suffix = Date.now();
  const provider = (await (
    await page.request.post('/api/providers', { data: { name: `Rollover Bank ${suffix}`, colour: '#3b82f6', notes: null } })
  ).json()) as { id: string };
  const bondName = `Bond ${suffix}`;
  const bond = (await (
    await page.request.post('/api/accounts', {
      data: {
        providerId: provider.id,
        name: bondName,
        type: 'fixed_term',
        isIsa: false,
        isaType: null,
        openedOn: daysAgo(400),
        maturesOn: daysAgo(3),
      },
    })
  ).json()) as { id: string };
  const checkpoint = await page.request.post('/api/checkpoints', {
    data: { accountId: bond.id, balancePence: 1_000_000, recordedOn: daysAgo(400), note: null },
  });
  expect(checkpoint.ok()).toBe(true);

  await page.reload();
  await expect(page.getByTestId('rollover-banner')).toBeVisible();
  const before = await totalPence(page);

  await page.getByTestId(`rollover-${bond.id}`).click();
  const dialog = page.getByTestId('rollover-dialog');
  await dialog.getByTestId('rollover-final').fill('10,450.00');
  await dialog.getByTestId('rollover-destination').selectOption({ label: 'Open a new account…' });
  const newName = `Easy ${suffix}`;
  await dialog.getByTestId('rollover-new-name').fill(newName);
  await dialog.getByTestId('rollover-new-aer').fill('4.10');
  await dialog.getByTestId('rollover-confirm').click();
  await expect(dialog).toHaveCount(0);

  // The bond leaves the sheet; the new account holds the final balance; the total rises by the interest.
  const grid = page.getByTestId('account-grid');
  await expect(grid.getByText(bondName)).toHaveCount(0);
  await expect(grid.getByText(newName)).toBeVisible();
  await expect.poll(() => totalPence(page)).toBe(before + 45_000);
  await expect(page.getByTestId(`rollover-${bond.id}`)).toHaveCount(0);

  await page.getByTestId('matured-toggle').click();
  await expect(grid.getByText(bondName)).toBeVisible();
  await page.getByTestId(`edit-account-${bond.id}`).click();
  await expect(page.getByTestId('account-lineage')).toContainText(`Rolled into Rollover Bank ${suffix} ${newName}`);
  await page.keyboard.press('Escape');

  const created = page.getByRole('button', { name: `Edit ${newName}` });
  await created.click();
  await expect(page.getByTestId('account-lineage')).toContainText(`Continues from Rollover Bank ${suffix} ${bondName}`);
});
