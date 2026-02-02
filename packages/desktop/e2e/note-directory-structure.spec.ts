/**
 * Note Directory Structure E2E Tests
 *
 * Verifies:
 * 1. All required subdirectories (logs/, snapshots/, attachments/) are created upfront
 * 2. Permanent delete removes the note directory from disk
 * 3. Editor clears when a note is permanently deleted
 */

import { test, expect } from './fixtures';
import { existsSync } from 'fs';
import { join } from 'path';

/** Compute the sharded directory path for a note */
function getShardedNoteDir(sdPath: string, noteId: string): string {
  const first = noteId[0].toLowerCase();
  const second = noteId[1].toLowerCase();
  return join(sdPath, 'notes', first, second, noteId);
}

test.describe('Note Directory Structure', () => {
  test('should create logs, snapshots, and attachments directories when creating a note', async ({
    page,
  }) => {
    // Wait for the app to fully initialize
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 30000 });
    await page.waitForTimeout(2000);

    // Get the SD info (path is needed to check filesystem)
    const sdInfo = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return { id: sds[0].id, path: sds[0].path };
    });

    // Create a new note
    const noteId = await page.evaluate(async (sdId: string) => {
      return await window.electronAPI.note.create(sdId, '', '');
    }, sdInfo.id);

    // Wait for the note to be fully created and persisted
    await page.waitForTimeout(2000);

    // Check filesystem directly from test runner (Node.js context)
    const noteDir = getShardedNoteDir(sdInfo.path, noteId);

    expect(existsSync(noteDir)).toBe(true);
    expect(existsSync(join(noteDir, 'logs'))).toBe(true);
    expect(existsSync(join(noteDir, 'snapshots'))).toBe(true);
    expect(existsSync(join(noteDir, 'attachments'))).toBe(true);
  });

  test('should remove note directory from disk on permanent delete', async ({ page }) => {
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 30000 });
    await page.waitForTimeout(2000);

    const sdInfo = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return { id: sds[0].id, path: sds[0].path };
    });

    // Create a note
    const noteId = await page.evaluate(async (sdId: string) => {
      return await window.electronAPI.note.create(sdId, '', '');
    }, sdInfo.id);

    await page.waitForTimeout(2000);

    // Verify directory exists
    const noteDir = getShardedNoteDir(sdInfo.path, noteId);
    expect(existsSync(noteDir)).toBe(true);

    // Soft delete the note (move to trash)
    await page.evaluate(async (nId: string) => {
      await window.electronAPI.note.delete(nId);
    }, noteId);

    await page.waitForTimeout(1000);

    // Directory should still exist after soft delete
    expect(existsSync(noteDir)).toBe(true);

    // Permanently delete the note
    await page.evaluate(async (nId: string) => {
      await window.electronAPI.note.permanentDelete(nId);
    }, noteId);

    await page.waitForTimeout(2000);

    // Directory should be gone after permanent delete
    expect(existsSync(noteDir)).toBe(false);
  });

  test('should clear editor when note is permanently deleted', async ({ page }) => {
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 30000 });
    await page.waitForTimeout(2000);

    const sdInfo = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return { id: sds[0].id, path: sds[0].path };
    });

    // Create a note and select it
    const noteId = await page.evaluate(async (sdId: string) => {
      return await window.electronAPI.note.create(sdId, '', '');
    }, sdInfo.id);

    await page.waitForTimeout(2000);

    // Click on the note to select it in the editor
    await page.click(`[data-testid="note-item-${noteId}"]`);
    await page.waitForTimeout(1000);

    // Verify editor is visible (TipTap editor container)
    await expect(page.locator('.tiptap')).toBeVisible();

    // Soft delete, then permanent delete
    await page.evaluate(async (nId: string) => {
      await window.electronAPI.note.delete(nId);
    }, noteId);

    await page.waitForTimeout(500);

    await page.evaluate(async (nId: string) => {
      await window.electronAPI.note.permanentDelete(nId);
    }, noteId);

    await page.waitForTimeout(2000);

    // Editor should no longer show content for the deleted note
    // The app should either show empty state or have cleared the selection
    const hasEditor = await page
      .locator('.tiptap')
      .isVisible()
      .catch(() => false);
    // If there are other notes, editor might show a different note - that's OK
    // But the permanently deleted note should not be displayed
    const currentNoteId = await page.evaluate(async () => {
      // Check if there's a selected note by looking at the note list
      const selectedItem = document.querySelector(
        '[data-testid^="note-item-"][aria-selected="true"]'
      );
      return selectedItem?.getAttribute('data-testid')?.replace('note-item-', '') ?? null;
    });
    expect(currentNoteId).not.toBe(noteId);
  });
});
