/**
 * E2E tests for Permanent Delete and Duplicate Note features
 * Phase 2.5.8: Notes List Polish
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import {
  DEBOUNCE_SAVE_PERIOD,
  waitForAppReady,
  waitForNoteCreated,
  waitForEditorReady,
  captureNoteIdForNewNoteWait,
  waitForContextMenu,
  waitForDialog,
  waitForDialogClosed,
} from './utils/e2e-wait-helpers';

// Helper function to create a test note
async function createTestNote(window: Page, content: string) {
  const createButton = window.locator('button[title="Create note"]');
  const waitForNew = await captureNoteIdForNewNoteWait(window);
  await createButton.click();
  await waitForNew();

  // Wait for editor to load
  const editor = window.locator('.ProseMirror');
  await editor.waitFor({ state: 'visible', timeout: 5000 });

  // Click the H1 heading to place cursor there, then type content
  const h1 = editor.locator('h1').first();
  const hasH1 = await h1.count();
  if (hasH1 > 0) {
    await h1.click();
  } else {
    await editor.click();
  }
  await window.keyboard.type(content);

  // Wait for debounce save and title extraction to complete
  // The note list title is extracted from CRDT content after a debounce period
  await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
}

// Helper to get notes list
function getNotesList(window: Page) {
  return window.locator('[data-testid="notes-list"]').locator('li');
}

test.describe.configure({ mode: 'serial' });

test.describe('Permanent Delete and Duplicate Note', () => {
  let app: ElectronApplication;
  let window: Page;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const instance = await launchInstance({
      storageDir,
      env: { INSTANCE_ID: 'perm-delete-dup-test' },
    });
    app = instance.app;
    window = instance.window;

    // Wait for app to be ready
    await waitForAppReady(window);
  });

  test('should permanently delete a note from Recently Deleted', async () => {
    // Create a note
    await createTestNote(window, 'Note to be permanently deleted');

    // Verify note appears in notes list (welcome note + new note)
    let noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(2);

    // Delete the note (soft delete)
    await noteItems.last().click({ button: 'right' });
    await waitForContextMenu(window);
    const menu = window.locator('[role="menu"]');
    await menu.locator('text=Delete').click();
    await waitForDialog(window);
    await window.locator('[role="dialog"] button:has-text("Delete")').click(); // Confirm delete
    await waitForDialogClosed(window);

    // Navigate to Recently Deleted
    await window.click('text=Recently Deleted');

    // Verify note is in Recently Deleted
    noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(1);

    // Right-click and select "Delete Permanently"
    await noteItems.first().click({ button: 'right' });
    await waitForContextMenu(window);
    await window.locator('[role="menu"]').locator('text=Delete Permanently').click();
    await waitForDialog(window);
    // Confirm permanent delete in dialog
    await window.locator('button:has-text("Delete Permanently")').click();
    await waitForDialogClosed(window);

    // Verify note is gone from Recently Deleted
    noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(0);

    // Verify note is also gone from All Notes
    await window.click('text=All Notes/Tasks');
    noteItems = getNotesList(window);
    // Should only have the welcome note
    await expect(noteItems).toHaveCount(1);
  });

  test('should duplicate a note with "Copy of" prefix', async () => {
    // Create a note with specific content
    await createTestNote(window, 'Original Note Content');

    // Right-click the note and select "Duplicate"
    let noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(2); // welcome + new note

    // Find the note by its title content using the same selector as getNotesList()
    const noteToRightClick = getNotesList(window)
      .filter({
        hasText: 'Original Note Content',
      })
      .first();
    await noteToRightClick.click({ button: 'right' });
    await waitForContextMenu(window);
    await window.locator('[role="menu"]').locator('text="Duplicate"').click();

    // Verify we now have 3 notes
    noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(3); // welcome + original + duplicate

    // Wait for title to update (title extraction happens with debounce)
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify the duplicate has "Copy of" prefix in its title
    // The duplicate should be first (most recently modified)
    const duplicateNote = noteItems.first();
    const titleElement = duplicateNote.locator('.MuiTypography-subtitle1');
    const titleText = await titleElement.textContent();
    expect(titleText).toContain('Copy of');
    expect(titleText).toContain('Original Note Content');

    // Click on the duplicate to view its content
    await duplicateNote.click();
    await waitForEditorReady(window);

    // Verify the editor shows the duplicated content with "Copy of" prefix
    const editor = window.locator('.ProseMirror');
    const editorContent = await editor.textContent();
    expect(editorContent).toContain('Copy of Original Note Content');
  });

  test('should duplicate a note that already has "Copy of" prefix without adding another', async () => {
    // Create a note
    await createTestNote(window, 'Test Note');

    // Duplicate it once (the newly created note should be first)
    let noteItems = getNotesList(window);
    await noteItems.first().click({ button: 'right' });
    await waitForContextMenu(window);
    await window.locator('[role="menu"]').locator('text="Duplicate"').click();

    // Wait for title to update (title extraction happens with debounce)
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Duplicate the copy (which should be first now)
    noteItems = getNotesList(window);
    const copyNote = noteItems.first(); // "Copy of Test Note"
    await copyNote.click({ button: 'right' });
    await waitForContextMenu(window);
    await window.locator('[role="menu"]').locator('text="Duplicate"').click();

    // Wait for title to update (title extraction happens with debounce)
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify we have 4 notes total (welcome + original + copy + copy-of-copy)
    noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(4);

    // Verify the second duplicate still has only one "Copy of" prefix
    // The newest duplicate should be first
    const secondCopy = noteItems.first();
    const titleElement = secondCopy.locator('.MuiTypography-subtitle1');
    const titleText = await titleElement.textContent();
    const copyOfCount = (titleText?.match(/Copy of/g) || []).length;
    expect(copyOfCount).toBe(1); // Should not be "Copy of Copy of..."
  });

  test('should place duplicated note in the same folder as original', async () => {
    // Select "All Notes" first to ensure we create a root-level folder
    await window.locator('text=All Notes/Tasks').first().click();

    // Create a folder
    await window.click('button[title="Create folder"]');
    await window.waitForSelector('text=Create New Folder');
    const folderDialog = window.locator('div[role="dialog"]');
    await folderDialog.locator('input[type="text"]').fill('Test Folder');
    await folderDialog.locator('button:has-text("Create")').click();

    // Wait for dialog to close and folder to appear
    await window.waitForSelector('text=Create New Folder', { state: 'hidden' });
    await window.waitForSelector('text=Test Folder', { timeout: 5000 });

    // Select the folder
    await window.click('text=Test Folder');

    // Create a note in the folder
    await createTestNote(window, 'Note in folder');

    // Duplicate the note
    let noteItems = getNotesList(window);
    await noteItems.first().click({ button: 'right' });
    await waitForContextMenu(window);
    await window.locator('[role="menu"]').locator('text="Duplicate"').click();

    // Verify both notes are in the folder
    noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(2);

    // Navigate away and back to verify they're really in the folder
    await window.click('text=All Notes/Tasks');
    await window.click('text=Test Folder');

    noteItems = getNotesList(window);
    await expect(noteItems).toHaveCount(2);
  });

  test('should not show "Duplicate" option in Recently Deleted', async () => {
    // Create and delete a note
    await createTestNote(window, 'Note to delete');

    let noteItems = getNotesList(window);
    await noteItems.last().click({ button: 'right' });
    await waitForContextMenu(window);
    const menuDelete = window.locator('[role="menu"]');
    await menuDelete.locator('text=Delete').click();
    await waitForDialog(window);
    await window.locator('[role="dialog"] button:has-text("Delete")').click();
    await waitForDialogClosed(window);

    // Navigate to Recently Deleted
    await window.click('text=Recently Deleted');

    // Right-click the deleted note
    noteItems = getNotesList(window);
    await noteItems.first().click({ button: 'right' });
    await waitForContextMenu(window);

    // Verify "Duplicate" option is NOT present, but "Delete Permanently" IS present
    const menu = window.locator('[role="menu"]');
    await expect(menu).toBeVisible();

    const duplicateOption = menu.locator('text=Duplicate');
    await expect(duplicateOption).toHaveCount(0);

    const permanentDeleteOption = menu.locator('text=Delete Permanently');
    await expect(permanentDeleteOption).toBeVisible();
  });
});
