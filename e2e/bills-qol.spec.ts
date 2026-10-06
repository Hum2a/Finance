import { expect, test } from '@playwright/test';
import {
  addCalendarDays,
  addCalendarMonths,
  billsWorkspaceSchema,
  londonDate,
} from '@finance/shared';
import { signIn } from './support/sign-in';

for (const theme of ['light', 'dark'] as const)
  test(`bill price plans, progress, reviews, templates and planning in ${theme}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(180000);
    test.skip(
      process.env.PLAYWRIGHT_NO_SERVER === '1',
      'Needs the isolated API'
    );
    await page.emulateMedia({
      reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference',
    });
    await signIn(page);
    if ((await page.locator('html').getAttribute('data-theme')) !== theme)
      await page.getByTestId('theme-toggle').click();
    const suffix = `${testInfo.project.name}-${theme}-${Date.now()}`,
      name = `QoL stream ${suffix}`,
      today = londonDate();
    const provider = await (
      await page.request.post('/api/providers', {
        data: { name: `QoL bank ${suffix}`, colour: '#22c55e', notes: null },
      })
    ).json();
    const account = await (
      await page.request.post('/api/accounts', {
        data: {
          providerId: provider.id,
          name: `QoL cash ${suffix}`,
          type: 'current_account',
          isIsa: false,
          isaType: null,
          openedOn: '2020-01-01',
        },
      })
    ).json();
    await page.getByTestId('nav-bills').click();
    const bills = page.getByTestId('bills');
    await bills.getByRole('button', { name: 'Add bill', exact: true }).click();
    const form = page.getByTestId('bill-form');
    await form.getByLabel('Name', { exact: true }).fill(name);
    await form.getByLabel('Type', { exact: true }).selectOption('subscription');
    await form
      .getByLabel('Last collection date (optional)', { exact: true })
      .fill(addCalendarMonths(today, 3));
    await form
      .getByLabel('Payment account or card', { exact: true })
      .selectOption(`account:${account.id}`);
    await form
      .getByRole('button', {
        name: 'Introductory prices & future changes',
        exact: true,
      })
      .click();
    await form
      .getByRole('button', {
        name: 'Quick setup: trial → offer → standard price',
        exact: true,
      })
      .click();
    await form.getByRole('textbox', { name: /^Introductory price/ }).fill('5');
    await form.getByRole('textbox', { name: /^Standard price/ }).fill('10');
    await form
      .getByRole('button', { name: 'Use this price plan', exact: true })
      .click();
    await expect(
      form.getByRole('textbox', { name: /^Expected amount/ })
    ).toHaveValue('5.00');
    await form
      .getByRole('textbox', { name: /^Price change 1 amount/ })
      .fill('bad');
    await form.getByRole('button', { name: 'Save bill', exact: true }).click();
    await expect(form).toBeVisible();
    await expect(form.getByRole('alert').last()).toContainText(
      'Correct the price changes'
    );
    await form
      .getByRole('textbox', { name: /^Price change 1 amount/ })
      .fill('10');
    await form.getByRole('button', { name: 'Save bill', exact: true }).click();
    await expect(form).toHaveCount(0);
    await bills.getByLabel('Search bills', { exact: true }).fill(name);
    await bills
      .getByRole('tab', { name: 'All commitments', exact: true })
      .click();
    const commitment = bills
      .locator('.bill-commitments > .bill-row')
      .filter({ hasText: name });
    await expect(commitment).toContainText('0 of 4 paid');
    await commitment
      .getByRole('button', { name: 'Manage & review', exact: true })
      .click();
    let dialog = page.getByRole('dialog', {
      name: `Manage ${name}`,
      exact: true,
    });
    await dialog
      .getByLabel('Review this commitment', { exact: true })
      .selectOption('1');
    await dialog
      .getByLabel('Next subscription review', { exact: true })
      .fill(today);
    await dialog
      .getByRole('button', { name: 'Save changes', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    const review = bills
      .locator('.bill-row')
      .filter({ hasText: name })
      .filter({ hasText: 'Still worth keeping?' });
    await expect(review).toBeVisible();
    await review.getByRole('button', { name: 'Keep it', exact: true }).click();
    await expect(review).toHaveCount(0);
    await bills.getByRole('tab', { name: 'Upcoming', exact: true }).click();
    const occurrence = bills
      .getByTestId('bill-occurrence')
      .filter({ hasText: name })
      .first();
    await occurrence
      .getByRole('button', { name: 'Record payment', exact: true })
      .click();
    const payment = page.getByTestId('bill-payment');
    await payment.getByRole('textbox', { name: /^Amount allocated/ }).fill('2');
    await payment
      .getByRole('checkbox', {
        name: 'This fully settles this occurrence, even if the amount differs',
        exact: true,
      })
      .uncheck();
    await payment
      .getByRole('button', { name: 'Confirm receipt', exact: true })
      .click();
    await expect(payment).toHaveCount(0);
    await bills
      .getByRole('tab', { name: 'All commitments', exact: true })
      .click();
    await expect(commitment).toContainText('1 partially paid');
    await expect(commitment).toContainText('£23.00 remaining');
    await bills.getByRole('tab', { name: 'Upcoming', exact: true }).click();
    await occurrence
      .getByRole('button', { name: 'Record payment', exact: true })
      .click();
    await payment.getByRole('textbox', { name: /^Amount allocated/ }).fill('3');
    await payment
      .getByRole('button', { name: 'Confirm receipt', exact: true })
      .click();
    await expect(payment).toHaveCount(0);
    await bills
      .getByRole('tab', { name: 'All commitments', exact: true })
      .click();
    await expect(commitment).toContainText('1 of 4 paid');
    await commitment
      .getByRole('button', { name: 'More options', exact: true })
      .click();
    await commitment
      .getByRole('button', { name: 'Save as template', exact: true })
      .click();
    dialog = page.getByRole('dialog', {
      name: 'Save a reusable template',
      exact: true,
    });
    await dialog
      .getByRole('button', { name: 'Save template', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await bills.getByRole('tab', { name: 'Templates', exact: true }).click();
    const template = bills
      .locator('.bill-row')
      .filter({ hasText: `${name} template` });
    await template
      .getByRole('button', { name: 'Edit template', exact: true })
      .click();
    await form.getByRole('textbox', { name: /^Expected amount/ }).fill('6');
    await form
      .getByRole('button', { name: 'Save template', exact: true })
      .click();
    await expect(form).toHaveCount(0);
    await template
      .getByRole('button', { name: 'Use template', exact: true })
      .click();
    dialog = page.getByRole('dialog', {
      name: `Use ${name} template`,
      exact: true,
    });
    const reused = `Reused plan ${suffix}`;
    await dialog.getByLabel('New bill name', { exact: true }).fill(reused);
    await dialog
      .getByLabel('New first collection', { exact: true })
      .fill(addCalendarDays(today, 1));
    await dialog
      .getByRole('button', { name: 'Continue to bill', exact: true })
      .click();
    await expect(form).toBeVisible();
    await expect(
      form.getByLabel('Payment account or card', { exact: true })
    ).toHaveValue('');
    await form.getByRole('button', { name: 'Save bill', exact: true }).click();
    await expect(form).toHaveCount(0);
    const saved = billsWorkspaceSchema.parse(
      await (await page.request.get('/api/bills')).json()
    );
    expect(saved.bills.find((b) => b.name === reused)).toBeTruthy();
    await bills.getByRole('tab', { name: 'Planning', exact: true }).click();
    await bills
      .locator('.bill-row')
      .filter({ has: page.getByText(name, { exact: true }) })
      .getByRole('button', { name: 'Compare plans', exact: true })
      .click();
    dialog = page.getByRole('dialog', {
      name: `Compare plans for ${name}`,
      exact: true,
    });
    await dialog
      .getByRole('textbox', { name: /^Monthly plan price/ })
      .fill('10');
    await dialog
      .getByRole('textbox', { name: /^Annual plan price/ })
      .fill('100');
    await expect(dialog).toContainText('Annual plan saves £20.00');
    await expect(dialog).toContainText('10 monthly payment(s)');
    await dialog
      .getByRole('button', { name: 'Remember comparison', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await bills
      .getByRole('button', { name: 'Plan collection dates', exact: true })
      .click();
    dialog = page.getByRole('dialog', {
      name: 'Plan collection dates',
      exact: true,
    });
    await dialog.getByLabel('Find commitments', { exact: true }).fill(name);
    await dialog.getByRole('checkbox', { name, exact: true }).check();
    await dialog.getByLabel('New collection day', { exact: true }).fill('22');
    await expect(dialog).toContainText('-22');
    await expect(dialog).toContainText('Next 12 months: 3 collection(s)');
    await expect(dialog).toContainText(/→ 2 collection\(s\)/);
    await dialog
      .getByRole('button', { name: 'Save arranged dates', exact: true })
      .click();
    await expect(dialog.getByRole('alert')).toContainText(
      'Confirm you arranged'
    );
    await dialog
      .getByRole('checkbox', {
        name: 'I arranged these collection dates with the providers.',
        exact: true,
      })
      .check();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath(`collection-preview-${theme}.png`),
      fullPage: false,
    });
    await dialog
      .getByRole('button', { name: 'Save arranged dates', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await bills
      .getByRole('button', {
        name: 'Preview cancellation savings',
        exact: true,
      })
      .click();
    dialog = page.getByRole('dialog', {
      name: 'Preview cancellation savings',
      exact: true,
    });
    await dialog.getByLabel('Find commitments', { exact: true }).fill(name);
    await dialog.getByRole('checkbox', { name, exact: true }).check();
    await expect(dialog).toContainText('1 unknown exit fee(s)');
    await dialog
      .getByRole('textbox', { name: `Exit fee for ${name} £`, exact: true })
      .fill('0');
    await expect(dialog).toContainText('Potential net saving:');
    await page.screenshot({
      path: testInfo.outputPath(`savings-preview-${theme}.png`),
      fullPage: false,
    });
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await bills
      .getByRole('tab', { name: 'All commitments', exact: true })
      .click();
    await commitment
      .getByRole('button', { name: 'Quick actions', exact: true })
      .click();
    dialog = page.getByRole('dialog', {
      name: `Quick actions for ${name}`,
      exact: true,
    });
    await dialog.getByLabel('Remaining collections', { exact: true }).fill('2');
    await expect(dialog).toContainText('Final collection:');
    await dialog
      .getByRole('button', { name: 'Save this action', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await commitment
      .getByRole('button', { name: 'Quick actions', exact: true })
      .click();
    await dialog.getByLabel('Action', { exact: true }).selectOption('skip');
    await dialog
      .getByRole('button', { name: 'Save this action', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(commitment).toContainText('1 skipped');
    await commitment
      .getByRole('button', { name: 'Quick actions', exact: true })
      .click();
    await dialog.getByLabel('Action', { exact: true }).selectOption('pause');
    await dialog.getByLabel('Months to pause', { exact: true }).fill('1');
    await dialog
      .getByRole('button', { name: 'Save this action', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(commitment).toContainText('Pause configured');
    await commitment
      .getByRole('button', { name: 'Manage & review', exact: true })
      .click();
    dialog = page.getByRole('dialog', { name: `Manage ${name}`, exact: true });
    await dialog
      .getByRole('button', { name: 'I requested cancellation', exact: true })
      .click();
    await dialog.getByLabel('Follow up on', { exact: true }).fill(today);
    await dialog
      .getByRole('button', { name: 'Save changes', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    const followup = bills
      .locator('.bill-row')
      .filter({ hasText: name })
      .filter({ hasText: 'Follow up cancellation' });
    await expect(followup).toBeVisible();
    await followup.getByRole('button', { name: 'Review', exact: true }).click();
    await dialog
      .getByRole('button', { name: 'Provider confirmed', exact: true })
      .click();
    await dialog
      .getByRole('button', { name: 'Save changes', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(followup).toHaveCount(0);
    await bills.getByRole('tab', { name: 'Review', exact: true }).click();
    const charges = bills.locator('section').filter({
      has: page.getByRole('heading', {
        name: 'Charges after cancellation',
        exact: true,
      }),
    });
    await expect(charges).toContainText(name);
    await charges
      .locator('.bill-row')
      .filter({ hasText: name })
      .first()
      .getByRole('button', { name: 'Dismiss charge', exact: true })
      .click();
    await expect(
      charges.locator('.bill-row').filter({ hasText: name })
    ).toHaveCount(1);
    const final = billsWorkspaceSchema.parse(
      await (await page.request.get('/api/bills')).json()
    );
    const bill = final.bills.find((b) => b.name === name)!;
    expect(
      final.revisions
        .filter((r) => r.billId === bill.id)
        .every((r) => r.config.cancellation === 'confirmed')
    ).toBe(true);
    expect(
      final.allocations.filter(
        (a) =>
          final.overrides.find((o) => o.id === a.occurrenceId)?.billId ===
          bill.id
      )
    ).toHaveLength(2);
    await expect(page.locator('body')).toHaveJSProperty(
      'scrollWidth',
      await page.locator('body').evaluate((el) => el.clientWidth)
    );
  });
