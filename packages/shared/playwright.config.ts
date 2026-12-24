import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for iOS editor e2e tests
 */
export default defineConfig({
  testDir: './src/__tests__',
  testMatch: '**/*.e2e.test.ts',

  // Run tests in files in parallel
  fullyParallel: true,

  // Fail the build on CI if you accidentally left test.only in the source code
  forbidOnly: !!process.env.CI,

  // Retry on CI only
  retries: process.env.CI ? 2 : 0,

  // Reporter to use
  reporter: 'list',

  use: {
    // Base URL to use in actions like `await page.goto('/')`
    // Not used since we're loading file:// URLs directly

    // Collect trace when retrying the failed test
    trace: 'on-first-retry',

    // Screenshot on failure
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },

    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],

  // Run your local dev server before starting the tests
  // Not needed since we're using static HTML files
  // webServer: {
  //   command: 'npm run start',
  //   url: 'http://127.0.0.1:3000',
  //   reuseExistingServer: !process.env.CI,
  // },
});
