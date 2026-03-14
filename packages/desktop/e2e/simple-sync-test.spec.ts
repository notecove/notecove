/**
 * Simple sync test with a fresh (non-welcome) note
 * to isolate the snapshot/vector clock bug
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

test.describe('Simple sync test - fresh note', () => {
  test('should sync a fresh note between instances', async ({ launchInstance }) => {
    const testId = Date.now();
    const sd1 = fs.mkdtempSync(path.join(os.tmpdir(), `notecove-sd1-${testId}-`));
    const sd2 = fs.mkdtempSync(path.join(os.tmpdir(), `notecove-sd2-${testId}-`));

    console.log('[Simple Test] SD1:', sd1);
    console.log('[Simple Test] SD2:', sd2);

    try {
      // === Phase 1: Instance 1 creates a fresh note and types content ===
      console.log('[Simple Test] Launching instance 1...');
      const inst1 = await launchInstance({
        name: 'simple-instance-000001',
        storageDir: sd1,
      });

      inst1.app.on('console', (msg) => {
        console.log('[Instance1]:', msg.text());
      });
      inst1.window.on('console', (msg) => {
        console.log('[Instance1 Renderer]:', msg.text());
      });

      await waitForEditorReady(inst1.window, { timeout: 15000 });

      console.log('[Simple Test] Typing in instance 1 (clearing welcome, typing fresh content)...');

      // Clear welcome content and type fresh content
      const editor1 = inst1.window.locator('.ProseMirror');
      await editor1.click();
      await inst1.window.keyboard.press('Meta+a'); // Select all
      await inst1.window.keyboard.press('Backspace'); // Delete
      // CRDT round-trip settle: wait for clear update to complete full round-trip
      // (renderer->main->back to renderer) before typing starts, so typing updates
      // are generated against the cleared state. No observable signal exists.
      await inst1.window.waitForTimeout(2000);

      await editor1.type('Test content from instance 1');
      await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save: no observable signal

      console.log('[Simple Test] Instance 1 typed content, copying files to SD2...');

      // Manually copy ALL files from SD1 to SD2 (simulating perfect sync)
      copyDirectory(sd1, sd2);

      console.log('[Simple Test] Files copied, closing instance 1...');
      await inst1.app.close();
      // Allow OS to release file handles before next instance opens same directory
      await new Promise((resolve) => setTimeout(resolve, 2000));

      // === Phase 2: Instance 2 loads and should see the content ===
      console.log('[Simple Test] Launching instance 2...');
      const inst2 = await launchInstance({
        name: 'simple-instance-000002',
        storageDir: sd2,
      });

      inst2.app.on('console', (msg) => {
        console.log('[Instance2]:', msg.text());
      });
      inst2.window.on('console', (msg) => {
        console.log('[Instance2 Renderer]:', msg.text());
      });

      await waitForEditorReady(inst2.window, { timeout: 15000 });

      console.log('[Simple Test] Checking instance 2 content...');
      const editor2 = inst2.window.locator('.ProseMirror');
      await expect(editor2).toContainText('Test content from instance 1', { timeout: 15000 });

      console.log('[Simple Test] SUCCESS - Instance 2 sees instance 1 content!');
    } finally {
      // Clean up SD directories
      fs.rmSync(sd1, { recursive: true, force: true });
      fs.rmSync(sd2, { recursive: true, force: true });
    }
  });
});

/**
 * Recursively copy directory contents
 */
function copyDirectory(src: string, dest: string): void {
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(dest, { recursive: true });
  }

  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDirectory(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}
