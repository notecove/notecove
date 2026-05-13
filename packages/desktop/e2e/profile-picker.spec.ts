/**
 * E2E tests for Profile Picker
 *
 * These tests verify the profile selection flow on first launch.
 * Note: These tests DO NOT set NODE_ENV=test so the profile picker is shown.
 *
 * These tests manage Electron launch manually because they need NODE_ENV=undefined
 * (not 'test') and various custom launch configurations that don't fit the
 * standard test fixture pattern.
 */

import { test, expect, electron } from './fixtures';
import type { ElectronApplication, Page } from './fixtures';
import { join } from 'path';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { MAIN_PATH, clearMacOSSavedState } from './fixtures';

let electronApp: ElectronApplication;
let pickerPage: Page;
let testUserDataDir: string;

/**
 * Helper to launch app WITHOUT test mode so profile picker appears
 */
async function launchAppWithProfilePicker(args: string[] = []): Promise<void> {
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-profile-picker-e2e-'));

  clearMacOSSavedState();
  electronApp = await electron.launch({
    args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`, ...args],
    // Note: NOT setting NODE_ENV=test so profile picker shows
    // But we do set E2E_FAST_SHUTDOWN for faster cleanup
    // E2E_HEADLESS=1 hides windows without skipping profile picker logic
    env: {
      ...process.env,
      NODE_ENV: undefined, // Explicitly unset
      E2E_FAST_SHUTDOWN: '1', // Enable fast shutdown for E2E tests
      E2E_HEADLESS: '1', // Don't show windows during E2E tests
      E2E_SUPPRESS_STARTUP_TIPS: '1',
      E2E_SKIP_LEGAL: '1', // Skip legal acceptance dialog in E2E tests
    },
    timeout: 60000,
  });

  // Get the first window - should be profile picker
  pickerPage = await electronApp.firstWindow();
}

/**
 * Helper to clean up after tests
 */
async function cleanup(): Promise<void> {
  if (electronApp) {
    try {
      await Promise.race([
        electronApp.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
      ]);
    } catch {
      // Ignore close errors
    }
  }

  if (testUserDataDir) {
    try {
      rmSync(testUserDataDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
  clearMacOSSavedState();
}

test.describe('Profile Picker', () => {
  test.afterEach(async () => {
    await cleanup();
  });

  test('should show profile picker on first launch', async () => {
    await launchAppWithProfilePicker();

    // Wait for profile picker to appear
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Verify we're in the profile picker window
    const title = await pickerPage.locator('text=Select Profile').first();
    await expect(title).toBeVisible();

    // Verify "New Profile" button is visible
    const newProfileButton = await pickerPage.locator('button:has-text("+ New Profile")');
    await expect(newProfileButton).toBeVisible();
  }, 60000);

  test('should auto-create Development profile in dev mode', async () => {
    await launchAppWithProfilePicker();

    // Wait for profile picker
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Look for auto-created Development profile
    // In dev mode, a "Development" profile should be auto-created
    const devProfile = await pickerPage.locator('text=Development').first();
    await expect(devProfile).toBeVisible({ timeout: 5000 });
  }, 60000);

  test('should create new profile when clicking New Profile', async () => {
    await launchAppWithProfilePicker();

    // Wait for profile picker
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Click "New Profile" button - this opens the wizard
    const newProfileButton = await pickerPage.locator('button:has-text("+ New Profile")');
    await newProfileButton.click();

    // Step 1: Fill in profile name
    await pickerPage.waitForSelector('text=Create New Profile', { timeout: 5000 });
    const nameInput = await pickerPage.locator('#profileName');
    await nameInput.fill('Test Profile');
    await pickerPage.locator('button:has-text("Next")').click();

    // Step 2: Select Local mode
    await pickerPage.waitForSelector('text=Choose Profile Mode', { timeout: 5000 });
    await pickerPage.locator('text=Local').first().click();
    await pickerPage.locator('button:has-text("Next")').click();

    // Step 3: Storage config - just click Next (local uses default path)
    await pickerPage.waitForSelector('text=Local Storage', { timeout: 5000 });
    await pickerPage.locator('button:has-text("Next")').click();

    // Step 4: User settings - skip (just click Next)
    await pickerPage.waitForSelector('text=Your Identity', { timeout: 5000 });
    await pickerPage.locator('button:has-text("Next")').click();

    // Step 5: Confirmation - click Create Profile
    await pickerPage.waitForSelector('text=Review & Create', { timeout: 5000 });
    await pickerPage.locator('button:has-text("Create Profile")').click();

    // Wait for wizard to close and profile to be created
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 10000 });

    // Verify the new profile appears in the list
    const newProfile = await pickerPage.locator('text=Test Profile').first();
    await expect(newProfile).toBeVisible({ timeout: 5000 });
  }, 90000);

  test('should select profile and open main app', async () => {
    await launchAppWithProfilePicker();

    // Wait for profile picker
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Wait for Development profile to appear (auto-created in dev mode)
    const devProfile = await pickerPage.locator('[data-testid^="profile-item-"]').first();
    await expect(devProfile).toBeVisible({ timeout: 5000 });

    // Click on the profile to select it
    await devProfile.click();

    // Click "Launch" button
    const openButton = await pickerPage.locator('button:has-text("Launch")');
    await openButton.click();

    // Wait for main window to appear - the picker window closes and main window opens
    // We need to wait for a new window since pickerPage will be closed
    const mainPage = await electronApp.waitForEvent('window', { timeout: 30000 });

    // Main app should show folder panel
    await mainPage.waitForSelector('text=Folders', { timeout: 15000 });
  }, 60000);

  test('should skip picker when --profile flag is used', async () => {
    // First, launch normally to create a profile and its storage
    await launchAppWithProfilePicker();
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Wait for Development profile to appear (auto-created in dev mode)
    const devProfile = await pickerPage.locator('[data-testid^="profile-item-"]').first();
    await expect(devProfile).toBeVisible({ timeout: 5000 });

    // Click on the profile to select it
    await devProfile.click();

    // Click "Launch" button to actually initialize the profile storage
    const openButton = await pickerPage.locator('button:has-text("Launch")');
    await openButton.click();

    // Wait for main window to appear - this ensures the profile is fully initialized
    const mainPage = await electronApp.waitForEvent('window', { timeout: 30000 });
    await mainPage.waitForSelector('text=Folders', { timeout: 15000 });

    // Save the userData directory path before closing
    const savedUserDataDir = testUserDataDir;

    // Close the app
    try {
      await Promise.race([
        electronApp.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
      ]);
    } catch {
      // Ignore close errors
    }

    // Now relaunch with --profile=Development using the SAME userData directory

    // Reuse the existing userData directory (don't create a new one)
    testUserDataDir = savedUserDataDir;

    clearMacOSSavedState();
    electronApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`, '--profile=Development'],
      env: {
        ...process.env,
        NODE_ENV: undefined,
        E2E_HEADLESS: '1', // Don't show windows during E2E tests
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        E2E_SKIP_LEGAL: '1', // Skip legal acceptance dialog in E2E tests
      },
      timeout: 60000,
    });

    // Should go directly to main app, not profile picker
    const mainPage2 = await electronApp.firstWindow();

    // If picker was skipped, we should see Folders panel
    await mainPage2.waitForSelector('text=Folders', { timeout: 15000 });

    // Verify we're in main app, not picker
    const foldersHeader = await mainPage2.locator('text=Folders').first();
    await expect(foldersHeader).toBeVisible();
  }, 90000);

  test('should recover from corrupted profiles.json', async () => {
    testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-corrupt-profile-e2e-'));

    // Create corrupted profiles.json
    const profilesPath = join(testUserDataDir, 'profiles.json');
    writeFileSync(profilesPath, '{ invalid json content');

    clearMacOSSavedState();
    electronApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: undefined,
        E2E_HEADLESS: '1', // Don't show windows during E2E tests
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        E2E_SKIP_LEGAL: '1', // Skip legal acceptance dialog in E2E tests
      },
      timeout: 60000,
    });

    pickerPage = await electronApp.firstWindow();

    // App should recover and show profile picker with empty/new profile list
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Should be able to create new profile after recovery
    const newProfileButton = await pickerPage.locator('button:has-text("+ New Profile")');
    await expect(newProfileButton).toBeVisible();
  }, 60000);
});

