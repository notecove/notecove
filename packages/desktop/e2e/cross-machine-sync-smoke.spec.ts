/**
 * Cross-Machine Sync E2E Tests - Smoke Test
 *
 * Step 2: Smoke Test - Two Instances with Shared SD
 *
 * This test validates that:
 * 1. We can launch two Electron instances with separate user-data directories
 * 2. Both instances can share the same SD directory
 * 3. Edits in one instance appear in the other (via existing file-based sync)
 *
 * This is the foundation test that proves our two-instance setup works before
 * we add the file sync simulator.
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { rmSync } from 'fs';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

test.describe('cross-machine sync - smoke test', () => {
  test('should launch two instances and sync edits via shared SD', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-shared-sd-'));

    try {
      // Launch first instance
      console.log('[Smoke Test] Launching instance 1...');
      const inst1 = await launchInstance({
        name: 'smoke-test-instance-01',
        storageDir: sharedStorageDir,
      });

      const window1 = inst1.window;
      // Wait for instance 1 to be ready
      await waitForEditorReady(window1, { timeout: 15000 });

      // Launch second instance with same storage directory but different user data
      console.log('[Smoke Test] Launching instance 2...');
      const inst2 = await launchInstance({
        name: 'smoke-test-instance-02',
        storageDir: sharedStorageDir,
      });

      let window2 = inst2.window;
      // Wait for instance 2 to be ready
      await waitForEditorReady(window2, { timeout: 15000 });

      console.log('[Smoke Test] Both instances ready');

      // Get the editor in instance 1
      const editor1 = window1.locator('.ProseMirror');
      await editor1.waitFor({ state: 'visible', timeout: 5000 });

      // Type some content in instance 1
      const testContent = `Smoke test content ${Date.now()}`;
      console.log('[Smoke Test] Typing in instance 1:', testContent);
      await editor1.click();
      await editor1.fill(testContent);

      // Debounce save: no observable signal exists for auto-save flush
      await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      // Get the editor in instance 2
      const editor2 = window2.locator('.ProseMirror');
      await editor2.waitFor({ state: 'visible', timeout: 5000 });

      // Close instance 2 and relaunch to verify content persisted
      console.log('[Smoke Test] Closing instance 2 to verify persistence...');
      await inst2.app.close();

      // Relaunch instance 2
      console.log('[Smoke Test] Relaunching instance 2...');
      const inst2b = await launchInstance({
        name: 'smoke-test-relaunch-02',
        storageDir: sharedStorageDir,
      });

      window2 = inst2b.window;
      // Wait for instance 2 to be ready
      await waitForEditorReady(window2, { timeout: 15000 });

      // Now check if the content is there
      const editor2Relaunched = window2.locator('.ProseMirror');
      await expect(editor2Relaunched).toContainText(testContent, { timeout: 5000 });

      console.log('[Smoke Test] Content synced successfully and persisted between instances');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
