import { expect, test } from '@playwright/test';

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const thisMonth = today.slice(0, 7);

// The page renders the API's report; the maths is covered by Vitest.
const report = {
  from: '2025-01-01',
  to: today,
  accounts: [
    {
      accountId: 'chase-saver',
      name: 'Saver',
      providerId: 'chase',
      providerName: 'Chase',
      type: 'easy_access',
      months: [{ key: thisMonth, actualPence: 4_000, expectedPence: 4_100 }],
      taxYears: [],
      actualPence: 12_000,
      trackedFrom: '2025-01-01',
      trackedActualPence: 12_000,
      expectedPence: 12_300,
      differencePence: -300,
      shortfall: false,
      interestPayment: 'monthly',
      accruedNotPaidPence: 0,
      accruedSince: null,
    },
    {
      accountId: 'atom-isa',
      name: 'Instant ISA',
      providerId: 'atom',
      providerName: 'Atom',
      type: 'cash_isa',
      months: [{ key: thisMonth, actualPence: 500, expectedPence: 2_000 }],
      taxYears: [],
      actualPence: 500,
      trackedFrom: '2025-06-01',
      trackedActualPence: 500,
      expectedPence: 2_000,
      differencePence: -1_500,
      shortfall: true,
      interestPayment: 'monthly',
      accruedNotPaidPence: 0,
      accruedSince: null,
    },
    {
      accountId: 'paragon-bond',
      name: 'One Year Bond',
      providerId: 'paragon',
      providerName: 'Paragon',
      type: 'fixed_term',
      months: [],
      taxYears: [],
      actualPence: 0,
      trackedFrom: '2026-01-10',
      trackedActualPence: 0,
      expectedPence: 31_500,
      differencePence: -31_500,
      shortfall: true,
      interestPayment: 'maturity',
      accruedNotPaidPence: 31_500,
      accruedSince: '2026-01-10',
    },
  ],
  providerMonths: [
    {
      month: thisMonth,
      providers: [
        { providerId: 'atom', providerName: 'Atom', colour: '#a855f7', actualPence: 500 },
        { providerId: 'chase', providerName: 'Chase', colour: '#3b82f6', actualPence: 4_000 },
      ],
    },
  ],
  headline: { thisTaxYearPence: 8_500, last12MonthsPence: 12_500, allTimePence: 12_500 },
  accruedNotPaidPence: 31_500,
};

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/api/me') return json({ user: { id: 'user-1', email: 'owner@example.com' } });
    if (pathname === '/api/interest') return json(report);
    return json({ error: 'Not mocked' }, 404);
  });
});

test('interest page shows headline totals, the monthly chart, gaps, and accrued interest', async ({ page }) => {
  await page.goto('/interest');
  await expect(page.getByTestId('interest-tax-year')).toHaveText('£85.00');
  await expect(page.getByTestId('interest-12-months')).toHaveText('£125.00');
  await expect(page.getByTestId('interest-all-time')).toHaveText('£125.00');
  await expect(page.getByTestId('interest-accrued')).toHaveText('£315.00');
  await expect(page.getByTestId('interest-chart')).toContainText('Chase');
  await expect(page.getByTestId('interest-row-atom-isa')).toHaveAttribute('data-shortfall', 'true');
  await expect(page.getByTestId('interest-row-chase-saver')).toHaveAttribute('data-shortfall', 'false');
  await expect(page.getByTestId('interest-row-chase-saver')).toContainText('-£3.00');
  await expect(page.getByTestId('interest-accrued-list')).toContainText('Paragon One Year Bond');
  await expect(page.getByTestId('nav-interest')).toHaveAttribute('aria-current', 'page');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByTestId('theme-toggle').click();
  await expect(page.getByTestId('interest-table')).toBeVisible();
});