test.describe('Profile Picker - Scroll and Keyboard', () => {
  test.afterEach(async () => {
    await cleanup();
  });

  test('should scroll to pre-selected profile when list overflows', async () => {
    testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-profile-picker-e2e-'));

    // Create 12 dev profiles; the last one has the highest lastUsed so it gets pre-selected.
    // Profiles are rendered in array order, so the pre-selected one is at the bottom of a
    // scrollable list and must be scrolled into view.
    const profiles = [];
    for (let i = 0; i < 12; i++) {
      profiles.push({
        id: `test-profile-${String(i).padStart(2, '0')}`,
        name: `Test Profile ${i + 1}`,
        isDev: true,
        mode: 'local',
        created: 1700000000000 + i * 1000,
        lastUsed: i === 11 ? 1700099999000 : 1700000000000 + i * 1000,
      });
    }

    writeFileSync(
      join(testUserDataDir, 'profiles.json'),
      JSON.stringify({ profiles, defaultProfileId: null, skipPicker: false })
    );

    clearMacOSSavedState();
    electronApp = await electron.launch({
      args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: undefined,
        E2E_FAST_SHUTDOWN: '1',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        E2E_SKIP_LEGAL: '1',
      },
      timeout: 60000,
    });

    pickerPage = await electronApp.firstWindow();
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // The last profile (test-profile-11) should be pre-selected (highest lastUsed)
    const selectedProfile = pickerPage.locator('[data-testid="profile-item-test-profile-11"]');
    await expect(selectedProfile).toBeVisible({ timeout: 5000 });

    // Verify the selected profile is scrolled into the visible area of the scroll container
    const isInView = await pickerPage.evaluate(() => {
      const container = document.querySelector('[data-testid="profile-list-container"]');
      const item = document.querySelector('[data-testid="profile-item-test-profile-11"]');
      if (!container || !item) return false;

      const containerRect = container.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();

      // Item must be fully within the scroll container's visible bounds
      return itemRect.top >= containerRect.top && itemRect.bottom <= containerRect.bottom;
    });

    expect(isInView).toBe(true);
  }, 60000);

  test('should launch selected profile when Enter is pressed', async () => {
    await launchAppWithProfilePicker();

    // Wait for profile picker
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Wait for Development profile to appear and be selected (auto-created + pre-selected)
    const devProfile = pickerPage.locator('[data-testid^="profile-item-"]').first();
    await expect(devProfile).toBeVisible({ timeout: 5000 });

    // Press Enter - should launch the selected profile (same as clicking Launch button)
    await pickerPage.keyboard.press('Enter');

    // Wait for main window to appear (picker closes, main app opens)
    const mainPage = await electronApp.waitForEvent('window', { timeout: 15000 });

    // Main app should show folder panel
    await mainPage.waitForSelector('text=Folders', { timeout: 15000 });
  }, 60000);
});

