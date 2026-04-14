/**
 * E2E Tests for Smart Folders (Phase 4)
 *
 * Tests creating, viewing, editing, duplicating, and deleting smart folders.
 */

import { test, expect } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import {
  waitForEditorReady,
  SD_INIT_SETTLE,
  DEBOUNCE_SAVE_PERIOD,
  KEYBOARD_SETTLE,
} from './utils/e2e-wait-helpers';

/**
 * Helper: Create a smart folder via the API and wait for it to appear in the sidebar.
 */
async function createSmartFolderAndWait(
  page: import('@playwright/test').Page,
  sdId: string,
  name: string,
  options?: {
    icon?: string;
    filter?: Record<string, unknown>;
    sort?: Record<string, unknown>;
  }
) {
  const icon = options?.icon ?? 'filter';
  const filter = options?.filter ?? {
    version: 1,
    itemTypes: ['note', 'task'],
    folderIds: null,
    includeSubfolders: true,
    tagFilter: null,
    textSearch: null,
    createdAfter: null,
    createdBefore: null,
    modifiedAfter: null,
    modifiedBefore: null,
    combineMode: 'and',
  };
  const sort = options?.sort ?? { field: 'modified', direction: 'desc' };

  const sfId = await page.evaluate(
    async ({ sdId, name, icon, filter, sort }) => {
      const sf = await window.electronAPI.smartFolder.create(
        sdId,
        name,
        icon,
        filter as Parameters<typeof window.electronAPI.smartFolder.create>[3],
        sort as Parameters<typeof window.electronAPI.smartFolder.create>[4]
      );
      return sf.id;
    },
    { sdId, name, icon, filter, sort }
  );

  // Wait for the folder to appear in the sidebar (IPC handler syncs cache before broadcasting)
  await expect(page.getByText(name)).toBeVisible({ timeout: 10000 });

  return sfId;
}

