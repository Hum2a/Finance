import { expect, test, type Page } from '@playwright/test';

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

type Rate = { id: string; userId: string; kind: string; rateBps: number; effectiveFrom: string };

async function mockApi(page: Page, options: { refresh?: 'failed' } = {}) {
  const referenceRates: Rate[] = [];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/api/me') return json({ user: { id: 'user-1', email: 'owner@example.com' } });
    if (pathname === '/api/accounts/overview') return json(overview());
    if (pathname === '/api/reference-rates' && request.method() === 'GET') return json(referenceRates);
    if (pathname === '/api/reference-rates' && request.method() === 'POST') {
      const body = request.postDataJSON() as Omit<Rate, 'id' | 'userId'>;
      const existing = referenceRates.findIndex(
        (rate) => rate.kind === body.kind && rate.effectiveFrom === body.effectiveFrom,
      );
      const saved = { id: `rate-${referenceRates.length + 1}`, userId: 'user-1', ...body };
      if (existing >= 0) referenceRates[existing] = saved;
      else referenceRates.push(saved);
      return json(saved, 201);
    }
    if (pathname === '/api/reference-rates/refresh') {
      if (options.refresh === 'failed') return json({ status: 'failed', rate: null });
      const saved = { id: 'boe', userId: 'user-1', kind: 'boe_base', rateBps: 375, effectiveFrom: '2026-08-07' };
      referenceRates.push(saved);
      return json({ status: 'updated', rate: saved });
    }
    if (pathname === '/api/balances/history')
      return json({ from: today, to: today, accountId: null, account: null, total: [], byType: {} });
    if (pathname === '/api/isa/allowance')
      return json({
        taxYear: '2026/27',
        byType: { cash: 0, stocks_shares: 0, lifetime: 0, innovative_finance: 0 },
        overall: { usedPence: 0, limitPence: 2_000_000, remainingPence: 2_000_000 },
        lifetime: { usedPence: 0, limitPence: 400_000, remainingPence: 400_000 },
        lifetimeSubscriptionRoomPence: 400_000,
      });
    if (pathname === '/api/rates' || pathname === '/api/contributions') return json([]);
    return json({ error: 'Not mocked' }, 404);
  });
}

test('set the base rate and a benchmark, then see the rate health panel update', async ({ page }) => {
  await mockApi(page);
  await page.goto('/dashboard');
  await expect(page.getByTestId('rate-health')).toBeVisible();
  // £5,000 at 1.00% and £10,000 at 4.30%: (5,000 × 100 + 10,000 × 430) / 15,000 = 3.20%.
  // The empty shares ISA has no rate and is left out.
  await expect(page.getByTestId('rate-health-blended')).toContainText('3.20%');
  await expect(page.getByTestId('rate-health-empty')).toContainText('Settings');

  await page.goto('/settings');
  await page.getByTestId('base-rate-refresh').click();
  await expect(page.getByTestId('base-rate-current')).toContainText('3.75%');

  await page.getByTestId('benchmark-benchmark_easy_access-input').fill('4.50');
  await page.getByTestId('benchmark-benchmark_easy_access-save').click();
  await expect(page.getByTestId('benchmark-checked-benchmark_easy_access')).toContainText('4.50% · checked today');

  await page.getByTestId('nav-dashboard').click();
  await expect(page.getByTestId('rate-health-base')).toContainText('3.75%');
  // Cash blended 3.20% minus base 3.75%
  await expect(page.getByTestId('rate-health-spread')).toContainText('−0.55 pts');
  // £5,000 × (4.50% − 1.00%) = £175.00 a year. The fixed term is locked until maturity.
  await expect(page.getByTestId('rate-health-cost')).toContainText('£175.00');
  const wins = page.getByTestId('rate-health-wins');
  await expect(wins).toContainText('Chase Saver');
  await expect(wins).toContainText('£175.00/yr');
  await expect(wins).not.toContainText('Bond');
});