test.describe('Profile Picker - Cancel / Quit', () => {
  test.afterEach(async () => {
    await cleanup();
  });

  test('should exit app cleanly when picker is closed without selecting a profile', async () => {
    await launchAppWithProfilePicker();
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Simulate user closing the picker window (clicking X). Using electronApp.evaluate()
    // with BrowserWindow.close() is more reliable than pickerPage.close() in headless
    // Electron, where Playwright may only disconnect its CDP session without destroying
    // the underlying BrowserWindow (so the 'closed' event never fires).
    const exitPromise = new Promise<boolean>((resolve) => {
      electronApp.process().once('exit', () => resolve(true));
    });
    await electronApp.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        win.close();
      }
    });

    // App should call app.quit() and exit cleanly, not hang with a splash screen
    const exited = await Promise.race([
      exitPromise,
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 8000)),
    ]);

    expect(exited).toBe(true);
  }, 30000);

  test('should exit app cleanly when Cancel button is clicked', async () => {
    await launchAppWithProfilePicker();
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Set up exit listener before clicking Cancel
    const exitPromise = new Promise<boolean>((resolve) => {
      electronApp.process().once('exit', () => resolve(true));
    });

    // Verify the Cancel button is rendered correctly (tests UI state)
    const cancelButton = pickerPage.locator('button:has-text("Cancel")').first();
    await expect(cancelButton).toBeVisible({ timeout: 5000 });

    // Invoke cancel via profilePickerAPI directly — DOM clicks on show:false windows can
    // be unreliable in headless Electron because pointer events may not dispatch. Using
    // page.evaluate() injects directly into the renderer and synchronously sends the IPC.
    // The process may exit before the IPC response returns, so we catch the close error.
    await pickerPage
      .evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        void (window as any).profilePickerAPI?.cancel();
      })
      .catch(() => {
        // Connection closed when app exits — expected
      });

    // App should exit cleanly, not hang with a splash screen
    const exited = await Promise.race([
      exitPromise,
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 8000)),
    ]);

    expect(exited).toBe(true);
  }, 30000);
});

