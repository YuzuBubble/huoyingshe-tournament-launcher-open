import { defineConfig, devices } from '@playwright/test';

// Desktop WebKit checks browser behavior; game handoff and iOS prompts still need a real iPhone.
export default defineConfig({
  testDir: './tests',
  testMatch: 'ios-*.spec.ts',
  timeout: 90_000,
  expect: { timeout: 12_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  outputDir: 'artifacts/private/ios-web-test-results',
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:18787',
    headless: true,
    actionTimeout: 15_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'webkit-iphone', use: { ...devices['iPhone 13'], browserName: 'webkit' } },
    { name: 'edge-mobile', use: { ...devices['iPhone 13'], browserName: 'chromium', channel: 'msedge' } },
  ],
  webServer: {
    command: 'node tests/e2e-server.mjs',
    url: 'http://127.0.0.1:18787/api/health',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
