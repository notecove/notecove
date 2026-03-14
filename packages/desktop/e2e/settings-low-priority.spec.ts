/**
 * E2E Tests for Phase 2.6 Low Priority Settings Features
 *
 * Tests:
 * - User settings (username, handle) persistence
 * - Settings menu item
 * - Database path configuration
 */

import { test, expect, type Page } from './fixtures';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs/promises';

test.describe('Phase 2.6 Low Priority Settings', () => {
  test('should persist user settings (username and handle)', async ({
    launchInstance,
    storageDir,
  }) => {
    // Create config with feature flags
    const testConfigPath = path.join(os.tmpdir(), `notecove-test-config-${Date.now()}.json`);
    await fs.writeFile(
      testConfigPath,
      JSON.stringify(
        { featureFlags: { telemetry: true, viewHistory: true, webServer: true } },
        null,
        2
      )
    );

    const { app, window } = await launchInstance({
      storageDir,
      env: {
        TEST_CONFIG_PATH: testConfigPath,
      },
    });

    await window.waitForLoadState('domcontentloaded');
    await window.waitForSelector('.ProseMirror', { timeout: 10000 });

    // Open Settings dialog with Cmd+,
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,');

    // Wait for Settings dialog to open
    await expect(window.locator('text=Settings')).toBeVisible({ timeout: 5000 });

    // Click on User tab
    const userTab = window.locator('button[role="tab"]', { hasText: 'User' });
    await userTab.click();

    // Wait for user settings fields to be visible
    const usernameField = window.locator('input[id="username"]');
    const handleField = window.locator('input[id="user-handle"]');
    await usernameField.waitFor({ state: 'visible', timeout: 10000 });

    await usernameField.fill('Test User');
    await handleField.fill('testuser');

    // Click Save button
    const saveButton = window.locator('button', { hasText: 'Save' });
    await saveButton.click();

    // Verify saved message appears
    await expect(window.locator('text=/Settings saved/i')).toBeVisible();

    // Close settings dialog
    const closeButton = window.locator('button[aria-label="close"]').first();
    await closeButton.click();

    // Reopen settings
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,');
    await expect(window.locator('text=Settings')).toBeVisible({ timeout: 5000 });

    // Click on User tab again
    const userTab2 = window.locator('button[role="tab"]', { hasText: 'User' });
    await userTab2.click();

    // Wait for fields to be visible again
    const usernameField2 = window.locator('input[id="username"]');
    const handleField2 = window.locator('input[id="user-handle"]');
    await usernameField2.waitFor({ state: 'visible', timeout: 10000 });

    // Verify settings persisted
    await expect(usernameField2).toHaveValue('Test User');
    await expect(handleField2).toHaveValue('testuser');

    // Clean up config file
    try {
      await fs.unlink(testConfigPath);
    } catch {
      // ignore
    }
  });

  test('should show Settings menu item and open Settings dialog', async ({
    launchInstance,
    storageDir,
  }) => {
    // Create config with feature flags
    const testConfigPath = path.join(os.tmpdir(), `notecove-test-config-${Date.now()}.json`);
    await fs.writeFile(
      testConfigPath,
      JSON.stringify(
        { featureFlags: { telemetry: true, viewHistory: true, webServer: true } },
        null,
        2
      )
    );

    const { app, window } = await launchInstance({
      storageDir,
      env: {
        TEST_CONFIG_PATH: testConfigPath,
      },
    });

    await window.waitForLoadState('domcontentloaded');
    await window.waitForSelector('.ProseMirror', { timeout: 10000 });

    // On macOS, we can't easily click menu items in E2E tests, so we test the keyboard shortcut
    // which is wired to the same handler as the menu item
    await window.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,');

    // Wait for Settings dialog to open
    await expect(window.locator('text=Settings')).toBeVisible({ timeout: 5000 });

    // Verify all tabs are present
    await expect(
      window.locator('button[role="tab"]', { hasText: 'Storage Directories' })
    ).toBeVisible();
    await expect(window.locator('button[role="tab"]', { hasText: 'User' })).toBeVisible();
    await expect(window.locator('button[role="tab"]', { hasText: 'Appearance' })).toBeVisible();
    await expect(window.locator('button[role="tab"]', { hasText: 'Telemetry' })).toBeVisible();
    await expect(window.locator('button[role="tab"]', { hasText: 'Web Server' })).toBeVisible();
    await expect(window.locator('button[role="tab"]', { hasText: 'Recovery' })).toBeVisible();

    // Clean up config file
    try {
      await fs.unlink(testConfigPath);
    } catch {
      // ignore
    }
  });
});
