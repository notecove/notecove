import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts', // Only match .spec.ts files, not __tests__/*.test.ts
  testIgnore: ['**/capture-screenshots.spec.ts'], // Has its own screenshot.config.ts
  timeout: 90000, // Increase to 90 seconds for Electron app with database initialization
  fullyParallel: true, // Run tests in parallel across files
  forbidOnly: !!process.env.CI,
  // Retry flaky tests - 2 retries in CI, 1 locally for stability tracking
  retries: process.env.CI ? 2 : 1,
  workers: process.env.CI ? 3 : 4, // Use 4 workers locally, 2 in CI for stability
  // Use multiple reporters: list for console output, stability for metrics
  reporter: [['list'], ['./e2e/utils/stability-reporter.ts']],
  use: {
    // Capture trace on first retry for debugging
    trace: 'on-first-retry',
    // Capture screenshot on failure
    screenshot: 'only-on-failure',
    // Capture video on retry for debugging flaky tests
    video: 'on-first-retry',
  },
  // Output directory for test artifacts
  outputDir: 'test-results',
  // Clear macOS saved application state before/after tests to prevent crash dialogs
  globalSetup: require.resolve('./e2e/global-setup.ts'),
  globalTeardown: require.resolve('./e2e/global-teardown.ts'),
  projects: [
    {
      // iOS tests invoke xcodebuild on the same simulator and MUST run serially
      // to avoid conflicts between concurrent xcodebuild invocations.
      name: 'ios',
      testMatch: '**/ios-*.spec.ts',
      fullyParallel: false,
      workers: 1,
    },
    {
      // nearby-sync tests use the real MultipeerConnectivity/Bonjour addon, a shared
      // local-network resource. Running them concurrently with the rest of the parallel
      // "desktop" pool causes peer discovery to intermittently exceed its normal 2-15s
      // range (see nearby-sync.spec.ts's timing comment), the same class of problem the
      // "ios" project isolates xcodebuild for.
      name: 'nearby-sync',
      testMatch: '**/nearby-sync.spec.ts',
      fullyParallel: false,
      workers: 1,
    },
    {
      // All other E2E tests run in parallel
      name: 'desktop',
      testIgnore: ['**/ios-*.spec.ts', '**/capture-screenshots.spec.ts', '**/nearby-sync.spec.ts'],
    },
  ],
});
