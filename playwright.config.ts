import { defineConfig, devices } from '@playwright/test';

const webUrl = `http://127.0.0.1:${process.env.FINANCE_E2E_WEB_PORT ?? 5173}`;
const apiUrl = `http://127.0.0.1:${process.env.FINANCE_E2E_API_PORT ?? 8787}`;

export default defineConfig({
  testDir: './e2e',
  outputDir: process.env.FINANCE_E2E_WEB_PORT ? `test-results/port-${process.env.FINANCE_E2E_WEB_PORT}` : 'test-results',
  fullyParallel: !process.env.CI,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL: webUrl,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'mobile',
      use: {
        ...devices['Pixel 7'],
        hasTouch: true,
      },
    },
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
      },
    },
  ],
  webServer: process.env.PLAYWRIGHT_NO_SERVER
    ? undefined
    : [
    {
      command: 'npm run build -w @finance/shared -w @finance/db && npx tsx apps/api/src/e2e-server.ts',
      url: `${apiUrl}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: process.env.FINANCE_E2E_WEB_PORT
        ? `npm exec -w @finance/web -- vite --host 127.0.0.1 --port ${process.env.FINANCE_E2E_WEB_PORT} --strictPort`
        : 'npm run dev:web',
      url: webUrl,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    ],
});
