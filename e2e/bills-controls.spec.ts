import { expect, test } from '@playwright/test';
import {
  addCalendarDays,
  addCalendarMonths,
  billOccurrences,
  billsWorkspaceSchema,
  londonDate,
} from '@finance/shared';
import { signIn } from './support/sign-in';

for (const theme of ['light', 'dark'] as const)
  test(`bill reminders, changing instalments and end dates in ${theme}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120000);
    test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'Needs isolated API');
    await page.emulateMedia({ reducedMotion: theme === 'dark' ? 'reduce' : 'no-preference' });
    await signIn(page);
    if ((await page.locator('html').getAttribute('data-theme')) !== theme)
      await page.getByTestId('theme-toggle').click();
    const name = `Controlled bills ${testInfo.project.name} ${theme} ${Date.now()}`,
      today = londonDate();
    await page.getByTestId('nav-bills').click();
    const bills = page.getByTestId('bills');
    await bills.getByRole('button', { name: 'Add bill', exact: true }).click();
    const form = page.getByTestId('bill-form');
    await form.getByLabel('Name', { exact: true }).fill(name);
    await form.getByLabel('Type', { exact: true }).selectOption('subscription');
    await form.getByRole('textbox', { name: /^Expected amount/ }).fill('100');
    await form.getByLabel('Frequency', { exact: true }).selectOption('dates');
    await form.getByRole('button', { name: 'Build an instalment plan', exact: true }).click();
    await form.getByLabel('Number of instalments', { exact: true }).fill('3');
    await form
      .getByLabel('Change per instalment', { exact: true })
      .selectOption('decrease_percent');
    await form.getByRole('textbox', { name: /^Change each time/ }).fill('10');
    await expect(form.getByRole('status')).toContainText('£81.00');
    await form.getByRole('button', { name: 'Use this instalment plan', exact: true }).click();
    const dates = form.getByRole('textbox', { name: /^Instalments —/ });
    await expect(dates).toHaveValue(
      `${today},100.00\n${addCalendarMonths(today, 1)},90.00\n${addCalendarMonths(today, 2)},81.00`,
    );
    await form.getByRole('button', { name: 'Adjust amounts', exact: true }).click();
    await form.getByLabel('Adjustment method', { exact: true }).selectOption('split_total');
    await form.getByRole('textbox', { name: /^Adjustment value/ }).fill('100');
    await form.getByRole('button', { name: 'Apply to draft amounts', exact: true }).click();
    await expect(dates).toHaveValue(
      `${today},33.34\n${addCalendarMonths(today, 1)},33.33\n${addCalendarMonths(today, 2)},33.33`,
    );
    // Each final amount remains manually editable after a bulk adjustment.
    await dates.fill(
      `${today},33.34\n${addCalendarMonths(today, 1)},33.33\n${addCalendarMonths(today, 2)},25.00`,
    );
    await form
      .getByLabel('Last collection date (optional)', { exact: true })
      .fill(addCalendarMonths(today, 1));
    await form
      .getByRole('button', { name: 'Cancellation & deadline reminders', exact: true })
      .click();
    await form
      .getByLabel('Cancellation reminder date', { exact: true })
      .fill(addCalendarDays(today, 3));
    await form.getByLabel('Cancellation reminder lead time (days)', { exact: true }).fill('3');
    await page.screenshot({ path: testInfo.outputPath(`bill-plan-${theme}.png`), fullPage: true });
    await form.getByRole('button', { name: 'Save bill', exact: true }).click();
    await expect(form).toHaveCount(0);
    await bills.getByLabel('Search bills', { exact: true }).fill(name);
    const reminder = bills
      .locator('.bills-list .bill-row')
      .filter({ hasText: 'Cancel-by' })
      .filter({ hasText: name });
    await expect(reminder).toHaveCount(1);
    await reminder.getByLabel('Snooze through', { exact: true }).fill(addCalendarDays(today, 1));
    await reminder.getByRole('button', { name: 'Snooze until chosen date', exact: true }).click();
    await expect(reminder).toHaveCount(0);
    await bills.getByLabel('Show snoozed and dismissed reminders', { exact: true }).check();
    await expect(reminder).toContainText('Snoozed through');
    await reminder.getByRole('button', { name: 'Restore reminder', exact: true }).click();
    await expect(reminder).not.toContainText('Snoozed through');
    await reminder.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(reminder).toContainText('Dismissed');
    await reminder.getByRole('button', { name: 'Restore reminder', exact: true }).click();
    await reminder.getByRole('button', { name: 'Configure reminders', exact: true }).click();
    const editor = page.getByTestId('bill-reminders');
    await page.screenshot({
      path: testInfo.outputPath(`bill-reminders-${theme}.png`),
      fullPage: true,
    });
    await editor.getByLabel('Cancellation reminders enabled', { exact: true }).uncheck();
    await editor.getByRole('button', { name: 'Save reminders', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await expect(reminder).toHaveCount(0);
    await bills.getByRole('tab', { name: 'All commitments', exact: true }).click();
    const commitment = bills
      .locator('.bill-row')
      .filter({ hasText: name })
      .filter({ has: page.getByRole('button', { name: 'Reminders', exact: true }) });
    await commitment.getByRole('button', { name: 'Reminders', exact: true }).click();
    await editor.getByLabel('Cancellation reminders enabled', { exact: true }).check();
    await editor.getByRole('button', { name: 'Save reminders', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await expect(reminder).toHaveCount(1);
    await expect(commitment).toContainText(`Last collection date: ${addCalendarMonths(today, 1)}`);
    const saved = billsWorkspaceSchema.parse(await (await page.request.get('/api/bills')).json());
    const bill = saved.bills.find((b) => b.name === name)!;
    const occurrences = billOccurrences(saved, today, addCalendarMonths(today, 3), today).filter(
      (o) => o.billId === bill.id,
    );
    expect(occurrences.map((o) => o.amountPence)).toEqual([3334, 3333]);
    expect(
      saved.allocations.filter((a) => occurrences.some((o) => o.id === a.occurrenceId)),
    ).toHaveLength(0);
    const download = page.waitForEvent('download');
    await bills.getByRole('button', { name: 'Calendar export', exact: true }).click();
    expect((await download).suggestedFilename()).toBe('finance-bills.ics');
    // Verify an individual percentage correction changes one instalment only.
    await bills.getByRole('tab', { name: 'Upcoming', exact: true }).click();
    const collection = bills.getByTestId('bill-occurrence').filter({ hasText: name }).first();
    await collection.getByRole('button', { name: 'More', exact: true }).click();
    await collection.getByRole('button', { name: 'Edit occurrence', exact: true }).click();
    const occurrenceEditor = page.getByRole('dialog', { name: 'Edit this occurrence' });
    await occurrenceEditor.getByRole('button', { name: 'Adjust amounts', exact: true }).click();
    await occurrenceEditor
      .getByLabel('Adjustment method', { exact: true })
      .selectOption('increase_percent');
    await occurrenceEditor.getByRole('textbox', { name: /^Adjustment value/ }).fill('10');
    await occurrenceEditor
      .getByRole('button', { name: 'Apply to draft amounts', exact: true })
      .click();
    await occurrenceEditor.getByRole('button', { name: 'Save occurrence', exact: true }).click();
    await expect(occurrenceEditor).toHaveCount(0);
    const corrected = billsWorkspaceSchema.parse(
      await (await page.request.get('/api/bills')).json(),
    );
    expect(
      billOccurrences(corrected, today, addCalendarMonths(today, 3), today)
        .filter((o) => o.billId === bill.id)
        .map((o) => o.amountPence),
    ).toEqual([3667, 3333]);
    await bills.getByRole('tab', { name: 'All commitments', exact: true }).click();
    // Verify keyboard focus and cancelled pointer presses in both motion modes.
    const button = commitment.getByRole('button', { name: 'Reminders', exact: true });
    if (testInfo.project.name === 'desktop') {
      await button.scrollIntoViewIfNeeded();
      const box = (await button.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(1, 1);
      await page.mouse.up();
      await expect(editor).toHaveCount(0);
    } else {
      await button.tap();
      await expect(editor).toBeVisible();
      await editor.getByRole('button', { name: 'Close', exact: true }).tap();
    }
    await button.focus();
    await expect(button).toBeFocused();
    await button.press('Enter');
    await expect(editor).toBeVisible();
    await editor.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(button).toBeFocused();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`bill-controls-${theme}.png`),
      fullPage: true,
    });
  });
