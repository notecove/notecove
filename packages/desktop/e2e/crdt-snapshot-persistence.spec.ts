/**
 * E2E test for CRDT snapshot persistence
 *
 * Tests that snapshots are created during editing (not just on unload)
 * and that text persists after app restart.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.describe('CRDT Snapshot Persistence', () => {
  test('should persist text after typing 10+ characters (snapshot threshold)', async () => {
    // ===== FIRST APP LAUNCH =====
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
    testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-snapshot-'));
    console.log('[E2E] Test userData at:', testUserDataDir);

    electronApp = await electron.launch({
      args: [mainPath, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
      },
      timeout: 60000,
    });

    page = await electronApp.firstWindow();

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
    console.log(`[E2E] Typing test text: "${testText}"`);
    await editor.type(testText, { delay: 50 });

    // Debounce auto-save + snapshot flush: no observable signal for disk writes
    // (threshold is 10 edits, each character is an edit, 22 chars = 2+ snapshots)
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + 500);

    // Verify text appears in editor
    const content1 = await editor.textContent();
    console.log('[E2E] Editor content after typing:', content1);
    expect(content1).toContain(testText);

    // Close the app gracefully
    console.log('[E2E] Closing app...');
    await electronApp.close();

    // ===== SECOND APP LAUNCH (restart) =====
    console.log('[E2E] Restarting app with same userData...');
    electronApp = await electron.launch({
      args: [mainPath, `--user-data-dir=${testUserDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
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
    console.log('[E2E] Editor content after restart:', content2);

    // This is the critical assertion - text should persist after restart
    expect(content2).toContain(testText);

    // Cleanup
    await electronApp.close();
    try {
      rmSync(testUserDataDir, { recursive: true, force: true });
    } catch (err) {
      console.error('[E2E] Failed to clean up test userData directory:', err);
    }
  });
});
