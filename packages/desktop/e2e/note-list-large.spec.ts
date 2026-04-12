/**
 * E2E Tests for Large Notes List Performance
 *
 * Regression guard written BEFORE the virtualization refactor.
 * Verifies that the notes list works correctly with 100+ notes:
 * - The list renders without crashing
 * - Note selection works (editor becomes ready)
 * - Switching between notes works
 * - Scrolling reveals off-screen notes
 * - Items after the fold are clickable
 *
 * These tests must pass both before and after the virtualization refactor.
 */

import { test, expect, type Page } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

const NOTE_COUNT = 100;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Batch-create N notes in a folder via IPC. Returns note IDs in creation order. */
async function createManyNotes(
  page: Page,
  sdId: string,
  folderId: string,
  count: number
): Promise<string[]> {
  return page.evaluate(
    async ({ sdId, folderId, count }) => {
      const ids: string[] = [];
      for (let i = 0; i < count; i++) {
        const noteId = await window.electronAPI.note.create(sdId, folderId, '');
        // Pad to 3 digits so alphabetical order = creation order
        const label = String(i + 1).padStart(3, '0');
        await window.electronAPI.note.updateTitle(noteId, `Note ${label}`);
        ids.push(noteId);
      }
      return ids;
    },
    { sdId, folderId, count }
  );
}

/** Create a folder and return its ID. */
async function createFolder(page: Page, sdId: string, name: string): Promise<string> {
  return page.evaluate(
    async ({ sdId, name }) => window.electronAPI.folder.create(sdId, null, name),
    { sdId, name }
  );
}

/** Click the folder in the sidebar to navigate to it. */
async function navigateToFolder(page: Page, folderName: string): Promise<void> {
  const folderButton = page
    .locator('[data-testid^="folder-tree-node-"]', { hasText: folderName })
    .first();
  await folderButton.click();
  await expect(page.locator('[data-testid="notes-list"]')).toBeVisible({ timeout: 10000 });
}

/** Scroll the notes list to the bottom. */
async function scrollNotesListToBottom(page: Page): Promise<void> {
  await page.locator('[data-testid="notes-list"]').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('Large notes list', () => {
  let sdId: string;

  test.beforeEach(async ({ page }) => {
    await page.waitForSelector('[data-testid="notes-list"]', { timeout: 15000 });
    sdId = await getFirstSdId(page);

    // Create a folder with NOTE_COUNT notes
    const folderId = await createFolder(page, sdId, 'Large List Folder');
    await createManyNotes(page, sdId, folderId, NOTE_COUNT);

    // Navigate to the folder and wait for the list to render
    await navigateToFolder(page, 'Large List Folder');
  });

  test('notes list renders without crashing with 100 notes', async ({ page }) => {
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible();

    // The most recently modified note (Note 100) should appear at the top
    await expect(notesList.locator('[data-testid="note-title"]').first()).toContainText('Note', {
      timeout: 10000,
    });
  });

  test('clicking a note opens the editor', async ({ page }) => {
    // Click the first note in the list
    const firstItem = page.locator('[data-testid="note-list-item"]').first();
    await expect(firstItem).toBeVisible({ timeout: 10000 });
    await firstItem.click();

    // Editor should become ready
    await waitForEditorReady(page, { timeout: 10000 });
  });

  test('switching between notes does not crash', async ({ page }) => {
    const noteItems = page.locator('[data-testid="note-list-item"]');
    await expect(noteItems.first()).toBeVisible({ timeout: 10000 });

    // Click the first note
    await noteItems.first().click();
    await waitForEditorReady(page, { timeout: 10000 });

    // Click the second note
    await noteItems.nth(1).click();
    await waitForEditorReady(page, { timeout: 10000 });

    // Click the third note — list and editor should still be intact
    await noteItems.nth(2).click();
    await waitForEditorReady(page, { timeout: 10000 });

    // The list should still be visible
    await expect(page.locator('[data-testid="notes-list"]')).toBeVisible();
  });

  test('scrolling reveals notes not initially visible', async ({ page }) => {
    const notesList = page.locator('[data-testid="notes-list"]');
    await expect(notesList).toBeVisible();

    // The earliest-created note ("Note 001") should not be visible before scrolling
    // (list is sorted by modified desc, so Note 100 is at the top)
    // Scroll to the bottom
    await scrollNotesListToBottom(page);

    // After scrolling, Note 001 should be visible
    await expect(notesList.getByText('Note 001').first()).toBeVisible({ timeout: 5000 });
  });

  test('clicking a note revealed by scrolling opens it in the editor', async ({ page }) => {
    const notesList = page.locator('[data-testid="notes-list"]');

    // Scroll to the bottom to reveal early notes
    await scrollNotesListToBottom(page);

    // Note 001 should now be visible — click it
    const earliestNote = notesList.getByText('Note 001').first();
    await expect(earliestNote).toBeVisible({ timeout: 5000 });
    await earliestNote.click();

    // Editor should become ready
    await waitForEditorReady(page, { timeout: 10000 });

    // The note list should still be intact
    await expect(notesList).toBeVisible();
  });

  test('rapid note switching stays stable', async ({ page }) => {
    const noteItems = page.locator('[data-testid="note-list-item"]');
    await expect(noteItems.first()).toBeVisible({ timeout: 10000 });

    // Rapidly click through 5 notes
    for (let i = 0; i < 5; i++) {
      await noteItems.nth(i).click();
    }

    // After rapid switching the app should still be alive
    await waitForEditorReady(page, { timeout: 10000 });
    await expect(page.locator('[data-testid="notes-list"]')).toBeVisible();
  });
});
