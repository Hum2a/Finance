import { expect, test, type Page } from '@playwright/test';
import {
  accountCreateSchema,
  accountSchema,
  activityResponseSchema,
  contributionSchema,
  ukTaxYear,
  type ActivityResponse,
} from '../packages/shared/src/index';

function fixture(): ActivityResponse {
  const base = accountCreateSchema.parse({
    providerId: 'chase',
    name: 'Saver',
    type: 'regular_saver',
    isIsa: false,
    isaType: null,
    monthlyLimitPence: 25000,
    depositDay: 1,
    openedOn: '2026-09-01',
    maturesOn: '2027-09-01',
  });
  return activityResponseSchema.parse({
    asOf: '2026-10-01',
    accounts: [
      accountSchema.parse({
        ...base,
        id: 'saver',
        userId: 'owner',
        createdAt: '2026-09-01T12:00:00Z',
      }),
      accountSchema.parse({
        ...base,
        id: 'isa',
        providerId: 'trading-212',
        name: 'Cash ISA',
        type: 'cash_isa',
        isIsa: true,
        isaType: 'cash',
        isFlexibleIsa: true,
        createdAt: '2026-09-01T12:00:00Z',
        userId: 'owner',
      }),
    ],
    providers: [
      {
        id: 'trading-212',
        userId: 'owner',
        name: 'Trading 212',
        colour: '#008CCB',
        notes: null,
        archivedAt: null,
      },
      {
        id: 'chase',
        userId: 'owner',
        name: 'Chase',
        colour: '#117ACA',
        notes: null,
        archivedAt: null,
      },
    ],
    entries: [],
    snapshots: [
      {
        id: 'opening',
        userId: 'owner',
        accountId: 'saver',
        balancePence: 100000,
        recordedOn: '2026-09-01',
        createdAt: '2026-09-01T12:00:00Z',
        note: 'Opening statement',
      },
      {
        id: 'isa-opening',
        userId: 'owner',
        accountId: 'isa',
        balancePence: 0,
        recordedOn: '2026-09-01',
        createdAt: '2026-09-01T12:00:00Z',
        note: null,
      },
    ],
    rates: [],
  });
}
async function mock(page: Page, options: { payday?: boolean; failFirst?: boolean } = {}) {
  const data = fixture();
  if (options.payday)
    data.accounts.push({
      ...data.accounts[0]!,
      id: 'second-saver',
      name: 'Second saver',
      monthlyLimitPence: 10001,
      depositDay: 15,
    });
  let first = !!options.failFirst;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (path === '/api/me')
      return route.fulfill({ json: { user: { id: 'owner', email: 'owner@example.com' } } });
    if (path === '/api/penny-challenges/catch-up')
      return route.fulfill({ json: { completed: true } });
    if (path === '/api/activity') {
      if (first) {
        first = false;
        return route.fulfill({ status: 500, json: { error: 'Unavailable' } });
      }
      return route.fulfill({ json: data });
    }
    if (path === '/api/contributions/bulk') {
      const input = request.postDataJSON();
      for (const item of input.entries)
        data.entries.push(
          contributionSchema.parse({ id: item.id, userId: 'owner', ...item.entry })
        );
      return route.fulfill({ status: 201, json: data.entries });
    }
    if (path.startsWith('/api/contributions/')) {
      const id = decodeURIComponent(path.split('/').at(-1)!);
      const index = data.entries.findIndex((entry) => entry.id === id);
      if (method === 'DELETE') {
        data.entries.splice(index, 1);
        return route.fulfill({ status: 204 });
      }
      const entry = request.postDataJSON();
      data.entries[index] = contributionSchema.parse({ ...data.entries[index], ...entry });
      return route.fulfill({ json: data.entries[index] });
    }
    if (path === '/api/transfers' || path.startsWith('/api/transfers/')) {
      if (method === 'DELETE') {
        const id = path.split('/').at(-1)!;
        data.entries = data.entries.filter((entry) => entry.transferId !== id);
        return route.fulfill({ status: 204 });
      }
      const input = request.postDataJSON();
      if (method === 'PATCH')
        data.entries = data.entries.filter((entry) => entry.transferId !== input.id);
      data.entries.push(
        contributionSchema.parse({
          id: `${input.id}:0`,
          userId: 'owner',
          accountId: input.fromAccountId,
          contributedOn: input.sentOn,
          taxYear: ukTaxYear(input.sentOn),
          kind: 'transfer_out',
          amountPence: -input.amountPence,
          note: input.note,
          isIsaSubscription: false,
          isaTreatment: 'none',
          affectsBalance: true,
          isPlanned: input.isPlanned,
          transferId: input.id,
        })
      );
      data.entries.push(
        contributionSchema.parse({
          id: `${input.id}:1`,
          userId: 'owner',
          accountId: input.toAccountId,
          contributedOn: input.receivedOn,
          taxYear: ukTaxYear(input.receivedOn),
          kind: input.isIsaTransfer ? 'transfer_in' : 'deposit',
          amountPence: input.amountPence,
          note: input.note,
          isIsaSubscription: !input.isIsaTransfer,
          isaTreatment: input.isIsaTransfer ? 'none' : 'subscription',
          affectsBalance: true,
          isPlanned: input.isPlanned,
          transferId: input.id,
        })
      );
      return route.fulfill({ status: 201, json: data.entries.slice(-2) });
    }
    if (path === '/api/checkpoints') {
      const input = request.postDataJSON();
      const existing = data.snapshots.find(
        (snapshot) =>
          snapshot.accountId === input.accountId && snapshot.recordedOn === input.recordedOn
      );
      const record = {
        ...input,
        id: existing?.id ?? crypto.randomUUID(),
        userId: 'owner',
        createdAt: '2026-10-01T12:00:00Z',
      };
      data.snapshots = [...data.snapshots.filter((snapshot) => snapshot.id !== record.id), record];
      return route.fulfill({ json: record });
    }
    if (path.startsWith('/api/checkpoints/') && method === 'DELETE') {
      const id = path.split('/').at(-1)!;
      data.snapshots = data.snapshots.filter((row) => row.id !== id);
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/rates' && method === 'POST') {
      const input = request.postDataJSON();
      const record = { ...input, id: crypto.randomUUID(), userId: 'owner' };
      data.rates.push(record);
      return route.fulfill({ json: record });
    }
    return route.fulfill({ status: 404, json: { error: 'Not mocked' } });
  });
  await page.goto('/activity?account=saver');
  if (!options.failFirst) await expect(page.getByTestId('activity-page')).toBeVisible();
  return data;
}
async function payment(page: Page, amount: string, date: string, note: string) {
  await page.getByRole('button', { name: 'Record payment', exact: true }).click();
  const form = page.getByTestId('entry-form');
  await form.getByRole('textbox', { name: 'Amount £', exact: true }).fill(amount);
  await form.getByLabel('Payment date', { exact: true }).fill(date);
  await form.getByLabel('Notes', { exact: true }).fill(note);
  return form;
}
function balance(page: Page) {
  return page.getByText('Calculated balance', { exact: true }).locator('..').locator('strong');
}

