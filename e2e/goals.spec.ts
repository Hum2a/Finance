import { expect, test } from '@playwright/test';

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const goals: Record<string, unknown>[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/api/me') return json({ user: { id: 'user-1', email: 'owner@example.com' } });
    if (pathname === '/api/accounts/overview') return json(overview());
    if (pathname === '/api/rates' || pathname === '/api/contributions') return json([]);
    if (pathname === '/api/forecast/settings') return json({ monthlyPence: 0, monthlyAccountId: null, destinations: {} });
    if (pathname === '/api/isa/allowance')
      return json({
        taxYear: '2026/27',
        byType: { cash: 0, stocks_shares: 0, lifetime: 0, innovative_finance: 0 },
        overall: { usedPence: 0, limitPence: 2_000_000, remainingPence: 2_000_000 },
        lifetime: { usedPence: 0, limitPence: 400_000, remainingPence: 400_000 },
        lifetimeSubscriptionRoomPence: 400_000,
      });
    if (pathname === '/api/goals' && request.method() === 'GET') return json(goals);
    if (pathname === '/api/goals' && request.method() === 'POST') {
      const goal = {
        id: `goal-${goals.length + 1}`,
        userId: 'user-1',
        createdAt: '2026-10-02T08:00:00.000Z',
        archivedAt: null,
        ...(request.postDataJSON() as Record<string, unknown>),
      };
      goals.push(goal);
      return json(goal, 201);
    }
    return json({ error: 'Not mocked' }, 404);
  });
});

test('create a goal linked to two accounts and see progress and the monthly amount needed', async ({ page }) => {
  await page.goto('/goals');
  await expect(page.getByText('No goals yet')).toBeVisible();
  await page.getByTestId('add-goal').click();
  const dialog = page.getByTestId('goal-dialog');
  await dialog.getByTestId('goal-name').fill('House deposit');
  await dialog.getByTestId('goal-target').fill('20,000');
  await dialog.getByTestId('goal-date').fill(nextYear);
  await dialog.getByTestId('goal-account-chase').check();
  await dialog.getByTestId('goal-account-atom').check();
  await dialog.getByTestId('goal-save').click();
  await expect(dialog).toHaveCount(0);

  const card = page.getByTestId('goal-goal-1');
  await expect(card).toContainText('House deposit');
  // £5,000 + £5,000 linked, at 0%: £10,000 short over 12 months.
  await expect(page.getByTestId('goal-current-goal-1')).toHaveText('£10,000.00');
  await expect(page.getByTestId('goal-monthly-goal-1')).toHaveText('£833.34');
  await expect(page.getByTestId('goal-status-goal-1')).toContainText('Behind');
  await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
  await expect(card).toContainText('Chase Saver, Atom Instant');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the goal date opens a calendar and stores the chosen day', async ({ page }) => {
  await page.goto('/goals');
  await page.getByTestId('add-goal').click();
  const dialog = page.getByTestId('goal-dialog');
  const field = dialog.getByTestId('goal-date');
  await dialog.getByTestId('date-field-open').click();
  const calendar = page.getByRole('dialog', { name: 'Choose a date' });
  await expect(calendar).toBeVisible();
  await calendar.getByLabel('Month', { exact: true }).selectOption('6');
  await calendar.getByLabel('Year', { exact: true }).selectOption('2027');
  const day = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2027, 5, 15)));
  await calendar.getByRole('gridcell', { name: day }).click();
  await expect(calendar).toBeHidden();
  await expect(field).toHaveValue('2027-06-15');
  await expect(dialog.locator('.date-field-face')).toHaveText('15 Jun 2027');
});

test('the dashboard forecast lists its assumptions and switches horizon', async ({ page }) => {
  await page.route('**/api/balances/history**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ from: today, to: today, accountId: null, account: null, total: [], byType: {} }),
    }),
  );
  await page.goto('/dashboard');
  await expect(page.getByTestId('forecast-total')).toHaveText('£10,000.00');
  await page.getByTestId('forecast-horizon-24').click();
  await expect(page.getByTestId('forecast-horizon-24')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('forecast-assumptions').locator('summary').click();
  await expect(page.getByTestId('forecast-assumptions')).toContainText('Rates stay as recorded today');
});

function overview() {
  return {
    asOf: today,
    accounts: [
      row('chase', 'Chase', 'Saver', 500_000),
      row('atom', 'Atom', 'Instant', 500_000),
    ],
  };
}

function row(id: string, providerName: string, name: string, balance: number) {
  return {
    account: {
      id,
      userId: 'user-1',
      providerId: `${id}-provider`,
      name,
      type: 'easy_access',
      isIsa: false,
      isaType: null,
      isFlexibleIsa: false,
      openedOn: '2024-01-01',
      maturesOn: null,
      noticeDays: null,
      monthlyLimitPence: null,
      depositDay: null,
      status: 'active',
      source: 'manual',
      externalId: null,
      sortOrder: 0,
      notes: null,
      createdAt: '2026-01-15T12:00:00.000Z',
      archivedAt: null,
    },
    provider: { id: `${id}-provider`, userId: 'user-1', name: providerName, colour: '#3b82f6', notes: null, archivedAt: null },
    latestBalancePence: balance,
    latestRecordedOn: today,
    previousBalancePence: null,
    previousRecordedOn: null,
    deltaPence: null,
    aerBps: null,
    daysToMaturity: null,
    regularSaverDeposit: null,
  };
}
