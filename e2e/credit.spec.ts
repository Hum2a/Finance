import { expect, test, type Page } from '@playwright/test';
import {
  accountCreateSchema,
  accountSchema,
  creditCardSchema,
  creditEntrySchema,
  creditOverviewSchema,
  creditStatementSchema,
} from '../packages/shared/src/index';

async function mock(page: Page) {
  const createdAt = '2026-09-01T12:00:00Z';
  const card = creditCardSchema.parse({
    id: 'everyday',
    userId: 'owner',
    createdAt,
    name: 'Everyday',
    issuer: 'American Express',
    network: 'amex',
    creditLimitPence: 300000,
    openedOn: '2026-09-01',
    openingRecordedOn: '2026-09-01',
    openingBalancePence: 10000,
    purchaseAprBps: 2490,
  });
  const data = creditOverviewSchema.parse({
    asOf: '2026-10-01',
    cards: [
      card,
      {
        ...card,
        id: 'backup',
        name: 'Backup',
        issuer: 'Barclaycard',
        network: 'visa',
        openingBalancePence: 0,
      },
    ],
    entries: [],
    statements: [
      creditStatementSchema.parse({
        id: 'statement',
        userId: 'owner',
        createdAt,
        cardId: card.id,
        statementOn: '2026-09-30',
        dueOn: '2026-10-10',
        balancePence: 10000,
        minimumPence: 2000,
      }),
    ],
    accounts: [
      accountSchema.parse({
        ...accountCreateSchema.parse({
          providerId: 'chase',
          name: 'Cash',
          type: 'current_account',
          isIsa: false,
          isaType: null,
          openedOn: '2026-09-01',
        }),
        id: 'cash',
        userId: 'owner',
        createdAt,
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
  });
  const cash = new Map<string, number>();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/**', async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname,
      method = request.method();
    if (path === '/api/me')
      return route.fulfill({ json: { user: { id: 'owner', email: 'owner@example.com' } } });
    if (path === '/api/penny-challenges/catch-up')
      return route.fulfill({ json: { completed: true } });
    if (path === '/api/credit' && method === 'GET') return route.fulfill({ json: data });
    if (path === '/api/credit/cards' && method === 'POST') {
      const input = request.postDataJSON();
      const saved = creditCardSchema.parse({
        id: input.id,
        userId: 'owner',
        createdAt,
        ...input.card,
      });
      data.cards.push(saved);
      return route.fulfill({ status: 201, json: saved });
    }
    if (path.startsWith('/api/credit/cards/')) {
      const id = path.split('/')[4],
        row = data.cards.find((item) => item.id === id)!;
      if (method === 'DELETE') row.archivedAt = createdAt;
      else if (path.endsWith('/restore')) row.archivedAt = null;
      else Object.assign(row, request.postDataJSON());
      return route.fulfill({ json: row });
    }
    const put = (id: string, input: unknown) => {
      const saved = creditEntrySchema.parse({
        id,
        userId: 'owner',
        createdAt,
        ...(input as object),
      });
      cash.delete(id);
      if (saved.fundingAccountId) {
        saved.contributionId = `cash:${id}`;
        cash.set(id, saved.amountPence);
      }
      data.entries = [...data.entries.filter((entry) => entry.id !== id), saved];
      return saved;
    };
    if (path === '/api/credit/entries/bulk') {
      const input = request.postDataJSON();
      return route.fulfill({
        status: 201,
        json: input.entries.map((item: { id: string; entry: unknown }) => put(item.id, item.entry)),
      });
    }
    if (path.startsWith('/api/credit/entries/')) {
      const id = path.split('/').at(-1)!;
      if (method === 'DELETE') {
        data.entries = data.entries.filter((item) => item.id !== id);
        cash.delete(id);
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: put(id, request.postDataJSON()) });
    }
    if (path.startsWith('/api/credit/statements/')) {
      const id = path.split('/').at(-1)!;
      const saved = creditStatementSchema.parse({
        ...request.postDataJSON(),
        id,
        userId: 'owner',
        createdAt,
      });
      data.statements = [...data.statements.filter((item) => item.id !== id), saved];
      return route.fulfill({ json: saved });
    }
    if (path === '/api/credit/transfers') {
      const input = request.postDataJSON();
      const entries = [
        put(`${input.id}:out`, {
          cardId: input.fromCardId,
          kind: 'transfer_out',
          amountPence: -input.amountPence,
          postedOn: input.sentOn,
          transferId: input.id,
        }),
        put(`${input.id}:in`, {
          cardId: input.toCardId,
          kind: 'transfer_in',
          amountPence: input.amountPence,
          postedOn: input.receivedOn,
          transferId: input.id,
        }),
      ];
      if (input.feePence)
        entries.push(
          put(`${input.id}:fee`, {
            cardId: input.toCardId,
            kind: 'fee',
            amountPence: input.feePence,
            postedOn: input.receivedOn,
            transferId: input.id,
          })
        );
      return route.fulfill({ status: 201, json: entries });
    }
    return route.fulfill({ status: 404, json: { error: `Unexpected request: ${path}` } });
  });
  return { data, cash };
}

test('issuer selection, exact spending, pending confirmation and retained archived debt', async ({
  page,
}, testInfo) => {
  const { data } = await mock(page);
  await page.goto('/cards');
  await page.getByRole('button', { name: 'Add credit card', exact: true }).click();
  const cardForm = page.getByTestId('credit-card-form');
  const activityForm = cardForm.locator('form.activity-form');
  await expect
    .poll(() =>
      activityForm.evaluate((node) => ({
        overflows: node.scrollHeight > node.clientHeight + 8,
        scrollable: getComputedStyle(node).overflowY === 'auto',
      })),
    )
    .toEqual({ overflows: true, scrollable: true });
  await activityForm.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect.poll(() => activityForm.evaluate((node) => node.scrollTop)).toBeGreaterThan(40);
  await expect(cardForm.getByRole('button', { name: 'Add card', exact: true })).toBeInViewport();
  await cardForm.getByTestId('bank-picker').click();
  await page.getByRole('combobox', { name: 'Search banks' }).fill('amex');
  await page
    .locator('[cmdk-list]')
    .getByRole('option', { name: 'American Express', exact: true })
    .click();
  await cardForm.getByLabel('Card name', { exact: true }).fill('New spending card');
  await cardForm.getByRole('textbox', { name: 'Credit limit £', exact: true }).fill('3000');
  await cardForm.getByRole('textbox', { name: 'Purchase APR %', exact: true }).fill('24.9');
  await cardForm.getByLabel('Last four digits (optional)').fill('1234');
  await expect(cardForm.getByLabel('Card network')).toHaveValue('amex');
  await cardForm.getByRole('button', { name: 'Add card', exact: true }).click();
  await expect(cardForm).not.toBeVisible();
  const id = data.cards.at(-1)!.id;
  await page.getByLabel('View card', { exact: true }).selectOption(id);
  const debt = page.getByTestId(`credit-debt-${id}`);
  await page.getByRole('button', { name: 'Record activity', exact: true }).click();
  const form = page.getByTestId('credit-entry-form');
  await form.getByRole('textbox', { name: 'Amount £', exact: true }).fill('10.01');
  await form.getByLabel('Merchant (optional)').fill('Coffee Shop');
  await form.getByLabel('Category (optional)').fill('Dining');
  await form.getByRole('button', { name: 'Save movement' }).click();
  await expect(debt).toHaveText('£10.01');
  const purchaseId = data.entries.at(-1)!.id;
  await page.getByRole('button', { name: 'Record activity', exact: true }).click();
  await form.getByRole('textbox', { name: 'Amount £', exact: true }).fill('5');
  await form.getByLabel('Movement status').selectOption('pending');
  await form.getByRole('button', { name: 'Save movement' }).click();
  await expect(debt).toHaveText('£10.01');
  const pendingId = data.entries.at(-1)!.id;
  await page
    .getByRole('button', { name: `Confirm card movement ${pendingId}`, exact: true })
    .click();
  await form.getByRole('button', { name: 'Save movement' }).click();
  await expect(debt).toHaveText('£15.01');
  await page.getByRole('button', { name: `Edit card movement ${purchaseId}`, exact: true }).click();
  await form.getByRole('textbox', { name: 'Amount £', exact: true }).fill('20.01');
  await form.getByRole('button', { name: 'Save movement' }).click();
  await expect(debt).toHaveText('£25.01');
  await page
    .getByRole('button', { name: `Remove card movement ${pendingId}`, exact: true })
    .click();
  await page.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(debt).toHaveText('£20.01');
  await page.getByRole('button', { name: 'Archive card New spending card' }).click();
  await page.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(page.getByRole('button', { name: 'Restore', exact: true })).toBeVisible();
  await expect(debt).toHaveText('£20.01');
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Archive card New spending card' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export card history' }).click();
  expect((await download).suggestedFilename()).toContain('finance-credit-cards');
  await page.getByRole('tab', { name: 'Card activity' }).focus();
  await page
    .getByRole('heading', { name: 'New spending card.', exact: true })
    .scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true
  );
  await page.screenshot({ path: testInfo.outputPath('credit-light.png'), fullPage: true });
  await page.getByRole('button', { name: /Switch to dark/ }).click();
  await page.getByRole('tab', { name: 'Card activity' }).focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('heading', { name: 'Explore a fixed repayment' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('credit-dark.png'), fullPage: true });
});

test('linked repayment edits, authoritative statements, paired transfers and CSV preview', async ({
  page,
}) => {
  const { data, cash } = await mock(page);
  await page.goto('/cards?card=everyday');
  const debt = page.getByTestId('credit-debt-everyday');
  await page.getByRole('button', { name: 'Repay', exact: true }).click();
  const form = page.getByTestId('credit-entry-form');
  await form.getByLabel('Paid from cash account').selectOption('cash');
  await form.getByRole('button', { name: 'Save repayment' }).click();
  await expect(debt).toHaveText('£80.00');
  const paymentId = data.entries.at(-1)!.id;
  expect(cash.get(paymentId)).toBe(-2000);
  await page.getByRole('button', { name: `Edit card movement ${paymentId}` }).click();
  await form.getByRole('textbox', { name: 'Amount £', exact: true }).fill('25');
  await form.getByRole('button', { name: 'Save movement' }).click();
  await expect(debt).toHaveText('£75.00');
  expect(cash.get(paymentId)).toBe(-2500);
  await page.getByRole('button', { name: `Remove card movement ${paymentId}` }).click();
  await page.getByRole('button', { name: 'Confirm removal' }).click();
  await expect(debt).toHaveText('£100.00');
  expect(cash.has(paymentId)).toBe(false);
  await page.getByRole('tab', { name: 'Statements & payments' }).click();
  await page.getByRole('button', { name: 'Edit statement statement' }).click();
  const statement = page.getByTestId('credit-statement-form');
  await statement.getByRole('textbox', { name: 'Statement amount owed £', exact: true }).fill('50');
  await statement.getByLabel(/^Issuer minimum payment/).fill('5');
  await statement.getByRole('button', { name: 'Save statement' }).click();
  await expect(debt).toHaveText('£50.00');
  await expect(page.getByTestId('credit-statement-statement')).toContainText('£50.00');
  await page.getByRole('tab', { name: 'Card activity' }).click();
  await page.getByRole('button', { name: 'Balance transfer', exact: true }).click();
  const transfer = page.getByTestId('credit-transfer-form');
  await transfer.getByLabel('To card (debt received)').selectOption('backup');
  await transfer.getByRole('textbox', { name: 'Balance transferred £', exact: true }).fill('50');
  await transfer.getByRole('textbox', { name: 'Transfer fee £', exact: true }).fill('1');
  await transfer.getByRole('button', { name: 'Save balance transfer' }).click();
  await expect(debt).toHaveText('£0.00');
  await page.getByLabel('View card', { exact: true }).selectOption('backup');
  await expect(page.getByTestId('credit-debt-backup')).toHaveText('£51.00');
  await page.getByRole('button', { name: 'Import card CSV' }).click();
  const importer = page.getByTestId('credit-import-form');
  await importer.getByLabel('Or paste card CSV').fill('date,amount,type\n2026-10-01,0.01,interest');
  await importer.getByRole('button', { name: /Preview/ }).click();
  await importer.getByRole('button', { name: 'Import 1 movements' }).click();
  await expect(page.getByTestId('credit-debt-backup')).toHaveText('£51.01');
  await page.getByRole('tab', { name: 'Spending & payoff' }).click();
  await expect(page.locator('.funding-analytics-values')).toContainText('£0.01');
  await page.getByRole('textbox', { name: 'Monthly repayment £', exact: true }).fill('25');
  await page.getByRole('textbox', { name: 'APR for this estimate %', exact: true }).fill('0');
  await expect(page.locator('.credit-plan-result')).toContainText('3');
});
