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
        body: JSON.stringify({
          user: { id: 'user-1', email: 'owner@example.com' },
        }),
      });
      return;
    }
    if (pathname === '/api/accounts/overview') {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(overview),
      });
      return;
    }
    if (pathname === '/api/providers') {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify([]),
      });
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

test('edits key details and deletes an account', async ({ page }) => {
  const rows = overview.accounts.map((item) => ({
    ...item,
    account: { ...item.account },
    provider: { ...item.provider },
  }));
  let removed = false;
  let patch: Record<string, unknown> | null = null;
  const ratePosts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/rates')) ratePosts.push(request.url());
  });
  await page.route('**/api/accounts/overview**', async (route) => {
    await route.fulfill({
      json: {
        asOf: overview.asOf,
        accounts: removed ? rows.filter((item) => item.account.id !== 'chase-saver') : rows,
      },
    });
  });
  await page.route('**/api/providers', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({ json: rows.map((item) => item.provider) });
  });
  await page.route('**/api/accounts/chase-saver', async (route) => {
    const method = route.request().method();
    if (method === 'PATCH') {
      patch = route.request().postDataJSON() as Record<string, unknown>;
      rows[0] = { ...rows[0]!, account: { ...rows[0]!.account, ...patch } };
      await route.fulfill({ json: rows[0]!.account });
      return;
    }
    if (method === 'DELETE') {
      removed = true;
      await route.fulfill({
        json: { ...rows[0]!.account, archivedAt: '2026-10-01T12:00:00.000Z' },
      });
      return;
    }
    await route.fallback();
  });

  await openSheet(page);
  await page.getByTestId('edit-account-chase-saver').click();
  const drawer = page.getByTestId('account-drawer');
  await expect(drawer.getByRole('heading', { name: 'Edit account' })).toBeVisible();
  await expect(drawer.getByTestId('bank-picker')).toContainText('Chase');
  await expect(drawer.getByLabel('Account', { exact: true })).toHaveValue('Saver');
  await drawer.getByLabel('Account', { exact: true }).fill('Everyday Saver');
  await drawer.getByLabel('Opened').fill('2024-06-01');
  await drawer.getByLabel('Type').selectOption('notice');
  await drawer.getByLabel('Notice days').fill('90');
  await page.getByTestId('delete-account').click();
  await page.getByRole('button', { name: 'Keep account', exact: true }).click();
  await drawer.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit Everyday Saver' })).toBeVisible();
  await expect(page.getByText('Account updated.')).toBeVisible();
  expect(ratePosts).toEqual([]);
  expect(patch).toMatchObject({
    providerId: 'chase',
    name: 'Everyday Saver',
    type: 'notice',
    noticeDays: 90,
    openedOn: '2024-06-01',
    isIsa: false,
    isaType: null,
    monthlyLimitPence: null,
    depositDay: null,
    maturesOn: null,
    notes: null,
  });
  expect(patch).not.toHaveProperty('status');
  expect(patch).not.toHaveProperty('sortOrder');

  await page.getByTestId('edit-account-chase-saver').click();
  await expect(page.getByTestId('delete-account')).toBeVisible();
  await page.getByTestId('delete-account').click();
  await expect(page.getByText('Delete Everyday Saver?')).toBeVisible();
  await page.getByRole('button', { name: 'Keep account', exact: true }).click();
  await expect(page.getByTestId('confirm-delete-account')).toHaveCount(0);
  await page.getByTestId('delete-account').click();
  await page.getByTestId('confirm-delete-account').click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByTestId('edit-account-chase-saver')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit Cash ISA' })).toBeVisible();
  await expect(page.getByTestId('footer-total')).toHaveText('Total £1,250.00');
  await expect(page.getByText('Account removed from your sheet.')).toBeVisible();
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

