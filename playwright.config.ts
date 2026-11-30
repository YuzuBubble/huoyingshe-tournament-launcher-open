import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: 'e2e.spec.ts',
  timeout: 120_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  outputDir: 'artifacts/test-results',
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:18787',
    channel: 'msedge',
    headless: true,
    actionTimeout: 15_000,
    viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node tests/e2e-server.mjs',
    url: 'http://127.0.0.1:18787/api/health',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
