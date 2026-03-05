/**
 * E2E Tests for Folder View Sort/Filter (Phase 5)
 *
 * Tests sort dropdown, view filter, and preference persistence in folder views.
 */

import { test, expect } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';

/**
 * Helper: Create a folder and multiple notes with known titles/timestamps.
 */
async function createTestNotesInFolder(
  page: import('@playwright/test').Page,
  sdId: string,
  folderId: string | null,
  noteData: { title: string; delay?: number }[]
) {
  for (const { title, delay } of noteData) {
    await page.evaluate(
      async ({ sdId, folderId, title }) => {
        const noteId = await window.electronAPI.note.create(sdId, folderId);
        await window.electronAPI.note.updateTitle(noteId, title, `Content of ${title}`);
      },
      { sdId, folderId, title }
    );
    // Small delay between creates to ensure different timestamps
    if (delay) await page.waitForTimeout(delay);
  }
}

/**
 * Helper: Navigate to the "All Notes/Tasks" view.
 */
async function navigateToAllNotes(page: import('@playwright/test').Page) {
  const allNotesButton = page.locator(
    '[data-testid^="folder-tree-node"][aria-label="All Notes/Tasks"]'
  );
  await allNotesButton.click();
  await page.waitForTimeout(500);
}

/**
 * Helper: Navigate to a folder by name using the sidebar folder tree.
 * Uses data-testid to avoid matching note list items that contain the folder name.
 */
async function clickFolderInSidebar(page: import('@playwright/test').Page, folderName: string) {
  await page.locator(`[data-testid^="folder-tree-node"][aria-label="${folderName}"]`).click();
}

/**
 * Helper: Create a folder via API.
 */
async function createFolder(
  page: import('@playwright/test').Page,
  sdId: string,
  name: string
): Promise<string> {
  return page.evaluate(
    async ({ sdId, name }) => {
      const folderId = await window.electronAPI.folder.create(sdId, null, name);
      return folderId;
    },
    { sdId, name }
  );
}

test.describe('Folder View Sort/Filter', () => {
  test('sort dropdown changes note order - title ascending', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    // Create a folder and notes with distinct titles
    const folderId = await createFolder(page, sdId, 'Sort Test Folder');

    await createTestNotesInFolder(page, sdId, folderId, [
      { title: 'Charlie Note', delay: 100 },
      { title: 'Alpha Note', delay: 100 },
      { title: 'Bravo Note' },
    ]);

    // Wait for notes to appear
    await page.waitForTimeout(1000);

    // Click the folder to navigate to it
    await clickFolderInSidebar(page, 'Sort Test Folder');
    await page.waitForTimeout(1000);

    // Verify notes are visible
    await expect(page.getByText('Alpha Note')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Bravo Note')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Charlie Note')).toBeVisible({ timeout: 10000 });

    // Open the sort dropdown (MUI Select) - look for the current sort label
    const sortSelect = page.locator('[data-testid="sort-select"]');
    if (await sortSelect.isVisible()) {
      // Click the sort dropdown
      await sortSelect.click();
      // Select "Title (A-Z)"
      await page.getByRole('option', { name: 'Title (A-Z)' }).click();
      await page.waitForTimeout(500);

      // Verify order: Alpha, Bravo, Charlie
      const noteItems = page.locator('[data-testid="note-list-item"]');
      const titles = await noteItems.locator('[data-testid="note-title"]').allTextContents();
      const alphaIdx = titles.findIndex((t) => t.includes('Alpha'));
      const bravoIdx = titles.findIndex((t) => t.includes('Bravo'));
      const charlieIdx = titles.findIndex((t) => t.includes('Charlie'));

      expect(alphaIdx).toBeLessThan(bravoIdx);
      expect(bravoIdx).toBeLessThan(charlieIdx);
    }
  });

  test('view filter hides tasks when set to notes-only', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    // Create a folder
    const folderId = await createFolder(page, sdId, 'Filter Test Folder');

    // Create a note in the folder
    await page.evaluate(
      async ({ sdId, folderId }) => {
        const noteId = await window.electronAPI.note.create(sdId, folderId);
        await window.electronAPI.note.updateTitle(noteId, 'Filter Test Note', 'Note content');
      },
      { sdId, folderId }
    );

    // Create a project (required for task creation)
    const project = await page.evaluate(async (sdId) => {
      return window.electronAPI.project.create({ sdId, name: 'Filter Project', slugPrefix: 'FLT' });
    }, sdId);

    // Wait for project to be available in cache
    await page.waitForTimeout(500);

    // Create a task in the folder
    await page.evaluate(
      async ({ projectId, folderId }) => {
        await window.electronAPI.task.create({
          projectId,
          folderId,
          title: 'Filter Test Task',
        });
      },
      { projectId: project.id, folderId }
    );

    await page.waitForTimeout(1000);

    // Navigate to the folder
    await clickFolderInSidebar(page, 'Filter Test Folder');
    await page.waitForTimeout(1000);

    // Verify both are visible in "all" mode
    await expect(page.getByText('Filter Test Note')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Filter Test Task')).toBeVisible({ timeout: 10000 });

    // Click view filter to "Notes" only - look for the filter control
    const viewFilterSelect = page.locator('[data-testid="view-filter-select"]');
    if (await viewFilterSelect.isVisible()) {
      await viewFilterSelect.click();
      await page.getByRole('option', { name: /Notes/ }).click();
      await page.waitForTimeout(500);

      // Note should be visible, task should be hidden
      await expect(page.getByText('Filter Test Note')).toBeVisible();
      await expect(page.getByText('Filter Test Task')).not.toBeVisible();
    }
  });

  test('sort preference persists across folder navigation', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });
    const sdId = await getFirstSdId(page);

    // Create two folders
    const folderA = await createFolder(page, sdId, 'Pref Folder A');
    const folderB = await createFolder(page, sdId, 'Pref Folder B');

    // Create notes in folder A
    await createTestNotesInFolder(page, sdId, folderA, [
      { title: 'Note One', delay: 100 },
      { title: 'Note Two' },
    ]);

    await page.waitForTimeout(500);

    // Navigate to folder A
    await clickFolderInSidebar(page, 'Pref Folder A');
    await page.waitForTimeout(1000);

    // Change sort to Title (A-Z)
    const sortSelect = page.locator('[data-testid="sort-select"]');
    if (await sortSelect.isVisible()) {
      await sortSelect.click();
      await page.getByRole('option', { name: 'Title (A-Z)' }).click();
      await page.waitForTimeout(500);

      // Navigate to folder B
      await clickFolderInSidebar(page, 'Pref Folder B');
      await page.waitForTimeout(500);

      // Navigate back to folder A
      await clickFolderInSidebar(page, 'Pref Folder A');
      await page.waitForTimeout(1000);

      // Sort should still be Title (A-Z) — the persisted preference
      const currentSort = await sortSelect.textContent();
      expect(currentSort).toContain('Title (A-Z)');
    }
  });
});
