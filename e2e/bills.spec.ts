import { expect, test } from '@playwright/test';
import { signIn } from './support/sign-in';
import {
  addCalendarDays,
  billOccurrences,
  billsWorkspaceSchema,
  londonDate,
} from '@finance/shared';
test.use({ actionTimeout: 15000 });
for (const theme of ['light', 'dark'] as const)
  test(`bills schedules, editable occurrences, receipts and spending in ${theme}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120000);
    test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'Needs the isolated API');
    await page.emulateMedia({ reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference' });
    await signIn(page);
    if ((await page.locator('html').getAttribute('data-theme')) !== theme)
      await page.getByTestId('theme-toggle').click();
    const suffix = `${testInfo.project.name}-${theme}-${Date.now()}`;
    const providerResponse = await page.request.post('/api/providers', {
      data: { name: `Bills bank ${suffix}`, colour: '#22c55e', notes: null },
    });
    expect(providerResponse.ok()).toBe(true);
    const provider = await providerResponse.json();
    const accountResponse = await page.request.post('/api/accounts', {
      data: {
        providerId: provider.id,
        name: `Bill account ${suffix}`,
        type: 'current_account',
        isIsa: false,
        isaType: null,
        openedOn: '2020-01-01',
      },
    });
    expect(accountResponse.ok()).toBe(true);
    const account = await accountResponse.json();
    await page.getByTestId('nav-bills').click();
    const bills = page.getByTestId('bills');
    await expect(bills).toBeVisible();
    await bills.getByRole('button', { name: 'Add bill', exact: true }).click();
    const form = page.getByTestId('bill-form');
    await form.getByLabel('Name', { exact: true }).fill(`Streaming ${suffix}`);
    await form.getByRole('textbox', { name: /^Expected amount/ }).fill('12.50');
    await form.getByLabel('Frequency', { exact: true }).selectOption('months');
    await form
      .getByLabel('Payment account or card', { exact: true })
      .selectOption(`account:${account.id}`);
    await form.getByRole('button', { name: 'Save bill', exact: true }).click();
    await expect(form).toHaveCount(0);
    await bills.getByRole('tab', { name: 'Upcoming', exact: true }).click();
    await bills.getByLabel('Search bills', { exact: true }).fill(`Streaming ${suffix}`);
    const row = bills.getByTestId('bill-occurrence').filter({ hasText: `Streaming ${suffix}` });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('£12.50');
    await row.getByRole('button', { name: 'Record payment', exact: true }).click();
    const payment = page.getByTestId('bill-payment');
    await payment.getByRole('textbox', { name: /^Amount allocated/ }).fill('5');
    await payment
      .getByRole('checkbox', {
        name: 'This fully settles this occurrence, even if the amount differs',
      })
      .uncheck();
    await payment.getByRole('button', { name: 'Confirm receipt', exact: true }).click();
    await expect(payment).toHaveCount(0);
    await expect(row).toContainText('Partially paid');
    await expect(row).toContainText('£7.50 remaining');
    await row.getByRole('button', { name: 'Record payment', exact: true }).click();
    await payment.getByRole('textbox', { name: /^Amount allocated/ }).fill('7.50');
    await payment.getByRole('button', { name: 'Confirm receipt', exact: true }).click();
    await expect(payment).toHaveCount(0);
    await bills.getByRole('tab', { name: 'Calendar', exact: true }).click();
    await expect(row.locator('.bill-status')).toHaveText('Paid');
    await expect(row).toContainText('£12.50');
    await row.getByRole('button', { name: 'History', exact: true }).click();
    const history = page.getByTestId('bill-history');
    await expect(history).toContainText('Paid £12.50');
    await history.getByRole('button', { name: 'Receipt / refund', exact: true }).click();
    await payment.getByRole('combobox', { name: 'Record', exact: true }).selectOption('refund');
    await payment.getByRole('textbox', { name: /^Amount allocated/ }).fill('2');
    await payment.getByRole('button', { name: 'Confirm receipt', exact: true }).click();
    await expect(payment).toHaveCount(0);
    await row.getByRole('button', { name: 'History', exact: true }).click();
    await expect(history).toContainText('refunds £2.00');
    await history.getByRole('button', { name: 'Close', exact: true }).click();
    const reviewDate = page.getByLabel('Review receipts since', { exact: true });
    await expect(reviewDate).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await reviewDate.focus();
    await expect(reviewDate).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await reviewDate.blur();
    await page.screenshot({ path: testInfo.outputPath(`bills-${theme}.png`) });
    await page.getByTestId('nav-spending').click();
    await expect(page.getByTestId('bills-summary')).toBeVisible();
    await page.getByRole('tab', { name: 'Transactions', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search transactions' }).fill(`Streaming ${suffix}`);
    const transactions = page.getByTestId('transaction-table');
    await expect(transactions.locator('tbody tr')).toHaveCount(3);
    await expect(transactions).toContainText('Recurring');
    const saved = billsWorkspaceSchema.parse(await (await page.request.get('/api/bills')).json()),
      bill = saved.bills.find((b) => b.name === `Streaming ${suffix}`)!;
    expect(
      saved.allocations.filter(
        (a) => saved.overrides.find((o) => o.id === a.occurrenceId)?.billId === bill.id,
      ),
    ).toHaveLength(3);
    // Reuse an existing receipt through Spending, rather than creating another expense.
    const occurrence = saved.overrides.find((o) => o.billId === bill.id)!,
      link = saved.allocations.find(
        (a) => a.occurrenceId === occurrence.id && a.kind === 'payment' && a.amountPence === 500,
      )!;
    expect((await page.request.delete(`/api/bills/allocations/${link.id}`)).ok()).toBe(true);
    await transactions
      .getByTestId(`transaction-${link.transactionId}`)
      .getByRole('link', { name: 'Link existing receipt to bill', exact: true })
      .click();
    await page
      .getByRole('dialog', { name: 'Link receipt to a bill' })
      .getByLabel('Collection', { exact: true })
      .selectOption(occurrence.id);
    await expect(payment.getByRole('textbox', { name: /^Amount allocated/ })).toHaveValue('5.00');
    await payment.getByRole('button', { name: 'Confirm receipt', exact: true }).click();
    await expect(payment).toHaveCount(0);
    await page.getByTestId('nav-spending').click();
    await page.getByRole('tab', { name: 'Transactions', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search transactions' }).fill(`Streaming ${suffix}`);
    await expect(transactions.locator('tbody tr')).toHaveCount(3);
    const backup = await (await page.request.get('/api/backup')).json();
    expect(backup.version).toBe(5);
    expect(backup.bills.some((b: { id: string }) => b.id === bill.id)).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });

test('reviews exact receipts in a batch, bulk edits and retains unknown amounts', async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'Needs the isolated API');
  await signIn(page);
  const suffix = `Review-${testInfo.project.name}-${Date.now()}`,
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
        name: suffix,
        type: 'current_account',
        isIsa: false,
        isaType: null,
        openedOn: '2020-01-01',
      },
    })
  ).json();
  const ids: string[] = [];
  for (const name of [`Internet-${suffix}`, `Mobile-${suffix}`]) {
    const created = await page.request.post('/api/bills', {
      data: {
        name,
        type: 'subscription',
        config: {
          anchorOn: today,
          amountPence: 1000,
          source: { kind: 'account', id: account.id },
          trialEndsOn: addCalendarDays(today, -1),
          renewalOn: addCalendarDays(today, 5),
          cancelBy: addCalendarDays(today, 2),
        },
      },
    });
    expect(created.ok()).toBe(true);
    const { id } = await created.json();
    ids.push(id);
    let data = billsWorkspaceSchema.parse(await (await page.request.get('/api/bills')).json());
    const row = billOccurrences(data, today, today, today).find((r) => r.billId === id)!;
    expect(
      (
        await page.request.post(`/api/bills/occurrences/${encodeURIComponent(row.id)}/pay`, {
          data: {
            requestId: crypto.randomUUID(),
            kind: 'payment',
            amountPence: 1000,
            paidOn: today,
            source: { kind: 'account', id: account.id },
            evidenceId: null,
            fullSettlement: true,
          },
        })
      ).ok(),
    ).toBe(true);
    data = billsWorkspaceSchema.parse(await (await page.request.get('/api/bills')).json());
    const allocation = data.allocations.find((a) => a.occurrenceId === row.id)!;
    expect((await page.request.delete(`/api/bills/allocations/${allocation.id}`)).ok()).toBe(true);
  }
  await page.goto('/bills');
  const bills = page.getByTestId('bills');
  await expect(bills).toBeVisible();
  await bills.getByLabel('Search bills', { exact: true }).fill(suffix);
  await bills.getByRole('tab', { name: 'Review', exact: true }).click();
  await bills.getByRole('checkbox', { name: new RegExp(`Internet-${suffix} · due`) }).check();
  await bills.getByRole('checkbox', { name: new RegExp(`Mobile-${suffix} · due`) }).check();
  await bills.getByRole('button', { name: 'Confirm 2 selected receipt(s)', exact: true }).click();
  await expect(
    bills.getByRole('button', { name: 'Confirm 0 selected receipt(s)', exact: true }),
  ).toBeVisible();
  await bills.getByRole('tab', { name: 'All commitments', exact: true }).click();
  for (const name of [`Internet-${suffix}`, `Mobile-${suffix}`])
    await bills.getByRole('checkbox', { name: `Select ${name}`, exact: true }).check();
  await bills.getByRole('button', { name: 'Change 2 selected', exact: true }).click();
  const bulk = page.getByRole('dialog', { name: 'Change 2 selected bills' });
  await bulk.getByLabel('Priority', { exact: true }).selectOption('yes');
  await bulk.getByRole('button', { name: 'Apply reviewed changes', exact: true }).click();
  await expect(bulk).toHaveCount(0);
  const saved = billsWorkspaceSchema.parse(await (await page.request.get('/api/bills')).json());
  expect(saved.revisions.filter((r) => ids.includes(r.billId) && r.config.essential)).toHaveLength(
    2,
  );
  expect(
    saved.allocations.filter((a) =>
      saved.overrides.some((o) => o.id === a.occurrenceId && ids.includes(o.billId)),
    ),
  ).toHaveLength(2);
  await bills.getByRole('button', { name: 'Add bill', exact: true }).click();
  const form = page.getByTestId('bill-form');
  await form.getByLabel('Name', { exact: true }).fill(`Unknown-${suffix}`);
  await form.getByLabel('Frequency', { exact: true }).selectOption('once');
  await form
    .getByRole('checkbox', { name: 'Amount varies (shown as an estimate)', exact: true })
    .check();
  await form.getByRole('button', { name: 'Save bill', exact: true }).click();
  await expect(form).toHaveCount(0);
  await bills.getByRole('tab', { name: 'Calendar', exact: true }).click();
  await bills.getByLabel('Search bills', { exact: true }).fill(`Unknown-${suffix}`);
  await expect(bills.getByTestId('bill-occurrence')).toContainText('Amount unknown');
  await expect(bills).toContainText('unknown amount(s)');
});
