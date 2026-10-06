import { expect, test } from '@playwright/test';
import { signIn } from './support/sign-in';

// WebAuthn cannot use an IP address as the relying party, so passkeys run on localhost.
const local = `http://localhost:${process.env.FINANCE_E2E_WEB_PORT ?? 5173}`;

test('the web app manifest and offline page are served', async ({ request }) => {
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBe(true);
  const body = (await manifest.json()) as { display: string; name: string; icons: { purpose: string }[] };
  expect(body).toMatchObject({ display: 'standalone', name: 'Finance' });
  expect(body.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
  const offline = await request.get('/offline.html');
  expect(await offline.text()).toContain("You're offline");
});

test('register a passkey after an email code, then sign in with it', async ({ page, browserName }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop' || browserName !== 'chromium', 'Chromium virtual authenticator');
  test.skip(process.env.PLAYWRIGHT_NO_SERVER === '1', 'needs the e2e API');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  await signIn(page, local);

  await page.goto(`${local}/settings`);
  const settings = page.getByTestId('passkey-settings');
  const before = await settings.getByTestId('passkey-row').count();
  await settings.getByTestId('passkey-name').fill('Test laptop');
  await settings.getByTestId('passkey-add').click();
  await expect(settings.getByRole('status')).toContainText('Passkey added');
  await expect(settings.getByTestId('passkey-row')).toHaveCount(before + 1);
  await expect(settings.getByTestId('passkey-list')).toContainText('Test laptop');

  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByTestId('login-email')).toBeVisible();
  await page.getByTestId('login-passkey').click();
  await expect(page.getByTestId('sheet')).toBeVisible();

  const audit = (await (await page.request.get(`${local}/api/audit`)).json()) as {
    events: { action: string; detail: { method?: string } | null }[];
  };
  expect(audit.events.some((event) => event.action === 'passkey_added')).toBe(true);
  expect(audit.events.some((event) => event.action === 'login' && event.detail?.method === 'passkey')).toBe(true);
});