test.describe('Smart Folders', () => {
  test('create a smart folder and see it in the sidebar', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    const sdId = await getFirstSdId(page);

    await createSmartFolderAndWait(page, sdId, 'My Test Filter');

    // Verify it's in the smart folders section
    const smartFolderButton = page.getByRole('button', { name: /My Test Filter/ });
    await expect(smartFolderButton).toBeVisible();
  });

  test('click a smart folder to view its results', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    const sdId = await getFirstSdId(page);

    // Create a note first
    await page.evaluate(
      async ({ sdId }) => {
        await window.electronAPI.note.create(sdId, null);
      },
      { sdId }
    );

    // Wait for the note to be synced to the cache (sidebar count updates)
    // The sidebar "All Notes/Tasks" badge should show at least 2 (welcome + created)
    await expect(page.getByText('2', { exact: true })).toBeVisible({ timeout: 10000 });

    const sfId = await createSmartFolderAndWait(page, sdId, 'All Items');

    // Click on the smart folder in the sidebar
    const smartFolderButton = page.getByRole('button', { name: /All Items/ });
    await smartFolderButton.click();

    // Should show at least 1 item - smart folder header shows "N items"
    await expect(page.getByText(/[1-9]\d* items?/)).toBeVisible({ timeout: 10000 });
  });

  test('smart folder shows empty state when no items match', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    const sdId = await getFirstSdId(page);

    await createSmartFolderAndWait(page, sdId, 'Empty Filter', {
      filter: {
        version: 1,
        itemTypes: ['note'],
        folderIds: null,
        includeSubfolders: true,
        tagFilter: null,
        textSearch: 'xyznonexistenttextxyz',
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and',
      },
    });

    // Click the smart folder
    const smartFolderButton = page.getByRole('button', { name: /Empty Filter/ });
    await smartFolderButton.click();

    // Should show the empty state message
    await expect(page.getByText(/No items match this smart folder/)).toBeVisible({
      timeout: 10000,
    });
  });

  test('delete a smart folder via context menu', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    const sdId = await getFirstSdId(page);

    await createSmartFolderAndWait(page, sdId, 'Delete Me', { icon: 'star' });

    // Click the 3-dot menu button on the smart folder row
    const smartFolderButton = page.getByRole('button', { name: /Delete Me/ });
    const moreButton = smartFolderButton.getByTitle('More options');
    await moreButton.click();

    // Click Delete from context menu
    await page.getByRole('menuitem', { name: 'Delete' }).click();

    // Confirm deletion in the dialog
    const deleteDialog = page.getByRole('dialog');
    await expect(deleteDialog).toBeVisible();
    await expect(deleteDialog.getByText(/Delete Me/)).toBeVisible();
    await deleteDialog.getByRole('button', { name: 'Delete' }).click();

    // Smart folder should be gone from the sidebar
    await expect(smartFolderButton).not.toBeVisible({ timeout: 10000 });
  });

  test('text search filter returns matching results', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    const sdId = await getFirstSdId(page);

    // Create a note and set its title to something searchable
    await page.evaluate(
      async ({ sdId }) => {
        const noteId = await window.electronAPI.note.create(sdId, null);
        await window.electronAPI.note.updateTitle(
          noteId,
          'Unique Search Target Alpha',
          'This note has unique search target alpha content'
        );
      },
      { sdId }
    );

    // Wait for the note to be indexed — no observable signal
    await page.waitForTimeout(SD_INIT_SETTLE);

    // Create a smart folder that filters by text search
    const sfId = await createSmartFolderAndWait(page, sdId, 'Search Test', {
      filter: {
        version: 1,
        itemTypes: ['note', 'task'],
        folderIds: null,
        includeSubfolders: true,
        tagFilter: null,
        textSearch: 'alpha',
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and',
      },
    });

    // Verify the smart folder query returns results via API
    const queryResults = await page.evaluate(
      async ({ sfId }) => {
        return window.electronAPI.smartFolder.query(sfId);
      },
      { sfId }
    );
    expect(queryResults.length).toBeGreaterThanOrEqual(1);

    // Click the smart folder
    await page.getByRole('button', { name: /Search Test/ }).click();

    // Should show at least 1 item matching the text search
    await expect(page.getByText(/[1-9]\d* items?/)).toBeVisible({ timeout: 10000 });
  });

  test('notes-only text search filter returns matching results', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    const sdId = await getFirstSdId(page);

    // Create a note with searchable content
    await page.evaluate(
      async ({ sdId }) => {
        const noteId = await window.electronAPI.note.create(sdId, null);
        await window.electronAPI.note.updateTitle(
          noteId,
          'Beta Note Title',
          'This note has beta keyword for search'
        );
      },
      { sdId }
    );

    // Wait for the note to be indexed — no observable signal
    await page.waitForTimeout(SD_INIT_SETTLE);

    // Create smart folder with notes-only text search
    const sfId = await createSmartFolderAndWait(page, sdId, 'Notes Only Search', {
      filter: {
        version: 1,
        itemTypes: ['note'],
        folderIds: null,
        includeSubfolders: true,
        tagFilter: null,
        textSearch: 'beta',
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and',
      },
    });

    // Verify the query returns results via API
    const queryResults = await page.evaluate(
      async ({ sfId }) => {
        return window.electronAPI.smartFolder.query(sfId);
      },
      { sfId }
    );
    expect(queryResults.length).toBeGreaterThanOrEqual(1);

    // Click the smart folder
    await page.getByRole('button', { name: /Notes Only Search/ }).click();

    // Should show at least 1 item
    await expect(page.getByText(/[1-9]\d* items?/)).toBeVisible({ timeout: 10000 });
  });

  test('tag filter includes matching notes', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    const sdId = await getFirstSdId(page);

    // Create a note
    const noteId = await page.evaluate(
      async ({ sdId }) => {
        return window.electronAPI.note.create(sdId, null);
      },
      { sdId }
    );

    // Wait for editor to settle after note creation — no observable signal
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Type a hashtag in the editor to create a tag
    // First, navigate to the created note by clicking on "Untitled" in the list
    const untitledButton = page.getByRole('button', { name: /Untitled/ }).first();
    await untitledButton.click();

    // Wait for editor to be ready after note selection
    await waitForEditorReady(page);

    // Type in the editor to add a hashtag
    const editor = page.locator('.ProseMirror');
    await editor.click();
    await editor.pressSequentially('#e2etesttag ', { delay: 50 });

    // Wait for tag to be synced to database — no observable signal
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get the tag ID from the database
    const tagId = await page.evaluate(async () => {
      const tags = await window.electronAPI.tag.getAll();
      const found = tags.find((t: { id: string; name: string }) => t.name === 'e2etesttag');
      return found?.id ?? null;
    });

    // Only proceed if the tag was created
    expect(tagId).not.toBeNull();

    // Create a smart folder with tag filter
    const sfId = await createSmartFolderAndWait(page, sdId, 'Tag Filter Test', {
      filter: {
        version: 1,
        itemTypes: ['note', 'task'],
        folderIds: null,
        includeSubfolders: true,
        tagFilter: {
          includeTagIds: [tagId!],
          excludeTagIds: null,
        },
        textSearch: null,
        createdAfter: null,
        createdBefore: null,
        modifiedAfter: null,
        modifiedBefore: null,
        combineMode: 'and',
      },
    });

    // Verify query returns results via API
    const queryResults = await page.evaluate(
      async ({ sfId }) => {
        return window.electronAPI.smartFolder.query(sfId);
      },
      { sfId }
    );
    expect(queryResults.length).toBeGreaterThanOrEqual(1);

    // Click the smart folder
    await page.getByRole('button', { name: /Tag Filter Test/ }).click();

    // Should show at least 1 item matching the tag filter
    await expect(page.getByText(/[1-9]\d* items?/)).toBeVisible({ timeout: 10000 });
  });

  test('deleting a note while viewing a smart folder removes it from the list', async ({
    page,
  }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    const sdId = await getFirstSdId(page);

    // Create a note with a unique, identifiable title
    const noteId = await page.evaluate(
      async ({ sdId }) => {
        const id = await window.electronAPI.note.create(sdId, null);
        await window.electronAPI.note.updateTitle(
          id,
          'Smart Folder Delete Test Note',
          'Content for smart folder delete test'
        );
        return id;
      },
      { sdId }
    );

    // Wait for the note title to be saved — no observable signal
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Create a smart folder that matches all items (will include the note)
    const sfId = await createSmartFolderAndWait(page, sdId, 'Delete Test Folder');
    void sfId;

    // Navigate to the smart folder
    await page.getByRole('button', { name: /Delete Test Folder/ }).click();

    // Verify the note appears in the smart folder list
    await expect(page.getByRole('button', { name: /Smart Folder Delete Test Note/ })).toBeVisible({
      timeout: 10000,
    });

    // Delete the note via the API (simulating deletion from any context)
    await page.evaluate(
      async ({ noteId }) => {
        await window.electronAPI.note.delete(noteId);
      },
      { noteId }
    );

    // The note should be removed from the smart folder list without a manual refresh
    await expect(
      page.getByRole('button', { name: /Smart Folder Delete Test Note/ })
    ).not.toBeVisible({ timeout: 10000 });
  });

  test('duplicate a smart folder', async ({ page }) => {
    await page.waitForSelector('text=Folders', { timeout: 15000 });

    const sdId = await getFirstSdId(page);

    await createSmartFolderAndWait(page, sdId, 'Original Folder', { icon: 'bookmark' });

    // Click the 3-dot menu
    const smartFolderButton = page.getByRole('button', { name: /Original Folder/ });
    const moreButton = smartFolderButton.getByTitle('More options');
    await moreButton.click();

    // Click Duplicate
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();

    // Should now see a copy with " (copy)" appended
    await expect(page.getByText(/Original Folder \(copy\)/)).toBeVisible({ timeout: 10000 });

    // Original should still exist
    await expect(page.getByText('Original Folder').first()).toBeVisible();
  });
});