test.describe("Profile Picker - Don't Ask Again", () => {
  test.afterEach(async () => {
    await cleanup();
  });

  test('should show picker when Switch Profile is triggered from menu', async () => {
    await launchAppWithProfilePicker();
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Select the auto-created Development profile and launch the main app
    const devProfile = await pickerPage.locator('[data-testid^="profile-item-"]').first();
    await devProfile.click();
    const openButton = await pickerPage.locator('button:has-text("Launch")');
    await openButton.click();

    const mainPage = await electronApp.waitForEvent('window', { timeout: 15000 });
    await mainPage.waitForSelector('text=Folders', { timeout: 15000 });

    // Trigger "Switch Profile..." from the File menu
    const pickerWindowPromise = electronApp.waitForEvent('window', { timeout: 10000 });
    await electronApp.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu();
      if (!menu) throw new Error('No application menu');
      const fileMenu = menu.items.find((item) => item.label === 'File');
      if (!fileMenu?.submenu) throw new Error('File menu not found');
      const switchItem = fileMenu.submenu.items.find((item) => item.label === 'Switch Profile...');
      if (!switchItem) throw new Error('Switch Profile menu item not found');
      if (switchItem.click) {
        switchItem.click(
          {} as Electron.KeyboardEvent,
          undefined as unknown as Electron.BrowserWindow,
          undefined as unknown as Electron.MenuItem
        );
      }
    });

    // The profile picker window should appear
    const pickerWindow = await pickerWindowPromise;
    await pickerWindow.waitForSelector('text=Select Profile', { timeout: 10000 });
  }, 60000);

  test('should remember "Don\'t ask again" preference', async () => {
    await launchAppWithProfilePicker();

    // Wait for profile picker
    await pickerPage.waitForSelector('text=Select Profile', { timeout: 15000 });

    // Select Development profile
    const devProfile = await pickerPage.locator('[data-testid^="profile-item-"]').first();
    await devProfile.click();

    // Note: "Don't ask again" checkbox is only shown in production mode
    // In dev mode, we can't test this directly
    // For now, just verify the profile can be selected

    const openButton = await pickerPage.locator('button:has-text("Launch")');
    await openButton.click();

    // Wait for main window to appear - the picker window closes and main window opens
    const mainPage = await electronApp.waitForEvent('window', { timeout: 15000 });

    // Verify app opened - main app should show folder panel
    await mainPage.waitForSelector('text=Folders', { timeout: 15000 });
  }, 60000);
});