test('dated deposits can be corrected and removed with analytics recalculated', async ({
  page,
}) => {
  const data = await mock(page);
  const form = await payment(page, '250', '2026-09-15', 'September top-up');
  await form.getByRole('button', { name: 'Record payment', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(balance(page)).toHaveText('£1,250.00');
  const id = data.entries[0]!.id;
  await expect(page.getByTestId(`payment-${id}`)).toContainText('15 Sept 2026');
  await page.getByRole('button', { name: `Edit payment ${id}` }).click();
  await page.getByTestId('entry-form').getByRole('textbox', { name: 'Amount £', exact: true }).fill('100.01');
  await page.getByTestId('entry-form').getByLabel('Payment date').fill('2026-09-20');
  await page.getByTestId('entry-form').getByRole('button', { name: 'Save payment' }).click();
  await expect(balance(page)).toHaveText('£1,100.01');
  await expect(page.getByTestId(`payment-${id}`)).toContainText('20 Sept 2026');
  await page.getByRole('button', { name: `Remove payment ${id}` }).click();
  await page.getByTestId('remove-payment-dialog').getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByTestId(`payment-${id}`)).toBeVisible();
  await page.getByRole('button', { name: `Remove payment ${id}` }).click();
  await page
    .getByTestId('remove-payment-dialog')
    .getByRole('button', { name: 'Remove record' })
    .click();
  await expect(balance(page)).toHaveText('£1,000.00');
  await expect(page.getByTestId(`payment-${id}`)).toHaveCount(0);
});

test('planned payments stay out of balances until confirmed received', async ({ page }) => {
  const data = await mock(page);
  const form = await payment(page, '250', '2026-11-01', 'November plan');
  await expect(form.getByLabel('Planned payment')).toBeChecked();
  await form.getByRole('button', { name: 'Record payment', exact: true }).click();
  await expect(balance(page)).toHaveText('£1,000.00');
  await page.getByRole('button', { name: /^Mark as paid/ }).click();
  await expect(page.getByTestId('entry-form').getByLabel('Planned payment')).not.toBeChecked();
  await expect(page.getByTestId('entry-form').getByLabel('Payment date')).toHaveValue('2026-10-01');
  await page.getByTestId('entry-form').getByRole('button', { name: 'Save payment' }).click();
  await expect(balance(page)).toHaveText('£1,250.00');
  expect(data.entries[0]?.isPlanned).toBe(false);
});

test('linked transfers preserve total funding and identify ordinary ISA subscriptions', async ({
  page,
}) => {
  const data = await mock(page);
  await page.getByRole('button', { name: 'Record transfer' }).click();
  const form = page.getByTestId('transfer-form');
  const amount = form.getByRole('textbox', { name: 'Transfer amount £', exact: true });
  await expect(amount).toHaveValue('');
  await expect(amount).toHaveAttribute('placeholder', '250.00');
  await expect(form.locator('.unit-field-money').getByText('£', { exact: true })).toBeVisible();
  await amount.fill('£250.00');
  await expect(amount).toHaveValue('250.00');
  await amount.fill('');
  await expect(amount).toHaveValue('');
  await expect(form.locator('.unit-field-money').getByText('£', { exact: true })).toBeVisible();
  await form.getByLabel('To account').selectOption('isa');
  await expect(form.getByText(/receiving payment is a new ISA subscription/)).toBeVisible();
  await form.getByRole('textbox', { name: 'Transfer amount £', exact: true }).fill('100');
  await form.getByRole('button', { name: 'Save transfer' }).click();
  await expect(balance(page)).toHaveText('£900.00');
  expect(data.entries).toHaveLength(2);
  expect(data.entries[1]?.isaTreatment).toBe('subscription');
  await page.getByLabel('Account', { exact: true }).selectOption('');
  const transferId = data.entries[0]!.transferId!;
  await expect(page.getByTestId('payment-list').locator('article')).toHaveCount(1);
  await expect(page.getByTestId(`transfer-${transferId}`)).toContainText(
    'Chase Saver → Trading 212 Cash ISA'
  );
  await expect(
    page.getByText('Calculated savings', { exact: true }).locator('..').locator('strong')
  ).toHaveText('£1,000.00');
  await expect(
    page.getByText('Net new funding', { exact: true }).locator('..').locator('strong')
  ).toHaveText('£0.00');
  await page.getByRole('button', { name: `Edit transfer ${transferId}`, exact: true }).click();
  await form.getByRole('textbox', { name: 'Transfer amount £', exact: true }).fill('50');
  await form.getByRole('button', { name: 'Save transfer' }).click();
  await expect(page.getByTestId(`transfer-${transferId}`)).toContainText('£50.00');
  await page.getByRole('button', { name: `Remove transfer ${transferId}`, exact: true }).click();
  await page.getByRole('button', { name: 'Remove record' }).click();
  await expect(page.getByTestId(`transfer-${transferId}`)).toHaveCount(0);
  await page.getByLabel('Account', { exact: true }).selectOption('saver');
  await page.getByRole('button', { name: 'Record statement balance', exact: true }).click();
  const checkpoint = page.getByTestId('checkpoint-form');
  await checkpoint.getByRole('textbox', { name: 'Closing balance £', exact: true }).fill('1500');
  await checkpoint.getByRole('button', { name: 'Save statement balance' }).click();
  await expect(balance(page)).toHaveText('£1,500.00');
  const checkpointId = data.snapshots.at(-1)!.id;
  await expect(page.getByTestId(`checkpoint-${checkpointId}`)).toContainText('£1,500.00');
  await page
    .getByRole('button', { name: `Remove checkpoint ${checkpointId}`, exact: true })
    .click();
  await page.getByRole('button', { name: 'Remove record' }).click();
  await expect(balance(page)).toHaveText('£1,000.00');
});

test('monthly shortcuts prefill the right account, remaining amount and date, with future months planned', async ({
  page,
}) => {
  const data = await mock(page);
  await page.getByLabel('Account', { exact: true }).selectOption('');
  await page.getByRole('tab', { name: 'Monthly funding' }).click();
  await page
    .getByRole('button', { name: 'Record deposit for Saver on 2026-09-01', exact: true })
    .click();
  let form = page.getByTestId('entry-form');
  await expect(form.getByLabel('Account', { exact: true })).toHaveValue('saver');
  await expect(form.getByRole('textbox', { name: 'Amount £', exact: true })).toHaveValue('250.00');
  await expect(form.locator('.unit-field-money').getByText('£', { exact: true })).toBeVisible();
  await expect(form.getByLabel('Payment date', { exact: true })).toHaveValue('2026-09-01');
  await expect(form.getByLabel('Planned payment')).not.toBeChecked();
  await form.getByRole('button', { name: 'Record payment', exact: true }).click();
  await expect(form).toHaveCount(0);
  expect(data.entries[0]?.contributedOn).toBe('2026-09-01');
  await expect(page.getByText('Funded', { exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: 'Record deposit for Saver on 2026-11-01', exact: true })
    .click();
  form = page.getByTestId('entry-form');
  await expect(form.getByLabel('Payment date', { exact: true })).toHaveValue('2026-11-01');
  await expect(form.getByLabel('Planned payment')).toBeChecked();
  await form.getByRole('button', { name: 'Record payment', exact: true }).click();
  await expect(form).toHaveCount(0);
  expect(data.entries[1]?.isPlanned).toBe(true);
  await expect(
    page.getByText('Calculated savings', { exact: true }).locator('..').locator('strong')
  ).toHaveText('£1,000.00');
});

test('CSV import previews errors and duplicates before saving, and exports filtered history', async ({
  page,
}) => {
  const data = await mock(page);
  await page.getByRole('button', { name: 'Import CSV' }).click();
  const form = page.getByTestId('import-form');
  await form
    .getByLabel('Or paste CSV')
    .fill('date,amount,type,note\n2026-09-02,10.01,deposit,first\n2026-02-30,20,deposit,invalid');
  await form.getByRole('button', { name: 'Preview import' }).click();
  await expect(form.getByText(/1 errors/)).toBeVisible();
  await expect(form.getByRole('button', { name: /^Import \d/ })).toBeDisabled();
  await form
    .getByLabel('Or paste CSV')
    .fill(
      'date,amount,type,note\n2026-09-02,10.01,deposit,first\n2026-09-02,10.01,deposit,first\n2026-09-03,0.51,interest,paid'
    );
  await form.getByRole('button', { name: 'Preview import' }).click();
  await expect(form.getByText(/1 possible duplicates/)).toBeVisible();
  await form.getByRole('button', { name: 'Import 2 payments' }).click();
  await expect(form).toHaveCount(0);
  expect(data.entries).toHaveLength(2);
  await expect(balance(page)).toHaveText('£1,010.52');
  await page.getByLabel('Search activity notes').fill('paid');
  await expect(page.getByText('1 matching movements')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export filtered' }).click();
  expect((await download).suggestedFilename()).toContain('finance-payments');
});

test('statement checkpoints, rates, monthly funding, themes and keyboard navigation remain usable', async ({
  page,
}, testInfo) => {
  await mock(page);
  await page.getByRole('tab', { name: 'Statement balances' }).click();
  await page.getByRole('button', { name: 'Add balance', exact: true }).click();
  const form = page.getByTestId('checkpoint-form');
  await form.getByRole('textbox', { name: 'Closing balance £', exact: true }).fill('1500');
  await form.getByRole('button', { name: 'Save statement balance' }).click();
  await expect(balance(page)).toHaveText('£1,500.00');
  await expect(page.getByText(/£500.00 unexplained difference/)).toBeVisible();
  await page.getByRole('tab', { name: 'Interest rates' }).click();
  await page.getByRole('button', { name: 'Add rate' }).click();
  await page.getByTestId('rate-form').getByRole('textbox', { name: 'AER %', exact: true }).fill('5.25');
  await page.getByTestId('rate-form').getByRole('button', { name: 'Save interest rate' }).click();
  await expect(page.getByText('5.25% AER', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Monthly funding' }).click();
  await expect(page.getByText('Due today', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Activity', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Monthly funding' })).toBeFocused();
  await page.getByTestId('theme-toggle').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.screenshot({ path: testInfo.outputPath('account-history.png'), fullPage: true });
});

test('payday deposits retain individual dates and plans, and totals follow note and tax-year filters', async ({
  page,
}, testInfo) => {
  const data = await mock(page, { payday: true });
  await expect(page.getByTestId('nav-activity')).toHaveText('Activity');
  await expect(page.getByTestId('nav-audit')).toHaveText('Audit & backups');
  await page.getByRole('button', { name: 'Payday deposits', exact: true }).click();
  const form = page.getByTestId('payday-form');
  await expect(form.getByRole('textbox', { name: 'Amount for Saver £', exact: true })).toHaveValue('250.00');
  await expect(form.getByLabel('Date for Second saver', { exact: true })).toHaveValue('2026-10-15');
  await expect(form.getByLabel('Plan Second saver', { exact: true })).toBeChecked();
  await form.getByRole('textbox', { name: 'Amount for Saver £', exact: true }).fill('1,250.5');
  await form.getByRole('button', { name: 'Save 2 deposits', exact: true }).click();
  await expect(form).toHaveCount(0);
  expect(data.entries).toHaveLength(2);
  expect(data.entries[0]).toMatchObject({
    amountPence: 125050,
    taxYear: '2026/27',
    isPlanned: false,
  });
  expect(data.entries[1]).toMatchObject({ amountPence: 10001, isPlanned: true });
  await expect(balance(page)).toHaveText('£2,250.50');
  await expect(page.getByTestId('activity-totals')).toContainText('£1,250.50');
  await page.getByLabel('Search activity notes').fill('not present');
  await expect(page.getByTestId('activity-totals')).not.toContainText('£1,250.50');
  await page.getByLabel('Search activity notes').fill('Payday');
  await page.getByLabel('Filter tax year').selectOption('2026/27');
  await expect(page.getByTestId('payment-list').locator('article')).toHaveCount(1);
  await page.getByLabel('Account', { exact: true }).selectOption('');
  await expect(page.getByTestId('activity-upcoming')).toContainText('Second saver');
  await page.getByRole('button', { name: 'Dismiss save notification' }).click();
  await page.getByRole('tab', { name: 'Activity', exact: true }).focus();
  await page.getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('activity-light.png'), fullPage: true });
  await page.getByTestId('theme-toggle').click();
  await page.getByRole('tab', { name: 'Activity', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Monthly funding' })).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'Activity', exact: true })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('activity-dark.png'), fullPage: true });
});

test('activity API errors have a working retry and an empty ledger has a first action', async ({
  page,
}) => {
  await mock(page, { failFirst: true });
  await expect(page.getByRole('alert')).toContainText('Could not load');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('activity-page')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record your first payment' })).toBeVisible();
});
