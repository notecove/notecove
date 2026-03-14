/**
 * E2E test to debug CRDT persistence issue
 *
 * This test reproduces the bug where text typed into notes doesn't persist
 * after navigating away and back or reloading.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve } from 'path';
import { mkdtempSync, rmSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { execSync } from 'child_process';
import { DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

// Capture all console logs for debugging
const consoleLogs: Array<{ type: string; text: string; timestamp: number }> = [];

test.beforeEach(async () => {
  consoleLogs.length = 0; // Clear logs from previous test

  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  // Create a unique temporary directory for this test's userData
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-crdt-'));
  console.log('[E2E] Test userData at:', testUserDataDir);

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  // Capture main process console logs
  electronApp.on('console', (msg) => {
    const text = msg.text();
    consoleLogs.push({ type: 'main', text, timestamp: Date.now() });
    console.log('[Main]:', text);
  });

  page = await electronApp.firstWindow();

  // Capture renderer console logs
  page.on('console', (msg) => {
    const text = msg.text();
    consoleLogs.push({ type: 'renderer', text, timestamp: Date.now() });
    console.log('[Renderer]:', text);
  });

  // Capture page errors
  page.on('pageerror', (err) => {
    consoleLogs.push({ type: 'error', text: err.toString(), timestamp: Date.now() });
    console.error('[Page Error]:', err);
  });
}, 60000);

test.afterEach(async () => {
  // Print summary of relevant logs
  console.log('\n=== LOG SUMMARY ===');
  const relevantLogs = consoleLogs.filter(
    (log) =>
      log.text.includes('TipTapEditor') ||
      log.text.includes('useNoteSync') ||
      log.text.includes('Update event') ||
      log.text.includes('updateHandler') ||
      log.text.includes('CRDT Manager') ||
      log.text.includes('applyUpdate')
  );

  if (relevantLogs.length > 0) {
    relevantLogs.forEach((log) => {
      console.log(`[${log.type}] ${log.text}`);
    });
  } else {
    console.log('No relevant logs found - this indicates update handler is not being called!');
  }
  console.log('===================\n');

  await electronApp.close();

  // Clean up the temporary user data directory
  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E] Failed to clean up test userData directory:', err);
  }
});

test.describe('CRDT Persistence Debug', () => {
  test('should show update handler being called when typing', async () => {
    // Wait for app to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Wait for the editor to appear
    const editor = page.locator('[contenteditable="true"]').first();
    await editor.waitFor({ state: 'visible', timeout: 10000 });

    // Clear any existing content
    await editor.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');

    // Clear console logs before typing
    consoleLogs.length = 0;

    console.log('\n=== STARTING TO TYPE TEST TEXT ===');

    // Type test text
    const testText = 'debug-test-xxx';
    await editor.type(testText, { delay: 100 }); // Slower typing to ensure updates are processed

    console.log('=== FINISHED TYPING TEST TEXT ===\n');

    // Debounce auto-save: no observable signal for save completion
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    console.log('=== AFTER WAITING FOR UPDATES ===\n');

    // Check what's in the editor
    const editorContent = await editor.textContent();
    console.log('Editor content after typing:', editorContent);

    // Check if we saw Y.Doc update events
    // NOTE: We cleared consoleLogs before typing (line 114), so handler setup logs won't be present
    // We only check for logs that happened during/after typing
    const yDocUpdates = consoleLogs.filter((log) =>
      log.text.includes('TipTapEditor Y.Doc] Update event fired')
    );
    const handlerCalls = consoleLogs.filter((log) =>
      log.text.includes('useNoteSync] updateHandler called')
    );

    console.log('\n=== DIAGNOSTIC INFO ===');
    console.log(`Y.Doc update events: ${yDocUpdates.length}`);
    console.log(`Handler calls: ${handlerCalls.length}`);
    console.log('=======================\n');

    // Y.Doc should receive updates when typing
    expect(yDocUpdates.length, 'Y.Doc should receive update events when typing').toBeGreaterThan(0);

    // Our handler should be called
    expect(handlerCalls.length, 'useNoteSync handler should be called for updates').toBeGreaterThan(
      0
    );

    // Verify text appears in editor
    await expect(editor).toContainText(testText);
  });

  test('should persist text after navigating away and back', async () => {
    // Wait for app to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Create a new note to test with
    await page.click('button[title="Create note"]');
    await expect(page.locator('.ProseMirror[contenteditable="true"]')).toBeVisible({
      timeout: 10000,
    });

    // Wait for the editor to appear
    const editor = page.locator('[contenteditable="true"]').first();
    await editor.waitFor({ state: 'visible', timeout: 10000 });

    // Type test text in title (H1)
    const titleText = 'Test Note Title';
    await editor.click();
    await editor.type(titleText, { delay: 50 });
    await page.keyboard.press('Enter'); // Move to body

    // Type body text
    const bodyText = 'persistence-test-body-text';
    await editor.type(bodyText, { delay: 50 });

    // Debounce auto-save: no observable signal for save completion
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify text appears
    await expect(editor).toContainText(titleText);
    await expect(editor).toContainText(bodyText);

    // Click on a different note (the welcome note) to navigate away
    const welcomeNote = page.locator(
      '[data-testid="note-list-item"]:has-text("Welcome to NoteCove")'
    );
    await welcomeNote.click();

    // Click back on our test note (look for the title)
    await page.locator(`text=${titleText}`).first().click();

    // Wait for editor to load with content
    await editor.waitFor({ state: 'visible', timeout: 10000 });
    await expect(editor).toContainText(titleText, { timeout: 10000 });

    // Check if text persists
    const editorContent = await editor.textContent();
    console.log('\n=== AFTER NAVIGATION ===');
    console.log('Editor content:', editorContent);
    console.log('========================\n');

    // This is the actual bug - text should persist but doesn't
    expect(editorContent).toContain(titleText);
    expect(editorContent).toContain(bodyText);
  });

  test('should have proper parent references in CRDT updates', async () => {
    // Wait for app to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Wait for the editor
    const editor = page.locator('[contenteditable="true"]').first();
    await editor.waitFor({ state: 'visible', timeout: 10000 });

    // Clear content
    await editor.click();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');

    // Type test text (each character creates an update)
    const testText = 'TEST';
    for (const char of testText) {
      await editor.type(char, { delay: 100 });
    }

    // Debounce auto-save + CRDT snapshot flush: no observable signal for disk writes
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD + 500);

    // Check the CRDT logs to see if parent references are correct
    // The notes are stored in testUserDataDir under a test SD
    const notesPattern = join(testUserDataDir, '*', 'notes');

    console.log('\n=== CHECKING CRDT LOGS ===');
    console.log(`Looking for notes in: ${testUserDataDir}`);

    // Find the notes directory
    let notesDir = null;
    try {
      const entries = require('fs').readdirSync(testUserDataDir);
      for (const entry of entries) {
        const candidateDir = join(testUserDataDir, entry, 'notes');
        if (existsSync(candidateDir)) {
          notesDir = candidateDir;
          break;
        }
      }
    } catch (err) {
      console.error('Failed to find notes directory:', err);
    }

    if (!notesDir) {
      console.log('⚠️  Notes directory not found, skipping CRDT check');
      return;
    }

    console.log(`Found notes directory: ${notesDir}`);

    // Run the check script
    try {
      const scriptPath = resolve(__dirname, '../../../tools/check-recent-crdt-updates.js');
      const output = execSync(`node "${scriptPath}" "${notesDir}"`, {
        encoding: 'utf-8',
        maxBuffer: 10 * 1024 * 1024,
      });
      console.log(output);

      // Check if the output indicates issues
      const hasIssues = output.includes('❌ Found') && output.includes('updates with NULL parent');
      if (hasIssues) {
        console.log('\n⚠️  CRDT updates have NULL parent references - this is the bug!');
        throw new Error('CRDT updates have NULL parent references');
      } else {
        console.log('\n✅ All CRDT updates have proper parent references');
      }
    } catch (err: any) {
      if (err.message && err.message.includes('NULL parent')) {
        throw err;
      }
      console.error('Failed to check CRDT logs:', err);
      throw err;
    }
  });
});
