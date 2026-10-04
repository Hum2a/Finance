import { expect, test, type Page } from '@playwright/test';
import { signIn } from './support/sign-in';

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });


async function pence(page: Page, selector: string): Promise<number> {
  const label = await page.locator(`${selector} span[aria-label]`).first().getAttribute('aria-label');
  return Math.round(Number(label!.replace(/[£,]/g, '')) * 100);
}

async function account(page: Page, providerId: string, name: string, type: string, balancePence: number) {
  const created = (await (
    await page.request.post('/api/accounts', {
      data: { providerId, name, type, isIsa: false, isaType: null, openedOn: '2020-01-01' },
    })
  ).json()) as { id: string };
  const saved = await page.request.post('/api/checkpoints', {
    data: { accountId: created.id, balancePence, recordedOn: today, note: null },
  });
  expect(saved.ok()).toBe(true);
}

test('a credit card balance lowers net worth while net savings stays the same', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop flow against the e2e API');
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'needs the e2e API');
  await signIn(page);
  const suffix = Date.now();
  const provider = (await (
    await page.request.post('/api/providers', { data: { name: `Net Worth Bank ${suffix}`, colour: '#3b82f6', notes: null } })
  ).json()) as { id: string };
  await account(page, provider.id, `Saver ${suffix}`, 'easy_access', 500_000);

  await page.goto('/dashboard');
  await expect(page.getByTestId('net-worth')).toBeVisible();
  await expect(page.getByTestId('net-worth-chart')).toBeVisible();
  await expect(page.getByTestId('net-worth')).toContainText('Everything you own');
  const savingsBefore = await pence(page, '.summary-primary strong');
  const worthBefore = await pence(page, '[data-testid="net-worth-total"]');

  // A pension and a loan change net worth only.
  await account(page, provider.id, `Pension ${suffix}`, 'pension_sipp', 2_000_000);
  await account(page, provider.id, `Loan ${suffix}`, 'loan', 300_000);
  const card = await page.request.post('/api/credit/cards', {
    data: {
      id: crypto.randomUUID(),
      card: {
        name: `Card ${suffix}`,
        issuer: 'Amex',
        creditLimitPence: 500_000,
        openedOn: '2026-01-01',
        openingRecordedOn: today,
        openingBalancePence: 125_000,
      },
    },
  });
  expect(card.ok()).toBe(true);

  await page.reload();
  await expect(page.getByTestId('net-worth')).toContainText('Everything you own');
  // Other specs add savings to the same user in parallel, which moves both totals equally.
  // The gap between net worth and net savings moves only by the pension, loan and card.
  const gap = async () => (await pence(page, '[data-testid="net-worth-total"]')) - (await pence(page, '.summary-primary strong'));
  await expect.poll(gap).toBe(worthBefore - savingsBefore + 2_000_000 - 300_000 - 125_000);
  await expect(page.getByTestId('allocation-category')).toContainText('Pensions');

  await page.getByTestId('nav-accounts').click();
  await page.getByTestId('group-toggle-category').click();
  await expect(page.getByTestId('group-liability')).toContainText('Liabilities');
});
