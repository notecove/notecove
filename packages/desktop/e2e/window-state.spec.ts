/**
 * E2E tests for Window State Restoration
 *
 * Tests that window positions, sizes, and states are preserved across app restarts.
 *
 * @see plans/retain-note-state/PLAN.md
 */

import {
  test,
  expect,
  electron,
  MAIN_PATH,
  clearMacOSSavedState,
  type ElectronApplication,
  type Page,
} from './fixtures';
import { SD_INIT_SETTLE } from './utils/e2e-wait-helpers';

let electronApp: ElectronApplication;
let page: Page;

/**
 * Launch the app and wait for it to be ready
 */
async function launchApp(testUserDataDir: string, extraArgs: string[] = []): Promise<void> {
  clearMacOSSavedState();

  electronApp = await electron.launch({
    args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`, ...extraArgs],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      E2E_HEADLESS: '1',
      E2E_SUPPRESS_STARTUP_TIPS: '1',
    },
    timeout: 60000,
  });

  page = await electronApp.firstWindow();
  // Wait for the app to be fully loaded
  await page.waitForSelector('body', { timeout: 10000 });
}

/**
 * Close the app gracefully, triggering will-quit to save state
 */
async function closeApp(): Promise<void> {
  try {
    // On macOS, closing windows doesn't trigger will-quit - we need to explicitly quit
    // This ensures the shutdown sequence runs and saves window state
    await electronApp.evaluate(async ({ app }) => {
      app.quit();
    });

    // Wait for the app to fully close
    await Promise.race([
      electronApp.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 10000)),
    ]);
  } catch (err) {
    console.error('[E2E] Error closing app:', err);
  }
}

test.describe('Window State Restoration', () => {
  test.afterEach(async () => {
    // Close any open apps
    if (electronApp) {
      await closeApp();
    }
    clearMacOSSavedState();
  });

  test('should persist window bounds across restarts', async ({ testUserDataDir }) => {
    // First launch - move and resize window
    await launchApp(testUserDataDir);

    // Get initial bounds
    const initialBounds = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return win?.getBounds();
    });
    expect(initialBounds).toBeTruthy();
    console.log('[E2E] Initial bounds:', initialBounds);

    // Move and resize the window
    const newBounds = { x: 150, y: 150, width: 1000, height: 700 };
    await electronApp.evaluate(async ({ BrowserWindow }, bounds) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win) {
        win.setBounds(bounds as Electron.Rectangle);
      }
    }, newBounds);

    // Wait for window state debounce save to persist bounds — no observable signal
    await page.waitForTimeout(SD_INIT_SETTLE);

    // Close the app (should trigger state save)
    await closeApp();

    // Relaunch the app
    await launchApp(testUserDataDir);

    // Check that bounds were restored
    const restoredBounds = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return win?.getBounds();
    });

    console.log('[E2E] Restored bounds:', restoredBounds);
    expect(restoredBounds).toBeTruthy();
    if (restoredBounds) {
      expect(restoredBounds.x).toBe(newBounds.x);
      expect(restoredBounds.y).toBe(newBounds.y);
      expect(restoredBounds.width).toBe(newBounds.width);
      expect(restoredBounds.height).toBe(newBounds.height);
    }
  });

  test('should skip restoration with --fresh flag', async ({ testUserDataDir }) => {
    // First launch - move window to custom position
    await launchApp(testUserDataDir);

    // Move the window to a custom position
    const customBounds = { x: 200, y: 200, width: 900, height: 600 };
    await electronApp.evaluate(async ({ BrowserWindow }, bounds) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win) {
        win.setBounds(bounds as Electron.Rectangle);
      }
    }, customBounds);

    // Wait for window state debounce save — no observable signal
    await page.waitForTimeout(SD_INIT_SETTLE);

    // Close the app
    await closeApp();

    // Wait for OS to release window resources after app shutdown — no observable signal
    await new Promise((resolve) => setTimeout(resolve, SD_INIT_SETTLE));

    // Relaunch with --fresh flag
    await launchApp(testUserDataDir, ['--fresh']);

    // Check that bounds were NOT restored (should be default)
    const bounds = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return win?.getBounds();
    });

    console.log('[E2E] Fresh start bounds:', bounds);
    expect(bounds).toBeTruthy();
    if (bounds) {
      // Should be default size (1200x800) not the custom size we set
      expect(bounds.width).toBe(1200);
      expect(bounds.height).toBe(800);
    }
  });

  test('should restore maximized state', async ({ testUserDataDir }) => {
    // First launch - maximize window
    await launchApp(testUserDataDir);

    // Maximize the window
    await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      if (win) {
        win.maximize();
      }
    });

    // Wait for window state debounce save to persist maximized state — no observable signal
    await page.waitForTimeout(SD_INIT_SETTLE);

    // Verify it's maximized
    const isMaximizedBefore = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return win?.isMaximized();
    });
    expect(isMaximizedBefore).toBe(true);

    // Close the app
    await closeApp();

    // Relaunch the app
    await launchApp(testUserDataDir);

    // Check that maximized state was restored
    const isMaximizedAfter = await electronApp.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      return win?.isMaximized();
    });

    console.log('[E2E] Restored maximized state:', isMaximizedAfter);
    expect(isMaximizedAfter).toBe(true);
  });

  test('should quit app on first app.quit() call (macOS quit bug fix)', async ({
    testUserDataDir,
  }) => {
    // This test verifies the fix for the macOS quit bug where:
    // - First Cmd+Q (app.quit()) closes the window but doesn't quit the app
    // - Second Cmd+Q actually quits
    // The fix ensures the app quits on the first app.quit() call.

    await launchApp(testUserDataDir);

    // Track if the process exits
    const electronProcess = electronApp.process();
    let processExited = false;

    electronProcess.on('exit', () => {
      processExited = true;
      console.log('[E2E] Electron process exited');
    });

    console.log('[E2E] Calling app.quit()...');

    // Call app.quit() - this should cause the app to fully exit
    await electronApp.evaluate(async ({ app }) => {
      app.quit();
    });

    // Wait up to 30 seconds for the process to exit.
    // With the bug, the process won't exit (test fails).
    // With the fix, the process exits promptly (test passes).
    const maxWaitMs = 30000;
    const checkIntervalMs = 100;
    let waitedMs = 0;

    while (!processExited && waitedMs < maxWaitMs) {
      await new Promise((resolve) => setTimeout(resolve, checkIntervalMs));
      waitedMs += checkIntervalMs;
    }

    console.log(`[E2E] Process exited: ${processExited} (waited ${waitedMs}ms)`);

    // The test passes if the process exited, fails if it timed out
    expect(processExited).toBe(true);
  });
});
