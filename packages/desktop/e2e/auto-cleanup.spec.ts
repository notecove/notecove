/**
 * E2E tests for auto-cleanup of Recently Deleted notes
 * Phase 2.5.8: Notes List Polish
 */

import { test, expect } from './fixtures';
import { AUTO_CLEANUP_LOG } from '../src/main/debug-log-paths';
import type { Page } from './fixtures';
import path from 'path';
import fs from 'fs/promises';
import os from 'os';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForContextMenu,
  captureNoteIdForNewNoteWait,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

// Helper function to create a test note
async function createTestNote(window: Page, content: string) {
  const createButton = window.locator('button[title="Create note"]');
  const waitForNew = await captureNoteIdForNewNoteWait(window);
  await createButton.click();
  await waitForNew();

  // Type content
  const editor = window.locator('.ProseMirror');
  await editor.click();
  await window.keyboard.type(content);

  // Wait for debounce auto-save to flush so the CRDT activity log is written
  // before we manipulate timestamps. Without this, the debounced save fires
  // after setNoteTimestamp and reverts the modified field back to today.
  await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

  // Wait for note to appear in list
  const notesList = window.locator('[data-testid="notes-list"]');
  const noteItems = notesList.locator('li');
  await expect(noteItems.first()).toBeVisible();
}

// Helper to get notes list
function getNotesList(window: Page) {
  return window.locator('[data-testid="notes-list"]').locator('li');
}

/**
 * E2E tests for auto-cleanup of Recently Deleted notes
 * Uses test:setNoteTimestamp IPC handler to manipulate timestamps
 */
test.describe.configure({ mode: 'serial' });

