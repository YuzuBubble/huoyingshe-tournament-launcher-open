import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests', testMatch: 'spectator.spec.ts', timeout: 90_000,
  expect: { timeout: 12_000 }, workers: 1, retries: 0, reporter: [['list']],
  outputDir: 'artifacts/private/spectator-test-results',
  use: { baseURL: 'http://127.0.0.1:18789', channel: 'msedge', headless: true,
    viewport: { width: 390, height: 844 }, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: 'node tests/spectator-server.mjs', url: 'http://127.0.0.1:18789/api/health',
    reuseExistingServer: false, timeout: 30_000 },
});
