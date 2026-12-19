/* global process */
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60000,
  use: {
    baseURL: 'http://localhost:5173',
    browserName: 'chromium',
    headless: true,
    // Optional: use a system Chrome instead of Playwright's bundled browser.
    ...(process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : {}),
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173/ship-log-map/',
    reuseExistingServer: true,
    timeout: 30000,
  },
  reporter: 'list',
});