test.describe('Auto-cleanup of Recently Deleted notes', () => {
  test('should automatically delete notes older than 30 days from Recently Deleted on app start', async ({
    launchInstance,
    storageDir,
  }) => {
    // Create temp DB path
    const testDbPath = path.join(os.tmpdir(), `notecove-test-${Date.now()}.db`);

    const { app: electronApp, window } = await launchInstance({
      storageDir,
      env: {
        TEST_DB_PATH: testDbPath,
        TEST_STORAGE_DIR: storageDir,
      },
    });

    await window.waitForLoadState('domcontentloaded');
    await window.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    // Get the SD ID for use in tests
    const sdId = await getFirstSdId(window);

    // Create a note
    await createTestNote(window, 'Old note that should be auto-cleaned');

    // Verify note appears in notes list (welcome + new note)
    let noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(2);

    // Delete the note (soft delete) - the newly created note is first
    await noteItems.first().click({ button: 'right' });
    await waitForContextMenu(window);
    const menu = window.locator('[role="menu"]');
    await menu.locator('text=Delete').click();
    await window.locator('button:has-text("Delete")').click(); // Confirm delete

    // Wait for note to disappear from All Notes list
    await expect(getNotesList(window)).toHaveCount(1, { timeout: 5000 });

    // Navigate to Recently Deleted
    await window.click('text=Recently Deleted');
    await expect(getNotesList(window)).toHaveCount(1, { timeout: 5000 });

    // Verify note is in Recently Deleted
    noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(1);

    // Get the note ID
    const noteId = await window.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id, `recently-deleted:${id}`);
      return notes[0]?.id;
    }, sdId);

    expect(noteId).toBeTruthy();

    // Set the note's modified timestamp to 31 days ago using test helper
    const thirtyOneDaysAgo = Date.now() - 31 * 24 * 60 * 60 * 1000;
    await window.evaluate(
      async ({ noteId, timestamp }) => {
        await window.electronAPI.testing.setNoteTimestamp(noteId, 'modified', timestamp);
      },
      { noteId, timestamp: thirtyOneDaysAgo }
    );

    // Verify the timestamp was applied. Under parallel load the SD watcher may
    // re-process activity logs and overwrite the value, so we retry both the
    // setter and the check until the value sticks.
    await expect(async () => {
      await window.evaluate(
        async ({ noteId, timestamp }) => {
          await window.electronAPI.testing.setNoteTimestamp(noteId, 'modified', timestamp);
        },
        { noteId, timestamp: thirtyOneDaysAgo }
      );
      const currentModified = await window.evaluate(async (id) => {
        const notes = await window.electronAPI.note.list(id, `recently-deleted:${id}`);
        return notes[0]?.modified;
      }, sdId);
      expect(currentModified).toBeLessThan(thirtyOneDaysAgo + 1000);
    }).toPass({ timeout: 15000 });

    // Restart the app to trigger auto-cleanup
    await electronApp.close();

    const { window: window2 } = await launchInstance({
      storageDir,
      env: {
        TEST_DB_PATH: testDbPath,
        TEST_STORAGE_DIR: storageDir,
      },
    });

    await window2.waitForLoadState('domcontentloaded');
    await window2.waitForSelector('[data-testid="notes-list"]', { timeout: 15000 });

    // Check what notes are in Recently Deleted (via API, not UI)
    // Note: sdId is refreshed after app restart in the test
    const currentSdId = await getFirstSdId(window2);
    const remainingNotes = await window2.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id, `recently-deleted:${id}`);
      return notes.map((n) => ({
        id: n.id,
        title: n.title,
        modified: n.modified,
        deleted: n.deleted,
      }));
    }, currentSdId);
    console.log('[Test] Notes remaining in Recently Deleted after restart:', remainingNotes);

    // Verify the old note has been permanently deleted
    expect(remainingNotes).toHaveLength(0);

    // Clean up test DB
    try {
      await fs.unlink(testDbPath);
    } catch {
      // Ignore cleanup errors
    }
  });

  test('should not delete notes younger than 30 days from Recently Deleted', async ({
    launchInstance,
    storageDir,
  }) => {
    // Create temp DB path
    const testDbPath = path.join(os.tmpdir(), `notecove-test-${Date.now()}.db`);

    const { app: electronApp, window } = await launchInstance({
      storageDir,
      env: {
        TEST_DB_PATH: testDbPath,
        TEST_STORAGE_DIR: storageDir,
      },
    });

    await window.waitForLoadState('domcontentloaded');
    await window.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    const sdId = await getFirstSdId(window);

    // Create a note
    await createTestNote(window, 'Recent note that should NOT be auto-cleaned');

    // Delete the note (soft delete) - the newly created note is first
    let noteItems = getNotesList(window);
    await noteItems.first().click({ button: 'right' });
    await waitForContextMenu(window);
    const menu = window.locator('[role="menu"]');
    await menu.locator('text=Delete').click();
    await window.locator('button:has-text("Delete")').click();

    // Wait for the note to actually be removed from the list (soft delete moves it to Recently Deleted)
    await expect(getNotesList(window)).toHaveCount(1, { timeout: 5000 });

    // Debug: Check what notes are in the database before restart
    const notesBeforeRestart = await window.evaluate(async (id) => {
      // Get all notes (including deleted) from the SD
      const allNotes = await window.electronAPI.note.list(id, null);
      const deletedNotes = await window.electronAPI.note.list(id, `recently-deleted:${id}`);
      return {
        all: allNotes.map((n) => ({
          id: n.id,
          title: n.title,
          deleted: n.deleted,
          modified: n.modified,
        })),
        deleted: deletedNotes.map((n) => ({
          id: n.id,
          title: n.title,
          deleted: n.deleted,
          modified: n.modified,
        })),
      };
    }, sdId);
    console.log('[Test] Notes before restart - all:', notesBeforeRestart.all);
    console.log('[Test] Notes before restart - deleted:', notesBeforeRestart.deleted);

    // Query database directly using sqlite3 before restart
    const { execSync } = await import('child_process');
    const dbContentBefore = execSync(
      `sqlite3 "${testDbPath}" "SELECT id, title, deleted, modified FROM notes"`,
      {
        encoding: 'utf-8',
      }
    );
    console.log('[Test] Database contents before restart:\n', dbContentBefore);

    // Restart the app to trigger auto-cleanup
    await electronApp.close();

    // Query database after close but before restart
    const dbContentAfterClose = execSync(
      `sqlite3 "${testDbPath}" "SELECT id, title, deleted, modified FROM notes"`,
      {
        encoding: 'utf-8',
      }
    );
    console.log('[Test] Database contents after close (before restart):\n', dbContentAfterClose);

    // Also check the storage directory for CRDT files
    const notesDirContent = execSync(
      `ls -la "${storageDir}/notes/" 2>/dev/null || echo "no notes dir"`,
      {
        encoding: 'utf-8',
      }
    );
    console.log('[Test] Notes directory after close:\n', notesDirContent);

    const { window: window2 } = await launchInstance({
      storageDir,
      env: {
        TEST_DB_PATH: testDbPath,
        TEST_STORAGE_DIR: storageDir,
      },
    });

    await window2.waitForLoadState('domcontentloaded');
    await window2.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    // Debug: Check what notes are in the database after restart (before navigating to Recently Deleted)
    // Note: Need to get fresh SD ID after restart
    const sdIdAfterRestart = await getFirstSdId(window2);
    const notesAfterRestart = await window2.evaluate(async (id) => {
      const allNotes = await window.electronAPI.note.list(id, null);
      const deletedNotes = await window.electronAPI.note.list(id, `recently-deleted:${id}`);
      return {
        all: allNotes.map((n) => ({
          id: n.id,
          title: n.title,
          deleted: n.deleted,
          modified: n.modified,
        })),
        deleted: deletedNotes.map((n) => ({
          id: n.id,
          title: n.title,
          deleted: n.deleted,
          modified: n.modified,
        })),
      };
    }, sdIdAfterRestart);
    console.log('[Test] Notes after restart - all:', notesAfterRestart.all);
    console.log('[Test] Notes after restart - deleted:', notesAfterRestart.deleted);

    // Query database directly after restart
    const dbContentAfterRestart = execSync(
      `sqlite3 "${testDbPath}" "SELECT id, title, deleted, modified FROM notes"`,
      {
        encoding: 'utf-8',
      }
    );
    console.log('[Test] Database contents after restart (via sqlite3):\n', dbContentAfterRestart);

    // Check auto-cleanup log
    try {
      const fs = await import('fs/promises');
      const logContent = await fs.readFile(AUTO_CLEANUP_LOG, 'utf-8');
      console.log('[Test] Auto-cleanup log:', logContent || '(empty)');
    } catch {
      console.log('[Test] Auto-cleanup log: (file not found)');
    }

    // Navigate to Recently Deleted
    await window2.click('text=Recently Deleted');

    // Verify the recent note is still there
    const remainingItems = getNotesList(window2);
    await expect(remainingItems).toHaveCount(1);

    // Clean up test DB
    try {
      await fs.unlink(testDbPath);
    } catch {
      // Ignore cleanup errors
    }
  });

  test('should log auto-cleanup activity', async ({ launchInstance, storageDir }) => {
    // Create temp DB path
    const testDbPath = path.join(os.tmpdir(), `notecove-test-${Date.now()}.db`);

    const { app: electronApp, window } = await launchInstance({
      storageDir,
      env: {
        TEST_DB_PATH: testDbPath,
        TEST_STORAGE_DIR: storageDir,
      },
    });

    await window.waitForLoadState('domcontentloaded');
    await window.waitForSelector('[data-testid="notes-list"]', { timeout: 10000 });

    const sdId = await getFirstSdId(window);

    // This test verifies that auto-cleanup logs what it does
    // We'll check the log file for cleanup messages

    // Create and delete a note
    await createTestNote(window, 'Note to be cleaned');

    // Delete the note (soft delete) - the newly created note is first
    let noteItems = getNotesList(window);
    await noteItems.first().click({ button: 'right' });
    await waitForContextMenu(window);
    const menu = window.locator('[role="menu"]');
    await menu.locator('text=Delete').click();
    await window.locator('button:has-text("Delete")').click();
    // Wait for note to be moved to Recently Deleted
    await expect(getNotesList(window)).toHaveCount(1, { timeout: 5000 });

    // Set note's timestamp to 31 days ago
    const noteId = await window.evaluate(async (id) => {
      const notes = await window.electronAPI.note.list(id, `recently-deleted:${id}`);
      return notes[0]?.id;
    }, sdId);

    const thirtyOneDaysAgo = Date.now() - 31 * 24 * 60 * 60 * 1000;
    await window.evaluate(
      async ({ noteId, timestamp }) => {
        await window.electronAPI.testing.setNoteTimestamp(noteId, 'modified', timestamp);
      },
      { noteId, timestamp: thirtyOneDaysAgo }
    );

    // Clear log file before restart
    await fs.writeFile(AUTO_CLEANUP_LOG, '');

    // Restart to trigger auto-cleanup
    await electronApp.close();

    const { window: window2 } = await launchInstance({
      storageDir,
      env: {
        TEST_DB_PATH: testDbPath,
        TEST_STORAGE_DIR: storageDir,
      },
    });

    await window2.waitForLoadState('domcontentloaded');
    await window2.waitForSelector('[data-testid="notes-list"]', { timeout: 15000 });

    // Check that cleanup was logged to file
    const logContent = await fs.readFile(AUTO_CLEANUP_LOG, 'utf-8');
    expect(logContent).toContain('auto-cleanup');
    expect(logContent).toContain('Permanently deleting note');

    // Clean up test DB
    try {
      await fs.unlink(testDbPath);
    } catch {
      // Ignore cleanup errors
    }
  });
});
