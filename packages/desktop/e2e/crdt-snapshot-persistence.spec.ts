/**
 * E2E test for CRDT snapshot persistence
 *
 * Tests that snapshots are created during editing (not just on unload)
 * and that text persists after app restart.
 *
 * Note: This test manually manages Electron launch/close because it needs
 * to restart the app with the same userData directory to verify persistence.
 */

import { test, expect, electron } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';
import { MAIN_PATH, clearMacOSSavedState } from './fixtures';

test.describe('CRDT Snapshot Persistence', () => {
  test('should persist text after typing 10+ characters (snapshot threshold)', async () => {
    // ===== FIRST APP LAUNCH =====
    const testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-snapshot-'));

    try {
      clearMacOSSavedState();
      let electronApp = await electron.launch({
        args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          E2E_HEADLESS: '1',
          E2E_SUPPRESS_STARTUP_TIPS: '1',
        },
        timeout: 60000,
      });

      let page = await electronApp.firstWindow();

      // Wait for app to load
      await page.waitForSelector('text=Folders', { timeout: 10000 });

      // Wait for the editor to appear (default note should be loaded)
      const editor = page.locator('[contenteditable="true"]').first();
      await editor.waitFor({ state: 'visible', timeout: 10000 });

      // Clear existing content
      await editor.click();
      await page.keyboard.press('Control+A');
      await page.keyboard.press('Backspace');

      // Type test text - at least 10 characters to exceed snapshot threshold
      const testText = 'persistence-test-12345';
      await editor.type(testText, { delay: 50 });

      // Debounce auto-save + snapshot flush: no observable signal for disk writes
      // (threshold is 10 edits, each character is an edit, 22 chars = 2+ snapshots)
      await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + 500);

      // Verify text appears in editor
      const content1 = await editor.textContent();
      expect(content1).toContain(testText);

      // Close the app gracefully
      await electronApp.close();

      // ===== SECOND APP LAUNCH (restart) =====
      clearMacOSSavedState();
      electronApp = await electron.launch({
        args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          E2E_HEADLESS: '1',
          E2E_SUPPRESS_STARTUP_TIPS: '1',
        },
        timeout: 60000,
      });

      page = await electronApp.firstWindow();

      // Wait for app to load
      await page.waitForSelector('text=Folders', { timeout: 10000 });

      // Wait for editor to load with the default note
      const editor2 = page.locator('[contenteditable="true"]').first();
      await editor2.waitFor({ state: 'visible', timeout: 10000 });
      // Wait for note content to load from CRDT
      await expect(editor2).toContainText(testText, { timeout: 10000 });

      // Check if text persists
      const content2 = await editor2.textContent();

      // This is the critical assertion - text should persist after restart
      expect(content2).toContain(testText);

      // Cleanup
      await electronApp.close();
    } finally {
      try {
        rmSync(testUserDataDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
      clearMacOSSavedState();
    }
  });
});
