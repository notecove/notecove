/**
 * E2E tests for Recently Deleted folder bugs
 */

import { test, expect, type Page } from './fixtures';
import { getFirstSdId } from './utils/sd-helpers';
import { createFolder } from './utils/folder-helpers';
import {
  DEBOUNCE_SAVE_PERIOD,
  waitForContextMenu,
  waitForDialog,
  waitForDialogClosed,
  waitForNotesListLoaded,
  waitForEditorReady,
} from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  // Wait for app to be ready
  await page.waitForSelector('text=Folders', { timeout: 15000 });

  // Create Work folder (no longer auto-created) - needed by Bug 4 test
  const sdId = await getFirstSdId(page);
  await createFolder(page, sdId, 'Work');
});

test.describe('Recently Deleted Folder Bugs', () => {
  /**
   * Create a test note via IPC (reliable title in list) then type content
   * into the editor via keyboard (reliable CRDT content).
   *
   * Returns the note's ID.
   */
  async function createTestNote(page: Page, content: string): Promise<string> {
    // Create note via IPC to reliably set the title in the notes list
    const sdId = await getFirstSdId(page);
    const title = content.split('\n')[0]!;
    const noteId = await page.evaluate(
      async ({ sdId, title, content }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const id = await window.electronAPI.note.create(sdId, null as any, '');
        await window.electronAPI.note.updateTitle(id, title, content);
        return id;
      },
      { sdId, title, content }
    );

    // Wait for the note to appear in the list with the correct title
    await waitForNotesListLoaded(page, { noteTitle: title });

    // Click on the note in the list to load it in the editor
    const notesList = page.locator('[data-testid="notes-list"]');
    const noteItem = notesList
      .locator('[data-testid="note-list-item"]')
      .filter({ hasText: title })
      .first();
    await noteItem.click();
    await waitForEditorReady(page, { timeout: 10000 });

    // Type the content into the editor so the CRDT has the actual text
    const editor = page.locator('.ProseMirror');
    await editor.click();
    // Use keyboard select-all + type to set content (replacing any default H1)
    await page.keyboard.press('Meta+a');
    await page.keyboard.type(content);
    // Wait for the content to appear in the editor DOM
    await expect(editor).toContainText(content.split('\n')[0]!, { timeout: 5000 });

    // Wait for debounce save to complete
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
    return noteId;
  }

  async function deleteNote(page: Page) {
    // Right-click and delete
    const notesList = page.locator('[data-testid="notes-list"]');
    const noteItem = notesList.locator('.MuiListItemButton-root').first();
    await noteItem.click({ button: 'right' });
    await waitForContextMenu(page);

    // Click Delete in context menu
    const deleteMenuItem = page.locator('[role="menu"]').locator('text=Delete').first();
    await deleteMenuItem.click();
    await waitForDialog(page);

    // Confirm deletion in dialog
    const deleteDialog = page.locator('[role="dialog"]').last();
    const confirmDeleteButton = deleteDialog.locator('button:has-text("Delete")');
    await confirmDeleteButton.click();
    await waitForDialogClosed(page);
  }

  test('Bug 1: + button should not create notes when Recently Deleted is selected', async ({
    page,
  }) => {
    console.log('[Bug 1] Creating test note...');
    // Create a test note first
    await createTestNote(page, 'Test Note for Recently Deleted');

    console.log('[Bug 1] Deleting the note...');
    // Delete the note we just created
    await deleteNote(page);

    console.log('[Bug 1] Navigating to Recently Deleted...');
    // Navigate to Recently Deleted
    const recentlyDeletedFolder = page.locator('text=Recently Deleted').first();
    await recentlyDeletedFolder.click();

    // Verify the note is in Recently Deleted
    const recentlyDeletedList = page.locator('[data-testid="notes-list"]');
    const notesInRecentlyDeleted = recentlyDeletedList.locator('.MuiListItemButton-root');
    await expect(notesInRecentlyDeleted).toHaveCount(1);

    console.log('[Bug 1] Trying to click + button while in Recently Deleted...');
    // Try to click the + button
    const createButton = page.locator('button[title="Create note"]');

    // The button should be disabled or clicking should do nothing
    const countBefore = await notesInRecentlyDeleted.count();
    await createButton.click();

    // Intentional pause: verify no note is created asynchronously after click.
    // No observable signal — we are asserting absence, so a brief wait is needed.
    await page.waitForTimeout(500);

    // Count should remain the same
    const countAfter = await notesInRecentlyDeleted.count();
    expect(countAfter).toBe(countBefore);

    console.log('[Bug 1] Switching to All Notes to verify no blank note was created...');
    // Switch to All Notes to verify no blank note was created there
    const allNotesFolder = page.locator('text=All Notes/Tasks').first();
    await allNotesFolder.click();

    // Should only have the welcome note (the test note is deleted)
    const allNotesList = page.locator('[data-testid="notes-list"]');
    const notesInAllNotes = allNotesList.locator('.MuiListItemButton-root');
    const allNotesCount = await notesInAllNotes.count();

    // We should have 1 note (welcome note) - the one we created is deleted
    expect(allNotesCount).toBe(1);
    console.log('[Bug 1] Test passed!');
  });

  // SKIP: Drag-drop doesn't work reliably with react-dnd in Playwright.
  // Use the context menu "Restore" option instead, which is tested in note-context-menu.spec.ts
  test.skip('Bug 2: Dragging note from Recently Deleted should restore to target folder', async ({
    page,
  }) => {
    // This test is skipped because Playwright drag simulation doesn't work reliably with react-dnd.
    // The restore functionality is tested via context menu in note-context-menu.spec.ts
  });

  test('Bug 3: Note title should not change to "Untitled" when selected in Recently Deleted', async ({
    page,
  }) => {
    console.log('[Bug 3] Creating test note...');
    // Create a test note first (creates via IPC for reliable title, types content for CRDT)
    await createTestNote(page, 'Test Note for Title Check');

    // Get the original title before deletion
    const notesList = page.locator('[data-testid="notes-list"]');
    const noteItem = notesList
      .locator('[data-testid="note-list-item"]')
      .filter({ hasText: 'Test Note for Title Check' })
      .first();
    const originalTitle = await noteItem.locator('[data-testid="note-title"]').textContent();
    console.log('[Bug 3] Original title:', originalTitle);

    console.log('[Bug 3] Deleting the note...');
    // Right-click on the note and delete
    await noteItem.click({ button: 'right' });
    await waitForContextMenu(page);
    const deleteMenuItem = page.locator('[role="menu"]').locator('text=Delete').first();
    await deleteMenuItem.click();
    await waitForDialog(page);
    const deleteDialog = page.locator('[role="dialog"]').last();
    const confirmDeleteButton = deleteDialog.locator('button:has-text("Delete")');
    await confirmDeleteButton.click();
    await waitForDialogClosed(page);

    console.log('[Bug 3] Navigating to Recently Deleted...');
    // Navigate to Recently Deleted
    const recentlyDeletedFolder = page.locator('text=Recently Deleted').first();
    await recentlyDeletedFolder.click();

    console.log('[Bug 3] Selecting the deleted note...');
    // Click on the note to select it
    const recentlyDeletedList = page.locator('[data-testid="notes-list"]');
    const deletedNote = recentlyDeletedList.locator('.MuiListItemButton-root').first();
    await expect(deletedNote).toBeVisible({ timeout: 5000 });
    await deletedNote.click();
    // Wait for editor to load the note content
    await expect(page.locator('.ProseMirror')).toContainText('Test Note for Title Check', {
      timeout: 5000,
    });

    // Verify the title in the list hasn't changed
    const currentTitle = await deletedNote.locator('[data-testid="note-title"]').textContent();
    console.log('[Bug 3] Current title after selection:', currentTitle);
    expect(currentTitle).toBe(originalTitle);
    expect(currentTitle).not.toBe('Untitled Note');
    expect(currentTitle).not.toBe('Untitled');

    // Verify the editor shows the content (but is read-only)
    const editor = page.locator('.ProseMirror');
    const editorContent = await editor.textContent();
    expect(editorContent).toContain('Test Note for Title Check');
    console.log('[Bug 3] Test passed!');
  });

  test('Bug 4: Changing folders should not change editor pane content', async ({ page }) => {
    console.log('[Bug 4] Creating first test note...');
    // Create first test note via IPC (reliable title) + type content into editor
    await createTestNote(page, 'First Test Note');

    console.log('[Bug 4] Selecting the first test note...');
    // Find the note by title in the list and click it
    const notesList = page.locator('[data-testid="notes-list"]');
    const firstTestNote = notesList
      .locator('[data-testid="note-list-item"]')
      .filter({ hasText: 'First Test Note' })
      .first();
    await firstTestNote.click();
    // Wait for editor to show the note content
    await expect(page.locator('.ProseMirror')).toContainText('First Test Note', { timeout: 5000 });

    // Verify we're showing the first note
    const editor = page.locator('.ProseMirror');
    const editorContent1 = await editor.textContent();
    expect(editorContent1).toContain('First Test Note');
    console.log('[Bug 4] Editor content before folder switch:', editorContent1?.substring(0, 50));

    console.log('[Bug 4] Clicking Work folder...');
    // Now switch to a different folder (Work folder exists by default)
    const workFolder = page.locator('text=Work').first();
    await workFolder.click();

    // Editor content should NOT have changed (still shows First Test Note)
    const editorContent2 = await editor.textContent();
    console.log('[Bug 4] Editor content after folder switch:', editorContent2?.substring(0, 50));
    expect(editorContent2).toContain('First Test Note');

    // Notes list should show "No items in this folder" since Work folder is empty
    // (view filter defaults to 'all' which shows "items" instead of "notes")
    const middlePanel = page.locator('#middle-panel');
    const panelText = await middlePanel.textContent();
    expect(panelText).toContain('No items in this folder');

    console.log('[Bug 4] Test passed!');
  });
});