test('search and filters find accounts while keeping portfolio totals', async ({ page }) => {
  await openSheet(page);
  await page.getByLabel('Search accounts', { exact: true }).fill('trading');
  await expect(page.getByText('1 of 3 accounts')).toBeVisible();
  await expect(page.getByTestId('footer-total')).toHaveText('Total £1,750.00');
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await page.getByRole('button', { name: 'ISAs', exact: true }).click();
  await expect(page.getByText('1 of 3 accounts')).toBeVisible();
  await page.getByRole('button', { name: 'Needs update', exact: true }).click();
  await expect(page.getByTestId('stale-chase-saver')).toBeVisible();
  await page.getByLabel('Search accounts', { exact: true }).fill('nothing matches');
  await expect(page.getByText('No matching accounts')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await expect(page.getByText('3 of 3 accounts')).toBeVisible();
});

test('theme persists and quick jump supports keyboard navigation', async ({ page }) => {
  await openSheet(page);
  const theme = await page.locator('html').getAttribute('data-theme');
  await page.getByTestId('theme-toggle').click();
  const nextTheme = theme === 'light' ? 'dark' : 'light';
  await expect(page.locator('html')).toHaveAttribute('data-theme', nextTheme);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', nextTheme);
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('quick-jump')).toBeVisible();
  await page.getByRole('textbox', { name: 'Search commands' }).fill('accounts');
  await page.getByRole('button', { name: 'Accounts', exact: true }).click();
  await expect(page.getByTestId('quick-jump')).toHaveCount(0);
  await expect(page.getByTestId('nav-accounts')).toHaveAttribute('aria-current', 'page');
});

test('desktop can switch to cards and drawer traps focus and closes with escape', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop view switch');
  await openSheet(page);
  await page.getByRole('button', { name: 'Card view', exact: true }).click();
  await expect(page.getByTestId('account-cards')).toBeVisible();
  await page.getByRole('button', { name: 'Table view', exact: true }).click();
  await expect(page.getByTestId('account-grid')).toBeVisible();
  await page.getByTestId('add-account').click();
  await expect(page.getByTestId('account-drawer')).toBeVisible();
  await page.keyboard.press('Shift+Tab');
  await expect(
    page.getByTestId('account-drawer').getByRole('button', { name: 'Add account', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('account-drawer')).toHaveCount(0);
  await expect(page.getByTestId('add-account')).toBeFocused();
});

test('reduced motion retains complete money values and mobile layout fits', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openSheet(page);
  await expect(page.getByLabel('Savings summary').locator('[aria-label="£1,750.00"]')).toHaveText(
    '£1,750.00',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByTestId('sheet')).toHaveCSS('opacity', '1');
  await page.screenshot({
    path: testInfo.outputPath('accounts.png'),
    fullPage: true,
  });
});

test('sign out clears the workspace and returns to sign in', async ({ page }) => {
  await page.route('**/api/auth/sign-out', (route) =>
    route.fulfill({ contentType: 'application/json', body: '{}' }),
  );
  await openSheet(page);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByTestId('login-email')).toBeVisible();
  await expect(page.getByTestId('sheet')).toHaveCount(0);
});

test('changing to reduced motion immediately shows exact totals', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openSheet(page);
  await expect(
    page.getByLabel('Savings summary').locator('[aria-label="£1,750.00"]'),
  ).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.getByLabel('Savings summary').locator('[aria-label="£1,750.00"]')).toHaveText(
    '£1,750.00',
    { timeout: 500 },
  );
});

test('bank picker searches aliases, loads local logos, and retains keyboard focus', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openSheet(page);
  await page.getByTestId('theme-toggle').click();
  await page.getByTestId('add-account').click();
  const picker = page.getByTestId('bank-picker');
  await picker.click();
  const search = page.getByRole('combobox', { name: 'Search banks' });
  await expect(search).toBeFocused();
  await search.fill('Chase UK');
  const chase = page.getByRole('option', { name: 'Chase', exact: true });
  await expect(chase).toBeVisible();
  await expect(chase.locator('img')).toHaveAttribute('src', '/banks/chase.png');
  await expect.poll(() => chase.locator('img').evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await search.press('Enter');
  await expect(picker).toContainText('Chase');
  await expect(picker).toBeFocused();
  await expect(page.getByLabel('Provider name', { exact: true })).toHaveCount(0);
  await picker.click();
  await expect(page.getByRole('option', { name: 'Chase', exact: true })).toBeVisible();
  const bounds = await page.locator('.bank-picker-popover').boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: testInfo.outputPath('bank-picker.png') });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('account-drawer')).toBeVisible();
  await expect(picker).toBeFocused();
  await picker.click();
  await page.getByRole('combobox', { name: 'Search banks' }).fill('My missing bank');
  await expect(page.getByText('No bank found. You can add your own below.')).toBeVisible();
  await page.getByRole('button', { name: 'Add another provider' }).click();
  await expect(page.getByLabel('Provider name', { exact: true })).toBeVisible();
});

