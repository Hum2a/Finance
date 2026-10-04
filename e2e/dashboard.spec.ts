import { expect, test } from '@playwright/test';

const overview = {
  asOf: '2026-10-06',
  accounts: [
    row({
      id: 'chase-saver',
      providerId: 'chase',
      providerName: 'Chase',
      colour: '#3b82f6',
      name: 'Saver',
      type: 'easy_access',
      balance: 50_000,
      aerBps: 100,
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
      aerBps: 700,
    }),
    row({
      id: 'nationwide-flex',
      providerId: 'nationwide',
      providerName: 'Nationwide',
      colour: '#eab308',
      name: 'Flex Regular Saver',
      type: 'regular_saver',
      balance: 25_000,
      aerBps: 650,
      monthlyLimitPence: 25_000,
      depositDay: 1,
      openedOn: '2026-01-01',
      maturesOn: '2026-11-15',
    }),
    row({
      id: 'paragon-bond',
      providerId: 'paragon',
      providerName: 'Paragon',
      colour: '#fb7185',
      name: 'One Year Bond',
      type: 'fixed_term',
      balance: 80_000,
      aerBps: 430,
      maturesOn: '2026-12-01',
    }),
  ],
};

const history = {
  from: '2026-07-09',
  to: '2026-10-06',
  accountId: null,
  account: null,
  total: [
    { date: '2026-10-05', balancePence: 175_000 },
    { date: '2026-10-06', balancePence: 255_000 },
  ],
  byType: {
    easy_access: [
      { date: '2026-10-05', balancePence: 50_000 },
      { date: '2026-10-06', balancePence: 50_000 },
    ],
    cash_isa: [
      { date: '2026-10-05', balancePence: 100_000 },
      { date: '2026-10-06', balancePence: 100_000 },
    ],
  },
};

const allowance = {
  taxYear: '2026/27',
  byType: {
    cash: 500_000,
    stocks_shares: 0,
    lifetime: 100_000,
    innovative_finance: 0,
  },
  overall: {
    usedPence: 600_000,
    limitPence: 2_000_000,
    remainingPence: 1_400_000,
  },
  lifetime: {
    usedPence: 100_000,
    limitPence: 400_000,
    remainingPence: 300_000,
  },
  lifetimeSubscriptionRoomPence: 300_000,
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (body: unknown) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    if (pathname === '/api/me')
      return json({ user: { id: 'user-1', email: 'owner@example.com' } });
    if (pathname === '/api/accounts/overview') return json(overview);
    if (pathname === '/api/balances/history') return json(history);
    if (pathname === '/api/isa/allowance') return json(allowance);
    if (pathname === '/api/reference-rates') return json([]);
    if (pathname === '/api/rates') {
      return json([
        rate('nationwide-flex', 650, false, null),
        rate('t212-isa', 700, true, '2026-10-20'),
      ]);
    }
    if (pathname === '/api/contributions') {
      return json([
        {
          id: 'contribution-1',
          userId: 'user-1',
          accountId: 'nationwide-flex',
          amountPence: 25_000,
          contributedOn: '2026-01-01',
          taxYear: '2025/26',
          isIsaSubscription: false,
          note: null,
        },
      ]);
    }
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Not mocked' }),
    });
  });
});

test('dashboard fits both themes and captures its responsive design', async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dashboard');
  await expect(page.getByTestId('savings-chart')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('dashboard.png'),
    fullPage: true,
  });
  await page.getByTestId('theme-toggle').click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('dashboard-alternate-theme.png'),
    fullPage: true,
  });
});

test('dashboard shows savings, allowance, savers, maturity, and rates', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop dashboard');
  await page.goto('/dashboard');
  await expect(page.getByTestId('dashboard')).toBeVisible();
  await expect(page.getByTestId('savings-chart')).toBeVisible();
  await expect(page.getByTestId('isa-remaining')).toHaveText(
    'Remaining £14,000.00'
  );
  await expect(page.getByTestId('isa-days')).toHaveText(
    '181 days until 5 April'
  );
  await expect(page.getByTestId('saver-warning-nationwide-flex')).toBeVisible();
  await expect(page.getByTestId('saver-nationwide-flex')).toContainText(
    'Deposits'
  );
  await expect(page.getByTestId('maturity-list')).toContainText(
    'One Year Bond'
  );
  await expect(page.getByTestId('maturity-list')).toContainText(
    'Flex Regular Saver'
  );
  await expect(page.getByTestId('rate-watch-bonus')).toContainText('Cash ISA');
  await expect(page.getByTestId('rate-health-blended')).toContainText('4.93%');
  await page.getByTestId('chart-toggle-type').click();
  await expect(page.getByTestId('savings-chart')).toContainText('Easy access');
  await page.getByTestId('nav-accounts').click();
  await expect(page.getByTestId('account-grid')).toBeVisible();
});

test('dashboard cards stack on a phone', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile dashboard');
  await page.goto('/dashboard');
  await expect(page.getByTestId('isa-card')).toBeVisible();
  await expect(page.getByTestId('regular-savers')).toBeVisible();
  await expect(page.getByTestId('saver-warning-nationwide-flex')).toBeVisible();
});

function rate(
  accountId: string,
  aerBps: number,
  isBonus: boolean,
  bonusEndsOn: string | null
) {
  return {
    id: `rate-${accountId}`,
    userId: 'user-1',
    accountId,
    aerBps,
    effectiveFrom: '2026-01-01',
    isBonus,
    bonusEndsOn,
  };
}

function row(input: {
  id: string;
  providerId: string;
  providerName: string;
  colour: string;
  name: string;
  type: string;
  balance: number;
  aerBps: number;
  isIsa?: boolean;
  isaType?: string | null;
  monthlyLimitPence?: number | null;
  depositDay?: number | null;
  openedOn?: string;
  maturesOn?: string | null;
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
      openedOn: input.openedOn ?? '2024-01-01',
      maturesOn: input.maturesOn ?? null,
      noticeDays: null,
      monthlyLimitPence: input.monthlyLimitPence ?? null,
      depositDay: input.depositDay ?? null,
      status: 'active',
      source: 'manual',
      externalId: null,
      sortOrder: 0,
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
    latestRecordedOn: '2026-10-06',
    previousBalancePence: null,
    previousRecordedOn: null,
    deltaPence: null,
    aerBps: input.aerBps,
    daysToMaturity: null,
    regularSaverDeposit: input.type === 'regular_saver' ? 'missed' : null,
  };
}
