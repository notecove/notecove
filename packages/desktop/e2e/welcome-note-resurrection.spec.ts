/**
 * E2E Test: Welcome Note Resurrection Bug
 *
 * Tests that the welcome note does NOT come back after being permanently deleted
 * and the app is restarted, even if no other notes exist.
 *
 * Bug: The ensureDefaultNote function recreates the welcome note if the database
 * is empty, ignoring that the user explicitly permanently deleted it.
 */

import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import path from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { waitForContextMenu } from './utils/e2e-wait-helpers';

const E2E_LOG_PREFIX = '[E2E Welcome Resurrection]';

/**
 * Helper to get the first window with a longer timeout.
 * The default firstWindow() timeout is 30 seconds, which can be flaky on slower machines.
 */
async function getFirstWindow(app: ElectronApplication, timeoutMs = 60000): Promise<Page> {
  return app.waitForEvent('window', { timeout: timeoutMs });
}

test.describe('Welcome Note Resurrection Bug', () => {
  let electronApp: ElectronApplication;
  let page: Page;
  let testUserDataDir: string;

  test.beforeEach(async () => {
    // Create unique temp directory for each test
    testUserDataDir = mkdtempSync(path.join(tmpdir(), 'notecove-e2e-welcome-resurrect-'));
    console.log(`${E2E_LOG_PREFIX} Using test userData at: ${testUserDataDir}`);

    // Launch Electron with test userData directory
    electronApp = await electron.launch({
      args: [
        path.join(__dirname, '../dist-electron/main/index.js'),
        `--user-data-dir=${testUserDataDir}`,
      ],
      env: {
        ...process.env,
        NODE_ENV: 'test',
      },
    });

    // Wait for app to be ready
    page = await getFirstWindow(electronApp);
    await page.waitForLoadState('domcontentloaded');
    await page.waitForSelector('[data-testid="app-root"]', { timeout: 15000 });
  });

  test.afterEach(async () => {
    // Clean up
    if (electronApp) {
      await electronApp.close();
    }
    if (testUserDataDir) {
      try {
        rmSync(testUserDataDir, { recursive: true, force: true });
        console.log(`${E2E_LOG_PREFIX} Cleaned up test userData directory`);
      } catch (error) {
        console.error(`${E2E_LOG_PREFIX} Error cleaning up:`, error);
      }
    }
  });

  // Tests that ActivitySync correctly handles permanently deleted notes by checking
  // if the note directory exists before attempting to sync (fixes orphaned activity log entries)
  test('should NOT recreate welcome note after permanent deletion and app restart', async () => {
    console.log(`${E2E_LOG_PREFIX} Step 1: Verify welcome note exists`);

    // Wait for notes list to load
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    // Find the welcome note (may take time for the note to be created and appear)
    const welcomeNote = await page
      .locator('[data-testid="note-list-item"]')
      .filter({ hasText: 'Welcome to NoteCove' })
      .first();
    await expect(welcomeNote).toBeVisible({ timeout: 15000 });

    console.log(`${E2E_LOG_PREFIX} Step 2: Delete welcome note`);

    // Click on the welcome note to select it
    await welcomeNote.click();

    // Right-click to open context menu
    await welcomeNote.click({ button: 'right' });
    await waitForContextMenu(page);

    // Click "Delete" in context menu
    await page.locator('[role="menu"]').locator('text=Delete').first().click();

    // Confirm deletion in the dialog
    const deleteDialog = page.locator('[role="dialog"]').last();
    const confirmDeleteButton = deleteDialog.locator('button:has-text("Delete")');
    await confirmDeleteButton.click();

    // Wait for note to be removed from current list
    await expect(page.locator('[data-testid="note-list-item"]')).toHaveCount(0, { timeout: 5000 });

    console.log(`${E2E_LOG_PREFIX} Step 3: Verify note moved to Recently Deleted`);

    // Open Recently Deleted folder (wait for it to appear after deletion)
    const recentlyDeleted = page
      .locator('[data-testid="folder-item-recently-deleted"]')
      .or(page.locator('text=Recently Deleted'))
      .first();
    await expect(recentlyDeleted).toBeVisible({ timeout: 10000 });
    await recentlyDeleted.click();

    // Welcome note should be in Recently Deleted
    const deletedNote = await page
      .locator('[data-testid="note-list-item"]')
      .filter({ hasText: 'Welcome to NoteCove' })
      .first();
    await expect(deletedNote).toBeVisible({ timeout: 15000 });

    console.log(`${E2E_LOG_PREFIX} Step 4: Permanently delete the welcome note`);

    // Right-click to open context menu in Recently Deleted
    await deletedNote.click({ button: 'right' });

    // Wait for context menu to appear
    await waitForContextMenu(page);

    // Click "Delete Permanently" from the context menu
    const menu = page.locator('[role="menu"]');
    const deletePermenentlyItem = menu.locator('text=Delete Permanently');
    await deletePermenentlyItem.waitFor({ state: 'visible', timeout: 5000 });
    await deletePermenentlyItem.click();

    // Confirm deletion in dialog
    await page.locator('button:has-text("Delete Permanently")').click();

    // Note should be gone from Recently Deleted
    await expect(deletedNote).not.toBeVisible();

    console.log(`${E2E_LOG_PREFIX} Step 5: Verify no notes remain`);

    // Go back to All Notes
    const allNotes = page.locator('text=All Notes/Tasks').first();
    await allNotes.click();

    // Should be no notes in the list
    const noteItems = page.locator('[data-testid="note-list-item"]');
    await expect(noteItems).toHaveCount(0);

    console.log(`${E2E_LOG_PREFIX} Step 6: Close and restart app`);

    // Close the app and wait for OS resource release after shutdown
    await electronApp.close();
    await new Promise((resolve) => setTimeout(resolve, 3000));

    console.log(`${E2E_LOG_PREFIX} Step 7: Relaunch app with same userData`);

    // Relaunch with same userData directory
    electronApp = await electron.launch({
      args: [
        path.join(__dirname, '../dist-electron/main/index.js'),
        `--user-data-dir=${testUserDataDir}`,
      ],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        INSTANCE_ID: 'welcome-res-relaunch01',
      },
      timeout: 90000, // Longer timeout for second launch
    });

    // Add console listener to debug startup
    electronApp.on('console', (msg) => {
      console.log(`${E2E_LOG_PREFIX} [Relaunch Console]:`, msg.text());
    });

    // Use firstWindow with timeout
    page = await electronApp.firstWindow({ timeout: 90000 });

    // Capture renderer console logs for debugging
    page.on('console', (msg) => {
      console.log(`${E2E_LOG_PREFIX} [Renderer]:`, msg.text());
    });

    // Wait for app to be ready — use notes-list instead of .ProseMirror because
    // when there are 0 notes, no editor is rendered (ProseMirror requires a selectedNoteId)
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 15000 });

    console.log(`${E2E_LOG_PREFIX} Step 8: Verify welcome note has NOT been recreated`);

    // Welcome note should NOT exist
    const resurrectedNote = page
      .locator('[data-testid="note-list-item"]')
      .filter({ hasText: 'Welcome to NoteCove' });
    await expect(resurrectedNote).toHaveCount(0);

    // All Notes folder should show 0 notes
    const noteItemsAfter = page.locator('[data-testid="note-list-item"]');
    await expect(noteItemsAfter).toHaveCount(0);

    console.log(`${E2E_LOG_PREFIX} Test passed - welcome note did NOT resurrect!`);
  });
});