test('choosing a bank fills its brand and avoids duplicate providers after a failed save', async ({ page }) => {
  const providerBodies: Record<string, unknown>[] = [];
  const accountBodies: Record<string, unknown>[] = [];
  await page.route('**/api/providers', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    providerBodies.push(body);
    await route.fulfill({ json: { ...overview.accounts[0]!.provider, ...body, id: 'new-bank' } });
  });
  await page.route('**/api/accounts', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    accountBodies.push(body);
    if (accountBodies.length === 1) return route.fulfill({ status: 500, json: { error: 'Please try again' } });
    await route.fulfill({ json: { ...overview.accounts[0]!.account, ...body, id: 'new-account' } });
  });
  await openSheet(page);
  await page.getByTestId('add-account').click();
  await page.getByTestId('bank-picker').click();
  await page.getByRole('combobox', { name: 'Search banks' }).fill('Chase');
  await page.getByRole('option', { name: 'Chase', exact: true }).click();
  await page.getByLabel('Account', { exact: true }).fill('My saver');
  await page.getByTestId('account-drawer').getByRole('button', { name: 'Add account', exact: true }).click();
  await expect(page.getByText('Please try again', { exact: true })).toBeVisible();
  await page.getByTestId('account-drawer').getByRole('button', { name: 'Add account', exact: true }).click();
  await expect(page.getByTestId('account-drawer')).toHaveCount(0);
  expect(providerBodies).toEqual([{ name: 'Chase', colour: '#117ACA', notes: null }]);
  expect(accountBodies).toHaveLength(2);
  expect(accountBodies[1]).toMatchObject({ providerId: 'new-bank', name: 'My saver' });
});

test('saved bank aliases appear once and are reused for new accounts', async ({ page }) => {
  let providerPosts = 0;
  let submitted: unknown;
  await page.route('**/api/providers', async (route) => {
    if (route.request().method() === 'POST') providerPosts++;
    await route.fulfill({ json: [{ ...overview.accounts[2]!.provider, name: 'Nationwide Building Society' }] });
  });
  await page.route('**/api/accounts', async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({ json: { ...overview.accounts[0]!.account, ...(submitted as object), id: 'saved-account' } });
  });
  await openSheet(page);
  await page.getByTestId('add-account').click();
  await page.getByTestId('bank-picker').click();
  await page.getByRole('combobox', { name: 'Search banks' }).fill('Nationwide');
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await page.getByRole('option', { name: 'Nationwide Building Society' }).click();
  await expect(page.getByText('Using your saved provider')).toBeVisible();
  await page.getByLabel('Account', { exact: true }).fill('Second saver');
  await page.getByTestId('account-drawer').getByRole('button', { name: 'Add account', exact: true }).click();
  await expect(page.getByTestId('account-drawer')).toHaveCount(0);
  expect(providerPosts).toBe(0);
  expect(submitted).toMatchObject({ providerId: 'nationwide', name: 'Second saver' });
});

test('bank selection waits for saved providers to load', async ({ page }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/api/providers', async (route) => { await held; await route.fulfill({ json: [] }); });
  await openSheet(page);
  await page.getByTestId('add-account').click();
  await expect(page.getByTestId('bank-picker')).toBeDisabled();
  await expect(page.getByText('Loading your saved providers…')).toBeVisible();
  release();
  await expect(page.getByTestId('bank-picker')).toBeEnabled();
});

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
      isaType: isIsa ? input.isaType ?? 'cash' : null,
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
