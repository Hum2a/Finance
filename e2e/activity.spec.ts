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
async function mock(page: Page) {
  const data = fixture();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (path === '/api/me')
      return route.fulfill({ json: { user: { id: 'owner', email: 'owner@example.com' } } });
    if (path === '/api/activity') return route.fulfill({ json: data });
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
      const input = request.postDataJSON();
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
    if (path === '/api/rates' && method === 'POST') {
      const input = request.postDataJSON();
      const record = { ...input, id: crypto.randomUUID(), userId: 'owner' };
      data.rates.push(record);
      return route.fulfill({ json: record });
    }
    return route.fulfill({ status: 404, json: { error: 'Not mocked' } });
  });
  await page.goto('/activity?account=saver');
  await expect(page.getByTestId('activity-page')).toBeVisible();
  return data;
}
async function payment(page: Page, amount: string, date: string, note: string) {
  await page.getByRole('button', { name: 'Record payment', exact: true }).click();
  const form = page.getByTestId('entry-form');
  await form.getByLabel('Amount (£)', { exact: true }).fill(amount);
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
  await page.getByTestId('entry-form').getByLabel('Amount (£)').fill('100.01');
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
  await page.getByRole('button', { name: 'Mark received', exact: true }).click();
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
  await form.getByLabel('To account').selectOption('isa');
  await expect(form.getByText(/receiving payment is a new ISA subscription/)).toBeVisible();
  await form.getByLabel('Transfer amount (£)').fill('100');
  await form.getByRole('button', { name: 'Save transfer' }).click();
  await expect(balance(page)).toHaveText('£900.00');
  expect(data.entries).toHaveLength(2);
  expect(data.entries[1]?.isaTreatment).toBe('subscription');
  await page.getByLabel('Account', { exact: true }).selectOption('');
  await expect(
    page.getByText('Calculated savings', { exact: true }).locator('..').locator('strong')
  ).toHaveText('£1,000.00');
  await expect(
    page.getByText('Net new funding', { exact: true }).locator('..').locator('strong')
  ).toHaveText('£0.00');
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
  await expect(form.getByLabel('Amount (£)', { exact: true })).toHaveValue('£250.00');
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
  await page.getByLabel('Search payments').fill('paid');
  await expect(page.getByText('1 matching payments')).toBeVisible();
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
  await form.getByLabel('Closing balance (£)').fill('1500');
  await form.getByRole('button', { name: 'Save statement balance' }).click();
  await expect(balance(page)).toHaveText('£1,500.00');
  await expect(page.getByText(/£500.00 unexplained difference/)).toBeVisible();
  await page.getByRole('tab', { name: 'Interest rates' }).click();
  await page.getByRole('button', { name: 'Add rate' }).click();
  await page.getByTestId('rate-form').getByLabel('AER (%)').fill('5.25');
  await page.getByTestId('rate-form').getByRole('button', { name: 'Save interest rate' }).click();
  await expect(page.getByText('5.25% AER', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Monthly funding' }).click();
  await expect(page.getByText('Due today', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Payments', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Monthly funding' })).toBeFocused();
  await page.getByTestId('theme-toggle').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.screenshot({ path: testInfo.outputPath('account-history.png'), fullPage: true });
});