test('a blocked base-rate fetch keeps the page usable and allows manual entry', async ({ page }) => {
  await mockApi(page, { refresh: 'failed' });
  await page.goto('/settings');
  await page.getByTestId('base-rate-refresh').click();
  await expect(page.getByRole('status').filter({ hasText: 'could not be reached' })).toBeVisible();
  await page.getByTestId('base-rate-input').fill('3.75');
  await page.getByTestId('base-rate-save').click();
  await expect(page.getByTestId('base-rate-current')).toContainText('3.75%');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the accounts sheet shows spread over base rate as an optional column', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the table view is desktop only');
  await mockApi(page);
  await page.goto('/settings');
  await page.getByTestId('base-rate-input').fill('3.75');
  await page.getByTestId('base-rate-save').click();
  await expect(page.getByTestId('base-rate-current')).toContainText('3.75%');
  await page.getByTestId('nav-accounts').click();
  await expect(page.getByTestId('account-grid')).toBeVisible();
  await expect(page.getByTestId('spread-chase-saver')).toHaveCount(0);
  await page.getByTestId('spread-toggle').click();
  await expect(page.getByTestId('spread-chase-saver')).toHaveText('−2.75 pts');
  await expect(page.getByTestId('spread-paragon-bond')).toHaveText('+0.55 pts');
});

function overview() {
  return {
    asOf: today,
    accounts: [
      row({ id: 'chase-saver', providerName: 'Chase', name: 'Saver', type: 'easy_access', balance: 500_000, aerBps: 100 }),
      row({
        id: 'paragon-bond',
        providerName: 'Paragon',
        name: 'One Year Bond',
        type: 'fixed_term',
        balance: 1_000_000,
        aerBps: 430,
        maturesOn: '2099-01-01',
      }),
      row({
        id: 'vanguard-isa',
        providerName: 'Vanguard',
        name: 'Shares ISA',
        type: 'stocks_shares_isa',
        balance: 0,
        aerBps: null,
      }),
    ],
  };
}

function row(input: {
  id: string;
  providerName: string;
  name: string;
  type: string;
  balance: number;
  aerBps: number | null;
  maturesOn?: string;
}) {
  const isIsa = input.type.endsWith('_isa');
  return {
    account: {
      id: input.id,
      userId: 'user-1',
      providerId: `${input.id}-provider`,
      name: input.name,
      type: input.type,
      isIsa,
      isaType: input.type === 'stocks_shares_isa' ? 'stocks_shares' : isIsa ? 'cash' : null,
      isFlexibleIsa: false,
      openedOn: '2024-01-01',
      maturesOn: input.maturesOn ?? null,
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
    provider: {
      id: `${input.id}-provider`,
      userId: 'user-1',
      name: input.providerName,
      colour: '#3b82f6',
      notes: null,
      archivedAt: null,
    },
    latestBalancePence: input.balance,
    latestRecordedOn: today,
    previousBalancePence: null,
    previousRecordedOn: null,
    deltaPence: null,
    aerBps: input.aerBps,
    daysToMaturity: null,
    regularSaverDeposit: null,
  };
}

test('a manual CPI figure shows real rates on the dashboard and in the sheet', async ({ page }, testInfo) => {
  await mockApi(page);
  await page.goto('/settings');
  await page.getByTestId('cpi-input').fill('3.1');
  await page.getByTestId('cpi-month').fill(today.slice(0, 7));
  await page.getByTestId('cpi-save').click();
  await expect(page.getByTestId('cpi-current')).toContainText('CPI 3.1%');

  await page.getByTestId('nav-dashboard').click();
  await expect(page.getByTestId('rate-health-cpi')).toContainText('3.1%');
  // Cash blended 3.20% after 3.1% CPI: (1.032 / 1.031) − 1 = 0.10%
  await expect(page.getByTestId('rate-health-real')).toContainText('+0.10%');

  if (testInfo.project.name !== 'desktop') return;
  await page.getByTestId('nav-accounts').click();
  await page.getByTestId('real-toggle').click();
  // (1.01 / 1.031) − 1 = −2.04%; (1.043 / 1.031) − 1 = +1.16%
  await expect(page.getByTestId('real-chase-saver')).toHaveText('−2.04%');
  await expect(page.getByTestId('real-paragon-bond')).toHaveText('+1.16%');
});
