/**
 * Content Sync E2E Tests
 *
 * Tests that document content changes (text additions AND deletions) sync
 * between two instances sharing the same SD via file sync.
 *
 * Regression test for the isOwnFile OR→AND bug where deletions within
 * documents would not sync until the deleting instance also added content.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { getFirstWindow, waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import {
  waitForEditorReady,
  KEYBOARD_SETTLE,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

test.describe('cross-machine content sync', () => {
  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sd1: string;
  let sd2: string;
  let userDataDir1: string;
  let userDataDir2: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    sd1 = await mkdtemp(join(tmpdir(), `notecove-content-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-content-sd2-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-content-ud1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-content-ud2-${testId}-`));

    console.log('[ContentSync] Test ID:', testId);
    console.log('[ContentSync] SD1:', sd1);
    console.log('[ContentSync] SD2:', sd2);
  }, 120000);

  test.afterEach(async () => {
    console.log('[ContentSync] Cleaning up...');

    if (simulator) {
      await simulator.stop();
    }

    const closeWithTimeout = async (
      instance: ElectronApplication | undefined,
      name: string
    ): Promise<void> => {
      if (!instance) return;
      try {
        await Promise.race([
          instance.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
        ]);
      } catch (err) {
        console.error(`[ContentSync] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sd1, { recursive: true, force: true });
      await rm(sd2, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[ContentSync] Cleanup complete');
    } catch (error) {
      console.error('[ContentSync] Cleanup failed:', error);
    }
  });

  /**
   * Helper to launch both instances with a file sync simulator.
   * Returns after both instances are ready with the editor visible.
   */
  async function launchBothInstances(prefix: string): Promise<void> {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Start file sync simulator with fast sync
    console.log(`[${prefix}] Starting file sync simulator...`);
    const logger = new SimulatorLogger({ prefix: `[${prefix}]` });
    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [500, 1000],
      partialSyncProbability: 0.0,
      partialSyncRatio: [0.5, 0.9],
      logger,
    });
    await simulator.start();

    // Launch Instance 1
    console.log(`[${prefix}] Launching Instance 1...`);
    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sd1,
        INSTANCE_ID: `content-sync-inst-001`,
      },
      timeout: 60000,
    });
    instance1.on('console', (msg) => console.log('[Instance1]:', msg.text()));

    window1 = await getFirstWindow(instance1);
    window1.on('console', (msg) => console.log('[Instance1 Renderer]:', msg.text()));
    await waitForEditorReady(window1, { timeout: 20000 });
    console.log(`[${prefix}] Instance 1 ready`);

    // Wait for initial files to sync before launching Instance 2
    console.log(`[${prefix}] Waiting for initial sync...`);
    await waitForFileSyncBarrier(simulator);

    // Launch Instance 2
    console.log(`[${prefix}] Launching Instance 2...`);
    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sd2,
        INSTANCE_ID: `content-sync-inst-002`,
      },
      timeout: 60000,
    });
    instance2.on('console', (msg) => console.log('[Instance2]:', msg.text()));

    window2 = await getFirstWindow(instance2);
    window2.on('console', (msg) => console.log('[Instance2 Renderer]:', msg.text()));
    await waitForEditorReady(window2, { timeout: 20000 });
    console.log(`[${prefix}] Instance 2 ready`);

    // Verify Instance 2 sees the welcome note
    const notesList2 = window2.locator('[data-testid="notes-list"]');
    const welcomeNote2 = notesList2.locator('li:has-text("Welcome to NoteCove")');
    await expect(welcomeNote2).toBeVisible({ timeout: 30000 });
    console.log(`[${prefix}] Both instances ready with welcome note`);
  }

  /**
   * Test that text additions typed into Instance 1's editor sync to Instance 2.
   */
  test('should sync text additions to Instance 2 editor', async () => {
    await launchBothInstances('AddSync');

    const editor1 = window1.locator('.ProseMirror');
    const editor2 = window2.locator('.ProseMirror');

    // Click into the editor in Instance 1, position at end of document
    await editor1.click();
    const isMac = process.platform === 'darwin';
    if (isMac) {
      await window1.keyboard.press('Meta+ArrowDown'); // Go to end of doc
    } else {
      await window1.keyboard.press('Control+End');
    }
    await window1.waitForTimeout(KEYBOARD_SETTLE); // Settle after cursor movement

    // Press Enter to make a new line, then type unique content
    await window1.keyboard.press('Enter');
    const addedText = `SyncAddTest_${Date.now().toString().slice(-6)}`;
    console.log(`[AddSync] Typing: "${addedText}"`);
    await window1.keyboard.type(addedText);
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for debounce auto-save

    // Wait for file sync
    console.log('[AddSync] Waiting for file sync barrier...');
    await waitForFileSyncBarrier(simulator);
    console.log('[AddSync] File sync complete');

    // Verify Instance 2 sees the added text
    console.log('[AddSync] Checking Instance 2 for added text...');
    await expect(editor2).toContainText(addedText, { timeout: 60000 });
    console.log('[AddSync] Text addition synced to Instance 2');
  });

  /**
   * Regression test: text deletions within a document should sync to Instance 2
   * WITHOUT requiring the deleting instance to also add content.
   *
   * This was the bug: deletions wouldn't sync because the isOwnFile check used
   * OR logic, causing activity log files to be incorrectly skipped.
   */
  test('should sync text deletions to Instance 2 editor', async () => {
    await launchBothInstances('DelSync');

    const editor1 = window1.locator('.ProseMirror');
    const editor2 = window2.locator('.ProseMirror');

    // Step 1: Add unique content in Instance 1 that we'll later delete
    await editor1.click();
    const isMac = process.platform === 'darwin';
    if (isMac) {
      await window1.keyboard.press('Meta+ArrowDown');
    } else {
      await window1.keyboard.press('Control+End');
    }
    await window1.waitForTimeout(KEYBOARD_SETTLE); // Settle after cursor movement

    await window1.keyboard.press('Enter');
    const markerText = `DELETEME_${Date.now().toString().slice(-6)}`;
    console.log(`[DelSync] Typing marker text: "${markerText}"`);
    await window1.keyboard.type(markerText);
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for debounce auto-save

    // Wait for file sync so Instance 2 has the text
    console.log('[DelSync] Waiting for marker text to sync...');
    await waitForFileSyncBarrier(simulator);
    await expect(editor2).toContainText(markerText, { timeout: 60000 });
    console.log('[DelSync] Marker text synced to Instance 2');

    // Step 2: Delete the marker text in Instance 1 (using Select All on the line + delete)
    // Position at end of the marker text, select it, delete it
    console.log('[DelSync] Deleting marker text in Instance 1...');

    // The marker text is on its own line. Select it using Home then Shift+End
    // First go to end of doc (where our text is)
    if (isMac) {
      await window1.keyboard.press('Meta+ArrowDown');
    } else {
      await window1.keyboard.press('Control+End');
    }
    await window1.waitForTimeout(KEYBOARD_SETTLE); // Settle after cursor movement

    // Select the line: Home then Shift+End
    if (isMac) {
      await window1.keyboard.press('Meta+ArrowLeft'); // Home
      await window1.keyboard.press('Shift+Meta+ArrowRight'); // Select to end
    } else {
      await window1.keyboard.press('Home');
      await window1.keyboard.press('Shift+End');
    }
    await window1.waitForTimeout(KEYBOARD_SETTLE); // Settle after text selection

    // Delete the selected text
    await window1.keyboard.press('Backspace');
    // Also delete the empty line
    await window1.keyboard.press('Backspace');

    // Verify Instance 1 no longer has the marker text
    await expect(editor1).not.toContainText(markerText, { timeout: 5000 });
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for debounce auto-save before sync
    console.log('[DelSync] Marker text deleted in Instance 1');

    // Step 3: Wait for file sync — this is the critical part
    // The deletion should sync WITHOUT Instance 1 needing to add anything
    console.log('[DelSync] Waiting for deletion to sync...');
    await waitForFileSyncBarrier(simulator);

    // Step 4: Verify Instance 2 no longer has the marker text
    console.log('[DelSync] Checking Instance 2 for deletion...');
    await expect(editor2).not.toContainText(markerText, { timeout: 60000 });
    console.log('[DelSync] Text deletion synced to Instance 2');
  });

  /**
   * Combined test: add text, sync, delete text, sync — verifies the full
   * round-trip of content modifications without any additional changes needed
   * to trigger sync.
   */
  test('should sync both additions and deletions in sequence', async () => {
    await launchBothInstances('FullSync');

    const editor1 = window1.locator('.ProseMirror');
    const editor2 = window2.locator('.ProseMirror');
    const isMac = process.platform === 'darwin';

    // === Phase 1: Add text ===
    console.log('[FullSync] Phase 1: Adding text...');
    await editor1.click();
    if (isMac) {
      await window1.keyboard.press('Meta+ArrowDown');
    } else {
      await window1.keyboard.press('Control+End');
    }
    await window1.waitForTimeout(KEYBOARD_SETTLE); // Settle after cursor movement

    await window1.keyboard.press('Enter');
    const text1 = `PHASE1_${Date.now().toString().slice(-6)}`;
    await window1.keyboard.type(text1);
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for debounce auto-save

    await waitForFileSyncBarrier(simulator);
    await expect(editor2).toContainText(text1, { timeout: 60000 });
    console.log('[FullSync] Phase 1 complete: text addition synced');

    // === Phase 2: Delete the text ===
    console.log('[FullSync] Phase 2: Deleting text...');
    if (isMac) {
      await window1.keyboard.press('Meta+ArrowDown');
      await window1.keyboard.press('Meta+ArrowLeft');
      await window1.keyboard.press('Shift+Meta+ArrowRight');
    } else {
      await window1.keyboard.press('Control+End');
      await window1.keyboard.press('Home');
      await window1.keyboard.press('Shift+End');
    }
    await window1.waitForTimeout(KEYBOARD_SETTLE); // Settle after text selection
    await window1.keyboard.press('Backspace');
    await window1.keyboard.press('Backspace');

    await expect(editor1).not.toContainText(text1, { timeout: 5000 });
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for debounce auto-save before sync

    await waitForFileSyncBarrier(simulator);
    await expect(editor2).not.toContainText(text1, { timeout: 60000 });
    console.log('[FullSync] Phase 2 complete: text deletion synced');

    // === Phase 3: Add new text after deletion ===
    console.log('[FullSync] Phase 3: Adding new text after deletion...');
    if (isMac) {
      await window1.keyboard.press('Meta+ArrowDown');
    } else {
      await window1.keyboard.press('Control+End');
    }
    await window1.keyboard.press('Enter');
    const text2 = `PHASE3_${Date.now().toString().slice(-6)}`;
    await window1.keyboard.type(text2);
    await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for debounce auto-save

    await waitForFileSyncBarrier(simulator);
    await expect(editor2).toContainText(text2, { timeout: 60000 });
    console.log('[FullSync] Phase 3 complete: post-deletion addition synced');
  });
});
