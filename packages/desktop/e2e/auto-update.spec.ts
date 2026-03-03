/**
 * E2E tests for Auto-Update feature
 *
 * Tests:
 * 1. "Check for Updates..." menu item exists in the application menu
 * 2. UpdateNotification component renders correctly when update events fire
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { clearMacOSSavedState } from './fixtures';

test.describe.configure({ mode: 'serial' });

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.beforeEach(async () => {
  clearMacOSSavedState();

  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-auto-update-'));
  console.log('[E2E Auto-Update] Launching Electron with userData at:', testUserDataDir);

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  page = await electronApp.firstWindow();

  // Wait for app to be ready
  await page.waitForSelector('.ProseMirror', { timeout: 15000 });
});

test.afterEach(async () => {
  try {
    await Promise.race([
      electronApp.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
    ]);
  } catch (err) {
    console.error('[E2E Auto-Update] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E Auto-Update] Failed to clean up test userData directory:', err);
  }

  clearMacOSSavedState();
});

test.describe('Auto-Update', () => {
  test('Application menu contains "Check for Updates..." item', async () => {
    // Access the application menu via Electron's Menu API
    // On macOS it's in the app menu (first item), on other platforms it's in Help
    const menuItemInfo = await electronApp.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu();
      if (!menu) throw new Error('No application menu found');

      // Search all top-level menus for the item
      for (const topItem of menu.items) {
        if (!topItem.submenu) continue;
        const checkForUpdatesItem = topItem.submenu.items.find(
          (item) => item.label === 'Check for Updates...'
        );
        if (checkForUpdatesItem) {
          return {
            exists: true,
            label: checkForUpdatesItem.label,
            enabled: checkForUpdatesItem.enabled,
            parentMenu: topItem.label,
          };
        }
      }

      return {
        exists: false,
        label: null,
        enabled: null,
        parentMenu: null,
      };
    });

    expect(menuItemInfo.exists).toBe(true);
    expect(menuItemInfo.label).toBe('Check for Updates...');
    // In dev/test mode (not packaged), the menu item should be disabled
    // because AutoUpdateService is only created when app.isPackaged
    expect(menuItemInfo.enabled).toBe(false);
  });

  test('UpdateNotification shows "checking" state when update:checking event fires', async () => {
    // Verify no notification is visible initially
    const initialNotification = await page.locator('[data-testid="update-notification"]').count();
    expect(initialNotification).toBe(0);

    // Send a mock update:checking IPC event from the main process to all renderer windows
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('update:checking');
      }
    });

    // The notification banner should appear with "Checking for updates..."
    const notification = page.locator('[data-testid="update-notification"]');
    await expect(notification).toBeVisible({ timeout: 5000 });
    await expect(notification).toContainText('Checking for updates');
  });

  test('UpdateNotification shows download progress', async () => {
    // Send update:available followed by download progress
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('update:available', { version: '1.2.3' });
      }
    });

    // Should show downloading state
    const notification = page.locator('[data-testid="update-notification"]');
    await expect(notification).toBeVisible({ timeout: 5000 });
    await expect(notification).toContainText('Downloading');
    await expect(notification).toContainText('v1.2.3');

    // Send progress update
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('update:download-progress', {
          percent: 45.7,
          bytesPerSecond: 1024000,
          transferred: 5000000,
          total: 11000000,
        });
      }
    });

    await expect(notification).toContainText('46%');
  });

  test('UpdateNotification shows "ready to install" with Restart and Later buttons', async () => {
    // Send update:downloaded event
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('update:downloaded', { version: '2.0.0' });
      }
    });

    const notification = page.locator('[data-testid="update-notification"]');
    await expect(notification).toBeVisible({ timeout: 5000 });
    await expect(notification).toContainText('v2.0.0');
    await expect(notification).toContainText('Restart to apply');

    // Verify both buttons exist
    const restartButton = notification.locator('button', { hasText: 'Restart Now' });
    const laterButton = notification.locator('button', { hasText: 'Later' });
    await expect(restartButton).toBeVisible();
    await expect(laterButton).toBeVisible();
  });

  test('Clicking "Later" dismisses the notification', async () => {
    // Show the update downloaded notification
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('update:downloaded', { version: '2.0.0' });
      }
    });

    const notification = page.locator('[data-testid="update-notification"]');
    await expect(notification).toBeVisible({ timeout: 5000 });

    // Click "Later"
    const laterButton = notification.locator('button', { hasText: 'Later' });
    await laterButton.click();

    // Notification should disappear
    await expect(notification).not.toBeVisible({ timeout: 3000 });
  });

  test('UpdateNotification shows error state with Dismiss button', async () => {
    // Send update:error event
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('update:error', 'Network connection failed');
      }
    });

    const notification = page.locator('[data-testid="update-notification"]');
    await expect(notification).toBeVisible({ timeout: 5000 });
    await expect(notification).toContainText('Network connection failed');

    // Verify dismiss button
    const dismissButton = notification.locator('button', { hasText: 'Dismiss' });
    await expect(dismissButton).toBeVisible();

    // Click dismiss
    await dismissButton.click();
    await expect(notification).not.toBeVisible({ timeout: 3000 });
  });
});
