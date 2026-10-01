import { expect, test, type Page } from '@playwright/test';

const overview = {
  asOf: '2026-10-01',
  accounts: [
    row({
      id: 'chase-saver',
      providerId: 'chase',
      providerName: 'Chase',
      colour: '#3b82f6',
      name: 'Saver',
      type: 'easy_access',
      balance: 50_000,
      recordedOn: '2026-09-01',
      aerBps: 410,
      sortOrder: 0,
    }),
    row({
      id: 't212-isa',
      providerId: 't212',
      providerName: 'Trading 212',
      colour: '#22c55e',
      name: 'Cash ISA',
      type: 'cash_isa',
      isIsa: true,
      isaType: 'cash',
      balance: 100_000,
      recordedOn: '2026-10-01',
      aerBps: 475,
      sortOrder: 1,
    }),
    row({
      id: 'nationwide-flex',
      providerId: 'nationwide',
      providerName: 'Nationwide',
      colour: '#eab308',
      name: 'Flex Regular Saver',
      type: 'regular_saver',
      balance: 25_000,
      recordedOn: '2026-10-01',
      aerBps: 650,
      sortOrder: 0,
      monthlyLimitPence: 25_000,
      depositDay: 1,
      regularSaverDeposit: 'not_yet',
    }),
  ],
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/api/me') {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ user: { id: 'user-1', email: 'owner@example.com' } }),
      });
      return;
    }
    if (pathname === '/api/accounts/overview') {
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(overview) });
      return;
    }
    if (pathname === '/api/providers') {
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify([]) });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Not mocked' }),
    });
  });
});

test('desktop grid edits a balance and shows stale accounts', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop grid');
  await page.goto('/');
  await expect(page.getByTestId('account-grid')).toBeVisible();
  await expect(page.getByTestId('account-cards')).toHaveCount(0);
  await expect(page.getByTestId('stale-chase-saver')).toBeVisible();
  await expect(page.getByTestId('stale-t212-isa')).toHaveCount(0);
  await expect(page.getByTestId('balance-date')).toHaveValue('2026-10-01');
  await expect(page.getByTestId('footer-total')).toHaveText('Total £1,750.00');
  await expect(page.getByTestId('footer-isa')).toHaveText('ISAs £1,000.00');
  await expect(page.getByTestId('footer-regular')).toHaveText('Regular savers £250.00');

  const cell = page.getByTestId('balance-cell-chase-saver');
  await cell.click();
  await cell.press('ArrowLeft');
  await expect(page.locator('[data-cell="chase-saver:4"]')).toBeFocused();
  await page.locator('[data-cell="chase-saver:4"]').press('ArrowLeft');
  await expect(page.getByTestId('aer-cell-chase-saver')).toBeFocused();
  await cell.click();
  await cell.press('Enter');
  await expect(cell).toBeEditable();
  await cell.fill('1,234.56');
  await cell.press('Enter');

  await expect(page.getByTestId('save-changes')).toHaveText('Save 1 change');
  await expect(page.locator('td.edited')).toBeVisible();
  await expect(page.getByTestId('footer-total')).toHaveText('Total £2,484.56');
  await expect(page.getByTestId('footer-change')).toHaveText('Change +£734.56');

  await page.getByTestId('group-toggle-type').click();
  await expect(page.getByTestId('group-easy_access')).toBeVisible();
  await expect(page.getByTestId('group-cash_isa')).toBeVisible();
});

test('mobile cards take a quick balance', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile cards');
  await page.goto('/');
  await expect(page.getByTestId('account-cards')).toBeVisible();
  await expect(page.getByTestId('account-grid')).toHaveCount(0);
  await expect(page.getByTestId('stale-chase-saver')).toBeVisible();
  const input = page.getByTestId('balance-input-chase-saver');
  await input.fill('£99');
  await input.press('Enter');
  await expect(page.getByTestId('save-changes')).toHaveText('Save 1 change');
  await expect(input).toHaveValue('£99.00');
});

test('add account drawer adapts to the type', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop drawer');
  await openSheet(page);
  await page.getByTestId('add-account').click();
  const drawer = page.getByTestId('account-drawer');
  await expect(drawer).toBeVisible();
  await drawer.getByLabel('Type').selectOption('regular_saver');
  await expect(drawer.getByLabel('Monthly limit')).toBeVisible();
  await expect(drawer.getByLabel('Deposit day')).toBeVisible();
  await expect(drawer.getByLabel('Matures')).toBeVisible();
  await drawer.getByLabel('Type').selectOption('cash_isa');
  await expect(drawer.getByText('ISA type: Cash')).toBeVisible();
  await expect(drawer.getByLabel('Flexible')).toBeVisible();
  await expect(drawer.getByLabel('Monthly limit')).toHaveCount(0);
});

async function openSheet(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('sheet')).toBeVisible();
}

function row(input: {
  id: string;
  providerId: string;
  providerName: string;
  colour: string;
  name: string;
  type: string;
  balance: number;
  recordedOn: string;
  aerBps: number;
  sortOrder: number;
  isIsa?: boolean;
  isaType?: string | null;
  monthlyLimitPence?: number | null;
  depositDay?: number | null;
  regularSaverDeposit?: string | null;
}) {
  const isIsa = input.isIsa ?? input.type.endsWith('_isa');
  return {
    account: {
      id: input.id,
      userId: 'user-1',
      providerId: input.providerId,
      name: input.name,
      type: input.type,
      isIsa,
      isaType: isIsa ? (input.isaType ?? 'cash') : null,
      isFlexibleIsa: false,
      openedOn: '2024-01-01',
      maturesOn: null,
      noticeDays: null,
      monthlyLimitPence: input.monthlyLimitPence ?? null,
      depositDay: input.depositDay ?? null,
      status: 'active',
      source: 'manual',
      externalId: null,
      sortOrder: input.sortOrder,
      notes: null,
      createdAt: '2026-01-15T12:00:00.000Z',
      archivedAt: null,
    },
    provider: {
      id: input.providerId,
      userId: 'user-1',
      name: input.providerName,
      colour: input.colour,
      notes: null,
      archivedAt: null,
    },
    latestBalancePence: input.balance,
    latestRecordedOn: input.recordedOn,
    previousBalancePence: null,
    previousRecordedOn: null,
    deltaPence: null,
    aerBps: input.aerBps,
    daysToMaturity: null,
    regularSaverDeposit: input.regularSaverDeposit ?? null,
  };
}
