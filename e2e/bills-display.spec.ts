import { expect, test } from '@playwright/test';
import { signIn } from './support/sign-in';
import {
  addCalendarDays,
  billOccurrences,
  billsWorkspaceSchema,
  londonDate,
} from '@finance/shared';

test.use({ actionTimeout: 15000 });
for (const theme of ['light', 'dark'] as const) {
  test(`readable bills, saved styles, sorting, filters and analytics in ${theme}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120000);
    test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'Needs the isolated API');
    await page.emulateMedia({ reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference' });
    await signIn(page);
    if ((await page.locator('html').getAttribute('data-theme')) !== theme)
      await page.getByTestId('theme-toggle').click();
    const suffix = `Display-${testInfo.project.name}-${theme}-${Date.now()}`,
      today = londonDate();
    const provider = await (
      await page.request.post('/api/providers', {
        data: { name: suffix, colour: '#22c55e', notes: null },
      })
    ).json();
    const account = await (
      await page.request.post('/api/accounts', {
        data: {
          providerId: provider.id,
          name: 'Household account',
          type: 'current_account',
          isIsa: false,
          isaType: null,
          openedOn: '2020-01-01',
        },
      })
    ).json();
    const category = await (
      await page.request.post('/api/categories', {
        data: { name: `Utilities-${suffix}`, colour: '#22c55e', kind: 'spending', parentId: null },
      })
    ).json();
    const ids: string[] = [];
    for (const item of [
      { name: 'Small', amountPence: 1999, day: 0, essential: false, variable: false },
      { name: 'Large', amountPence: 12999, day: 0, essential: true, variable: false },
      { name: 'Unknown', amountPence: null, day: 0, essential: false, variable: true },
      { name: 'Later', amountPence: 5000, day: 35, essential: false, variable: false },
    ]) {
      const response = await page.request.post('/api/bills', {
        data: {
          name: `${item.name}-${suffix}`,
          type: 'bill',
          config: {
            frequency: 'once',
            anchorOn: addCalendarDays(today, item.day),
            amountPence: item.amountPence,
            variable: item.variable,
            essential: item.essential,
            method: 'direct_debit',
            source: { kind: 'account', id: account.id },
            categoryId: category.id,
          },
        },
      });
      expect(response.ok()).toBe(true);
      ids.push((await response.json()).id);
    }
    await page.goto('/bills');
    const bills = page.getByTestId('bills');
    await bills.getByLabel('Search bills', { exact: true }).fill(suffix);
    const rows = bills.getByTestId('bill-occurrence');
    await expect(rows).toHaveCount(3);
    await expect(rows.first().getByRole('heading', { level: 3 })).toHaveCSS(
      'text-transform',
      'none'
    );
    expect(
      await rows
        .first()
        .getByRole('heading', { level: 3 })
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
    ).toBeGreaterThanOrEqual(16);
    await bills.getByLabel('Sort bills', { exact: true }).selectOption('amount_desc');
    await expect(rows.first()).toContainText(`Large-${suffix}`);
    await expect(rows.last()).toContainText(`Unknown-${suffix}`);
    await bills.getByLabel('Upcoming window', { exact: true }).selectOption('90');
    await expect(rows).toHaveCount(4);
    await bills.getByRole('button', { name: 'More filters', exact: true }).click();
    await bills.getByLabel('Collection amount', { exact: true }).selectOption('large');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(`Large-${suffix}`);
    await bills.getByLabel('Collection amount', { exact: true }).selectOption('unknown');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Amount unknown');
    await bills.getByLabel('Collection amount', { exact: true }).selectOption('all');
    await bills.getByLabel('Importance', { exact: true }).selectOption('essential');
    await expect(rows).toHaveCount(1);
    await bills.getByLabel('Importance', { exact: true }).selectOption('all');
    await bills.getByLabel('Payment method', { exact: true }).selectOption('manual');
    await expect(rows).toHaveCount(0);
    await expect(bills).toContainText('No collections match this view');
    await bills.getByRole('button', { name: /Clear filters/ }).click();
    await bills.getByLabel('Search bills', { exact: true }).fill(suffix);
    await expect(rows).toHaveCount(4);
    await page.screenshot({
      path: testInfo.outputPath(`bills-cards-${theme}.png`),
      fullPage: true,
    });
    await bills.getByRole('button', { name: 'Customise view', exact: true }).click();
    const custom = page.getByRole('dialog', { name: 'Make bills your own' });
    await custom.getByRole('button', { name: /Comfortable list/ }).click();
    await custom.getByRole('button', { name: 'Iris', exact: true }).click();
    await custom.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(bills).toHaveClass(/bills-layout-list/);
    await expect(bills).toHaveClass(/bills-accent-violet/);
    await page.reload();
    await expect(bills).toHaveClass(/bills-layout-list/);
    await expect(bills).toHaveClass(/bills-accent-violet/);
    await expect(bills.getByLabel('Sort bills', { exact: true })).toHaveValue('amount_desc');
    await expect(bills.getByLabel('Upcoming window', { exact: true })).toHaveValue('90');
    await rows.first().getByRole('button', { name: 'More', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(
      rows.first().getByRole('button', { name: 'Edit occurrence', exact: true })
    ).toBeVisible();
    await rows.first().getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      rows.first().getByRole('button', { name: 'Edit occurrence', exact: true })
    ).toHaveCount(0);
    await rows.first().getByRole('button', { name: 'More', exact: true }).click();
    await rows.first().getByRole('button', { name: 'Snooze 7 days', exact: true }).click();
    await expect(rows).toHaveCount(3);
    await bills.getByRole('button', { name: 'More filters', exact: true }).click();
    await bills.getByRole('checkbox', { name: 'Include snoozed collections', exact: true }).check();
    await expect(rows).toHaveCount(4);
    await bills
      .getByRole('checkbox', { name: 'Include snoozed collections', exact: true })
      .uncheck();

    // Record real payment/refund evidence and check collection-month attribution.
    const data = billsWorkspaceSchema.parse(await (await page.request.get('/api/bills')).json());
    const small = billOccurrences(data, today, addCalendarDays(today, 7), today).find(
      (r) => r.billId === ids[0]
    )!;
    for (const payment of [
      { kind: 'payment', amountPence: 1999 },
      { kind: 'refund', amountPence: 200 },
      { kind: 'reimbursement', amountPence: 300 },
    ]) {
      const response = await page.request.post(
        `/api/bills/occurrences/${encodeURIComponent(small.id)}/pay`,
        {
          data: {
            requestId: crypto.randomUUID(),
            ...payment,
            paidOn: today,
            source: { kind: 'account', id: account.id },
            evidenceId: null,
            fullSettlement: payment.kind === 'payment',
          },
        }
      );
      expect(response.ok()).toBe(true);
    }
    await bills.getByRole('button', { name: 'Refresh', exact: true }).click();
    await bills.getByLabel('Show', { exact: true }).selectOption('paid');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(`Small-${suffix}`);
    await bills.getByLabel('Show', { exact: true }).selectOption('all');
    await bills.getByRole('tab', { name: 'Analytics', exact: true }).click();
    const analytics = bills.getByTestId('bill-insights');
    await expect(analytics).toContainText('3 collections. 1 settled.');
    await expect(analytics.locator('.bill-net-paid')).toContainText('£14.99');
    await analytics.getByRole('button', { name: 'Exact chart figures', exact: true }).click();
    const chart = analytics.getByRole('table');
    await expect(chart.getByRole('row').nth(1)).toContainText('£149.98');
    await expect(chart.getByRole('row').nth(1)).toContainText('£19.99');
    await expect(chart.getByRole('row')).toHaveCount(7);
    await page.screenshot({
      path: testInfo.outputPath(`bills-analytics-${theme}.png`),
      fullPage: true,
    });
    await analytics
      .getByRole('heading', { name: 'By category', exact: true })
      .locator('..')
      .getByRole('button')
      .click();
    await expect(bills.getByRole('tab', { name: 'Calendar', exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(bills.getByLabel('Bill category', { exact: true })).toHaveValue(category.id);
    await expect(rows).toHaveCount(3);
    await bills.getByRole('tab', { name: 'Analytics', exact: true }).click();
    await analytics
      .getByRole('heading', { name: 'By payment source', exact: true })
      .locator('..')
      .getByRole('button')
      .click();
    await expect(bills.getByLabel('Payment source', { exact: true })).toHaveValue(
      `account:${account.id}`
    );
    await expect(rows).toHaveCount(3);
    await bills.getByRole('button', { name: 'Customise view', exact: true }).click();
    await custom.getByRole('button', { name: /Compact list/ }).click();
    await custom.getByRole('button', { name: 'Ocean', exact: true }).click();
    await custom.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(bills).toHaveClass(/bills-layout-compact/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`bills-display-${theme}.png`),
      fullPage: true,
    });
  });
}
