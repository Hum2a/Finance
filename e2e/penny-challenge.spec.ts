import { expect, test } from '@playwright/test';
import { addCalendarDays } from '../packages/shared/src/calendar';
import { londonDate } from '../packages/shared/src/tax-year';
import { signIn } from './support/sign-in';

for (const theme of ['light', 'dark'] as const) test(`opt in, catch up and pause a daily saver in ${theme} theme`, async ({ page }, testInfo) => {
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'Needs the isolated API');
  await page.emulateMedia({ reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference' });
  await signIn(page);
  await expect(page.getByTestId('sheet')).toBeVisible();
  if (await page.locator('html').getAttribute('data-theme') !== theme) await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  const today = londonDate();
  const startOn = addCalendarDays(today, -9);
  const suffix = `${theme}-${testInfo.project.name}-${Date.now()}`;
  const provider = await (await page.request.post('/api/providers', { data: { name: `Challenge bank ${suffix}`, colour: '#32684b', notes: null } })).json() as { id: string };
  const response = await page.request.post('/api/accounts', { data: { providerId: provider.id, name: `Challenge pot ${suffix}`, type: 'easy_access', isIsa: false, isaType: null, openedOn: startOn } });
  expect(response.ok()).toBe(true);
  const account = await response.json() as { id: string };
  await page.reload();
  await expect(page.getByTestId('sheet')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  await page.getByTestId(`edit-account-${account.id}`).click();
  const panel = page.getByTestId('penny-challenge-panel');
  await expect(panel).toBeVisible();
  const toggle = panel.getByLabel('Automatically record challenge deposits');
  await toggle.focus(); await toggle.press('Space');
  await expect(toggle).toBeChecked();
  await expect(panel).toContainText('£667.95');
  await expect(panel).toContainText('This app does not move money or check Monzo');
  await panel.getByRole('button', { name: 'Save challenge' }).click();
  await expect(panel.getByRole('status')).toContainText('caught up');
  await expect(panel.getByLabel('Daily increment (pence)')).toBeDisabled();
  const overview = await (await page.request.get('/api/accounts/overview')).json() as { accounts: { account: { id: string }; latestBalancePence: number }[] };
  expect(overview.accounts.find((row) => row.account.id === account.id)?.latestBalancePence).toBe(55);
  await panel.getByRole('heading', { name: 'Daily 1p challenge' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath(`challenge-${theme}.png`) });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const caughtUp = page.waitForResponse((res) => res.url().endsWith('/api/penny-challenges/catch-up') && res.request().method() === 'POST');
  await page.reload();
  expect((await (await caughtUp).json()).updates).toEqual([]);
  await page.getByTestId(`edit-account-${account.id}`).click();
  await panel.getByLabel('Automatically record challenge deposits').uncheck();
  await panel.getByRole('button', { name: 'Pause challenge' }).click();
  await expect(panel.getByRole('status')).toContainText('paused');
  const activity = await (await page.request.get('/api/activity')).json() as { entries: { accountId: string; note: string }[] };
  expect(activity.entries.filter((row) => row.accountId === account.id && row.note.includes('Calculated 1p challenge'))).toHaveLength(10);
});

test('a failed catch-up keeps the session and retries before showing balances', async ({ page }) => {
  let attempts = 0;
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: { error: 'Not mocked' } }));
  await page.route('**/api/providers', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user: { id: 'test' }, hasDailySavers: true } }));
  await page.route('**/api/penny-challenges/catch-up', (route) => {
    attempts++;
    return route.fulfill(attempts === 1 ? { status: 500, json: { error: 'Temporary error' } } : { json: { checkedOn: londonDate(), updates: [] } });
  });
  await page.route('**/api/accounts/overview*', (route) => route.fulfill({ json: { asOf: londonDate(), accounts: [] } }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('check daily savers');
  await expect(page.getByTestId('sheet')).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('sheet')).toBeVisible();
  expect(attempts).toBe(2);
});

test('returning on a new London day catches up before reopening the sheet', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-07-01T22:30:00Z') });
  let day = '2026-07-01';
  let attempts = 0;
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: { error: 'Not mocked' } }));
  await page.route('**/api/providers', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/me', (route) => route.fulfill({ json: { user: { id: 'test' }, hasDailySavers: true } }));
  await page.route('**/api/accounts/overview*', (route) => route.fulfill({ json: { asOf: day, accounts: [] } }));
  await page.route('**/api/penny-challenges/catch-up', (route) => {
    attempts++;
    return route.fulfill({ json: { checkedOn: day, updates: [] } });
  });
  await page.goto('/');
  await expect(page.getByTestId('sheet')).toBeVisible();
  expect(attempts).toBe(1);
  await page.bringToFront();
  day = '2026-07-02';
  // This instant is already the following day in London, although still July 1 in UTC.
  await page.clock.setSystemTime(new Date('2026-07-01T23:30:00Z'));
  const response = page.waitForResponse('**/api/penny-challenges/catch-up');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await response;
  await expect(page.getByTestId('sheet')).toBeVisible();
  expect(attempts).toBe(2);
});
