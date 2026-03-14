/**
 * E2E tests for Spurious Update Prevention
 *
 * Tests that opening a note (without editing) does NOT:
 * 1. Update the modified timestamp
 * 2. Write to the CRDT log
 *
 * This is a regression test for the bug where TipTap initialization
 * updates were being treated as real edits.
 *
 * @see plans/yjs-client-doc-id-architecture/GAP-ANALYSIS.md
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve } from 'path';
import { mkdtempSync, rmSync, readdirSync, statSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DEBOUNCE_SAVE_PERIOD, waitForEditorReady } from './utils/e2e-wait-helpers';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  // Create a unique temporary directory for this test's userData
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-spurious-'));
  console.log('[E2E] Launching Electron with userData at:', testUserDataDir);

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  electronApp.on('console', (msg) => {
    console.log('[Electron Console]:', msg.text());
  });

  page = await electronApp.firstWindow();

  // Capture renderer console logs - important for debugging
  page.on('console', (msg) => {
    const text = msg.text();
    // Log all useNoteSync messages to help debug
    if (text.includes('useNoteSync') || text.includes('CRDT')) {
      console.log('[Renderer]:', text);
    }
  });
}, 60000);

test.afterEach(async () => {
  if (electronApp) {
    await electronApp.close();
  }

  // Clean up the temporary user data directory
  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E] Failed to clean up test userData directory:', err);
  }
});

// Run tests serially since they share Electron process resources
test.describe.serial('Spurious Update Prevention', () => {
  test('opening a note should NOT update the modified timestamp', async () => {
    // Wait for app to fully load
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    // Wait for the welcome note to appear and be loaded
    const editor = page.locator('[contenteditable="true"]').first();
    await editor.waitFor({ state: 'visible', timeout: 10000 });

    // Wait for the note to be fully loaded (editor becomes editable)
    await waitForEditorReady(page);
    // Wait for debounce auto-save period to ensure initial save completes
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get the current note's ID and modified timestamp
    const noteInfo1 = await page.evaluate(async () => {
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) return null;
      const notes = await window.electronAPI.note.list(sdId);
      if (notes.length === 0) return null;
      const noteId = notes[0].id;
      const note = await window.electronAPI.testing.getNoteById(noteId);
      return { id: noteId, modified: note?.modified };
    });

    expect(noteInfo1).not.toBeNull();
    console.log('[E2E] Initial note state:', noteInfo1);

    // Now close the note by creating a new one and switching to it
    // This unloads the original note
    // Create a new note using the create button (Meta+n may not work in Playwright)
    await page.click('button[title="Create note"]');
    // Wait for new note to appear in list
    await expect(page.locator('[data-testid="note-list-item"]')).toHaveCount(2, { timeout: 15000 });

    // Switch back to the original note (click on it in the list)
    // The note list should show both notes now
    const noteListItems = page.locator('[data-testid="note-list-item"]');
    const noteCount = await noteListItems.count();

    // If we have multiple notes, click on the second one (the original welcome note)
    // Notes are sorted by modified time, so the new note should be first
    if (noteCount >= 2) {
      await noteListItems.nth(1).click();
    } else {
      // Fall back to clicking the first note
      await noteListItems.first().click();
    }

    // Wait for note content to load and debounce save to settle
    await waitForEditorReady(page);
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get the modified timestamp again
    const noteInfo2 = await page.evaluate(async (originalId) => {
      const note = await window.electronAPI.testing.getNoteById(originalId);
      return { id: originalId, modified: note?.modified };
    }, noteInfo1!.id);

    console.log('[E2E] After re-opening note:', noteInfo2);

    // The modified timestamp should NOT have changed
    // This is the key assertion - if it fails, spurious updates are happening
    expect(noteInfo2?.modified).toBe(noteInfo1?.modified);
  });

  test('typing in a note SHOULD update the modified timestamp', async () => {
    // Wait for app to fully load
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    // Wait for the welcome note editor
    await waitForEditorReady(page);
    const editor = page.locator('[contenteditable="true"]').first();
    // Wait for debounce auto-save period to ensure initial save completes
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get the current note's ID and modified timestamp
    const noteInfo1 = await page.evaluate(async () => {
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) return null;
      const notes = await window.electronAPI.note.list(sdId);
      if (notes.length === 0) return null;
      const noteId = notes[0].id;
      const note = await window.electronAPI.testing.getNoteById(noteId);
      return { id: noteId, modified: note?.modified };
    });

    expect(noteInfo1).not.toBeNull();
    console.log('[E2E] Before typing:', noteInfo1);

    // Type something in the editor
    await editor.click();
    await page.keyboard.type('Test edit for timestamp verification');

    // Wait for debounce auto-save to process the edit
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get the modified timestamp again
    const noteInfo2 = await page.evaluate(async (originalId) => {
      const note = await window.electronAPI.testing.getNoteById(originalId);
      return { id: originalId, modified: note?.modified };
    }, noteInfo1!.id);

    console.log('[E2E] After typing:', noteInfo2);

    // The modified timestamp SHOULD have changed (user made a real edit)
    expect(noteInfo2?.modified).toBeGreaterThan(noteInfo1!.modified!);
  });

  test('opening a note should NOT write to CRDT log', async () => {
    // Wait for app to fully load
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    // Wait for the welcome note to appear and be loaded
    await waitForEditorReady(page);
    // Wait for debounce auto-save period to ensure initial save completes
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get the SD path and note ID
    const noteInfo = await page.evaluate(async () => {
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) return null;
      const notes = await window.electronAPI.note.list(sdId);
      if (notes.length === 0) return null;
      const sds = await window.electronAPI.sd.list();
      return {
        noteId: notes[0].id,
        sdPath: sds[0]?.path,
      };
    });

    expect(noteInfo).not.toBeNull();
    expect(noteInfo?.sdPath).toBeTruthy();

    // Find the CRDT log directory for this note
    const notesDir = join(noteInfo!.sdPath!, 'notes');

    // Helper to count total log file size
    const getLogFilesInfo = (
      baseDir: string,
      noteId: string
    ): { count: number; totalSize: number } => {
      let count = 0;
      let totalSize = 0;

      const findLogs = (dir: string) => {
        try {
          const entries = readdirSync(dir, { withFileTypes: true });
          for (const entry of entries) {
            const fullPath = join(dir, entry.name);
            if (entry.isDirectory()) {
              // Check if this directory name matches part of our noteId (sharding)
              findLogs(fullPath);
            } else if (entry.name.endsWith('.log') && dir.includes(noteId.substring(0, 4))) {
              count++;
              totalSize += statSync(fullPath).size;
            }
          }
        } catch {
          // Directory might not exist
        }
      };

      findLogs(baseDir);
      return { count, totalSize };
    };

    // Get initial log state
    const logsBefore = getLogFilesInfo(notesDir, noteInfo!.noteId);
    console.log('[E2E] CRDT logs before re-open:', logsBefore);

    // Close the note by creating a new one
    await page.click('button[title="Create note"]');
    await expect(page.locator('[data-testid="note-list-item"]')).toHaveCount(2, { timeout: 10000 });

    // Switch back to the original note
    const noteListItems = page.locator('[data-testid="note-list-item"]');
    const noteCount = await noteListItems.count();
    if (noteCount >= 2) {
      await noteListItems.nth(1).click();
    } else {
      await noteListItems.first().click();
    }

    // Wait for note content to load and debounce save to settle
    await waitForEditorReady(page);
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get log state after re-opening
    const logsAfter = getLogFilesInfo(notesDir, noteInfo!.noteId);
    console.log('[E2E] CRDT logs after re-open:', logsAfter);

    // The log file size should NOT have increased
    // (allowing for small variations due to timing, but not significant increases)
    const sizeDiff = logsAfter.totalSize - logsBefore.totalSize;
    console.log('[E2E] Log size difference:', sizeDiff, 'bytes');

    // If spurious updates are happening, we'd see ~769+ bytes added
    // Allow a small margin for any legitimate metadata updates
    expect(sizeDiff).toBeLessThan(100);
  });
});
