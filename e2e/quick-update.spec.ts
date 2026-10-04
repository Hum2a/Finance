import { expect, test } from '@playwright/test';

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const daysAgo = (days: number) => {
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
};

type Row = ReturnType<typeof row>;

test('update two stale accounts on a phone, skip one, and see the summary and new balances', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'phone flow');
  const rows: Row[] = [
    row('aldermore', 'Aldermore', 'Easy Saver', 100_000, daysAgo(40), 0),
    row('atom', 'Atom', 'Instant Saver', null, null, 1),
    row('chase', 'Chase', 'Saver', 50_000, daysAgo(20), 2),
    row('marcus', 'Marcus', 'Online Saver', 70_000, today, 3),
  ];
  const posted: unknown[] = [];
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/api/me') return json({ user: { id: 'user-1', email: 'owner@example.com' } });
    if (pathname === '/api/accounts/overview') return json({ asOf: today, accounts: rows });
    if (pathname === '/api/balances/bulk' && request.method() === 'POST') {
      const items = request.postDataJSON() as { account_id: string; balance_pence: number; recorded_on: string }[];
      posted.push(items);
      for (const item of items) {
        const target = rows.find((entry) => entry.account.id === item.account_id)!;
        target.latestBalancePence = item.balance_pence;
        target.latestRecordedOn = item.recorded_on;
      }
      return json(items.map((item, index) => ({ id: `s${index}`, userId: 'user-1', accountId: item.account_id, balancePence: item.balance_pence, recordedOn: item.recorded_on, note: null, createdAt: '2026-10-02T08:00:00.000Z' })));
    }
    if (pathname.startsWith('/api/')) return json([]);
    return route.continue();
  });

  await page.goto('/');
  await page.getByTestId('quick-update-link').click();
  await expect(page.getByRole('heading', { name: '3 accounts to update' })).toBeVisible();
  await page.getByTestId('quick-start').click();

  // Never-updated first, then the oldest balance.
  await expect(page.getByTestId('quick-card-atom')).toBeVisible();
  await page.getByTestId('quick-input').fill('250');
  await page.getByTestId('quick-save').click();

  await expect(page.getByTestId('quick-card-aldermore')).toBeVisible();
  await page.getByTestId('quick-skip').click();

  const chase = page.getByTestId('quick-card-chase');
  await expect(chase).toBeVisible();
  await page.getByTestId('quick-input').fill('1,000');
  await expect(page.getByTestId('quick-change')).toHaveText('+£500.00 since last time');
  await page.getByTestId('quick-save').click();
  await expect(page.getByTestId('quick-confirm')).toContainText('Is this right?');
  await page.screenshot({ path: testInfo.outputPath('quick-update-card.png') });
  await page.getByTestId('quick-input').fill('520');
  await page.getByTestId('quick-input').press('Enter');

  await page.getByTestId('quick-save-all').click();
  const summary = page.getByTestId('quick-summary');
  await expect(summary).toContainText('2 accounts updated');
  // £1,000 + £0 + £500 + £700 before; £1,000 + £250 + £520 + £700 after.
  await expect(page.getByTestId('quick-before')).toHaveText('£2,200.00');
  await expect(page.getByTestId('quick-total-change')).toHaveText('+£270.00');
  expect(posted).toEqual([
    [
      { account_id: 'atom', balance_pence: 25_000, recorded_on: today },
      { account_id: 'chase', balance_pence: 52_000, recorded_on: today },
    ],
  ]);

  await page.getByTestId('quick-back').click();
  await expect(page.getByTestId('sheet')).toContainText('£250.00');
  await expect(page.getByTestId('sheet')).toContainText('£520.00');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

function row(id: string, providerName: string, name: string, balance: number | null, recordedOn: string | null, sortOrder: number) {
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
      sortOrder,
      notes: null,
      createdAt: '2026-01-15T12:00:00.000Z',
      archivedAt: null,
    },
    provider: { id: `${id}-provider`, userId: 'user-1', name: providerName, colour: '#3b82f6', notes: null, archivedAt: null },
    latestBalancePence: balance,
    latestRecordedOn: recordedOn,
    previousBalancePence: null,
    previousRecordedOn: null,
    deltaPence: null,
    aerBps: 400,
    daysToMaturity: null,
    regularSaverDeposit: null,
  };
}
