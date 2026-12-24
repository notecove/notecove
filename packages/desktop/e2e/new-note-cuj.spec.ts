/**
 * E2E tests for the New Note critical user journey (CUJ)
 *
 * Regression test for: Cmd-N / File>New Note shows error
 *
 * The bug: when in "All Notes" view, note creation passed folderId = '' (empty
 * string) instead of null to the IPC handler, causing the note to be stored
 * with folder_id = '' in SQLite. Notes in "All Notes" are fetched with
 * WHERE folder_id IS NULL, so the new note didn't appear — and the notes
 * panel showed an error message.
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { getFirstSdId } from './utils/sd-helpers';

test.describe('New Note CUJ', () => {
  test.describe.configure({ mode: 'serial' });

  test('should create note from All Notes view without error', async ({ page }) => {
    await waitForEditorReady(page);

    // Ensure we're in "All Notes" view by clicking the All Notes entry in the sidebar
    // The app starts in All Notes by default; click to be explicit
    const allNotesItem = page.locator('[data-testid="folder-item-all-notes"]');
    if (await allNotesItem.isVisible({ timeout: 3000 }).catch(() => false)) {
      await allNotesItem.click();
    }

    // Dispatch the same custom event that Cmd-N and File>New Note dispatch
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('notecove:createNote'));
    });

    // Wait for editor to be ready (note was created and selected)
    await waitForEditorReady(page);

    // Assert: no error message shown in the notes panel
    const errorText = page.locator('text=Error:');
    await expect(errorText).not.toBeVisible({ timeout: 3000 });

    // Assert: a selected note-list item exists (note appeared in the list)
    const selectedNote = page.locator('[data-testid="note-list-item"].Mui-selected');
    await expect(selectedNote).toBeVisible({ timeout: 5000 });
  });

  test('should create note from a folder view without error', async ({ page }) => {
    await waitForEditorReady(page);

    const sdId = await getFirstSdId(page);

    // Create a folder to test from
    const folderId = await page.evaluate(
      async ({ sdId }) => {
        const result = await (
          window as Window & { electronAPI: typeof window.electronAPI }
        ).electronAPI.folder.create(sdId, null, 'Test Folder');
        return result;
      },
      { sdId }
    );
    expect(folderId).toBeTruthy();

    // Navigate to the folder by clicking it in the sidebar
    const folderItem = page.locator(`[data-testid="folder-tree-node-${folderId}"]`);
    await expect(folderItem).toBeVisible({ timeout: 5000 });
    await folderItem.click();

    // Dispatch the same custom event as Cmd-N
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('notecove:createNote'));
    });

    await waitForEditorReady(page);

    // Assert: no error message shown
    const errorText = page.locator('text=Error:');
    await expect(errorText).not.toBeVisible({ timeout: 3000 });

    // Assert: a selected note-list item exists
    const selectedNote = page.locator('[data-testid="note-list-item"].Mui-selected');
    await expect(selectedNote).toBeVisible({ timeout: 5000 });
  });
});
