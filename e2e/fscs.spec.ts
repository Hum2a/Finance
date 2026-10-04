import { expect, test } from '@playwright/test';

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

type Provider = { id: string; userId: string; name: string; colour: string; notes: null; licenceGroup: string | null; archivedAt: null };

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const providers: Provider[] = [
    provider('hsbc', 'HSBC'),
    provider('first-direct', 'first direct'),
    provider('chase', 'Chase'),
  ];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/api/me') return json({ user: { id: 'user-1', email: 'owner@example.com' } });
    if (pathname === '/api/providers') return json(providers);
    const patch = /^\/api\/providers\/([^/]+)$/.exec(pathname);
    if (patch && request.method() === 'PATCH') {
      const target = providers.find((row) => row.id === patch[1])!;
      target.licenceGroup = (request.postDataJSON() as { licenceGroup: string | null }).licenceGroup;
      return json(target);
    }
    if (pathname === '/api/accounts/overview')
      return json({
        asOf: today,
        accounts: [
          row(providers[0]!, 'hsbc-saver', 'Online Bonus Saver', 7_000_000),
          row(providers[1]!, 'fd-saver', 'Savings Account', 6_000_000),
          row(providers[2]!, 'chase-saver', 'Saver', 1_000_000),
        ],
      });
    if (pathname === '/api/reference-rates' || pathname === '/api/rates' || pathname === '/api/contributions') return json([]);
    if (pathname === '/api/forecast/settings') return json({ monthlyPence: 0, monthlyAccountId: null, destinations: {} });
    return json({ error: 'Not mocked' }, 404);
  });
});

test('two providers in the same licence group share one FSCS bar', async ({ page }) => {
  await page.goto('/dashboard');
  const groups = page.getByTestId('deposit-protection').getByTestId('fscs-group');
  await expect(groups).toHaveCount(3);
  await expect(groups.first()).toHaveAttribute('data-state', 'ok');

  await page.goto('/settings');
  const licences = page.getByTestId('licence-settings');
  await licences.getByTestId('licence-input-hsbc').fill('HSBC UK Bank');
  await licences.getByTestId('licence-save-hsbc').click();
  await expect(licences.getByTestId('licence-hsbc').getByRole('status')).toHaveText('Saved.');
  await licences.getByTestId('licence-input-first-direct').fill('HSBC UK Bank');
  await licences.getByTestId('licence-save-first-direct').click();
  await expect(licences.getByTestId('licence-first-direct').getByRole('status')).toHaveText('Saved.');

  await page.getByTestId('nav-dashboard').click();
  await expect(groups).toHaveCount(2);
  const combined = groups.first();
  await expect(combined).toContainText('HSBC UK Bank');
  await expect(combined).toContainText('first direct, HSBC');
  await expect(combined).toContainText('£130,000.00');
  await expect(combined).toHaveAttribute('data-state', 'red');
  await expect(combined).toContainText('£10,000.00 over the limit');
});

test('the accounts sheet flags providers over the limit', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the table view is desktop only');
  await page.goto('/settings');
  for (const id of ['hsbc', 'first-direct']) {
    await page.getByTestId(`licence-input-${id}`).fill('HSBC UK Bank');
    await page.getByTestId(`licence-save-${id}`).click();
    await expect(page.getByTestId(`licence-${id}`).getByRole('status')).toHaveText('Saved.');
  }
  await page.getByTestId('nav-accounts').click();
  await expect(page.getByTestId('fscs-chip-hsbc-saver')).toBeVisible();
  await expect(page.getByTestId('fscs-chip-fd-saver')).toBeVisible();
  await expect(page.getByTestId('fscs-chip-chase-saver')).toHaveCount(0);
});

function provider(id: string, name: string): Provider {
  return { id, userId: 'user-1', name, colour: '#3b82f6', notes: null, licenceGroup: null, archivedAt: null };
}

function row(provider: Provider, id: string, name: string, balance: number) {
  return {
    account: {
      id,
      userId: 'user-1',
      providerId: provider.id,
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
    provider: { ...provider },
    latestBalancePence: balance,
    latestRecordedOn: today,
    previousBalancePence: null,
    previousRecordedOn: null,
    deltaPence: null,
    aerBps: 400,
    daysToMaturity: null,
    regularSaverDeposit: null,
  };
}
