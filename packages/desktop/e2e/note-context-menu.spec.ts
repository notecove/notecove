/**
 * E2E tests for Note Context Menu & Deletion (Phase 2.5.4)
 *
 * Tests the note context menu functionality and soft-delete behavior.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { clearMacOSSavedState } from './fixtures';
import {
  waitForAppReady,
  waitForNoteCreated,
  waitForContextMenu,
  waitForDialog,
  waitForDialogClosed,
  waitForNotesListLoaded,
  DEBOUNCE_SAVE_PERIOD,
  KEYBOARD_SETTLE,
} from './utils/e2e-wait-helpers';

// Run tests in this file serially to avoid Electron process conflicts
test.describe.configure({ mode: 'serial' });

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;
let testStorageDir: string;

test.beforeEach(async () => {
  clearMacOSSavedState();

  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  // Create unique temporary directories for this test's userData and storage
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-note-menu-'));
  testStorageDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-note-menu-sd-'));
  console.log('[E2E Note Menu] Launching Electron with userData at:', testUserDataDir);

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: testStorageDir,
    },
    timeout: 60000,
  });

  page = await electronApp.firstWindow();

  // Capture renderer console logs
  page.on('console', (msg) => {
    console.log('[Renderer Console]:', msg.text());
  });

  // Wait for app to be ready
  await waitForAppReady(page, { timeout: 15000 });
}, 60000);

test.afterEach(async () => {
  // Robust cleanup - handle cases where app may have crashed
  try {
    if (electronApp) {
      await Promise.race([
        electronApp.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 10000)),
      ]).catch((err) => {
        console.error('[E2E Note Menu] Failed to close Electron app:', err);
      });
    }
  } catch (err) {
    console.error('[E2E Note Menu] Error during app cleanup:', err);
  }

  // Clean up the temporary directories
  for (const dir of [testUserDataDir, testStorageDir]) {
    try {
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    } catch (err) {
      console.error('[E2E Note Menu] Failed to clean up directory:', err);
    }
  }

  clearMacOSSavedState();
});

test.describe('Note Context Menu', () => {
  test('should show context menu when right-clicking a note', async () => {
    // Create a note first
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Wait for note to appear in the list
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await expect(firstNote).toBeVisible();

    // Right-click the note
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);

    // Context menu should appear
    const contextMenu = page.locator('[role="menu"]');
    await expect(contextMenu).toBeVisible();

    // Close menu by pressing Escape
    await page.keyboard.press('Escape');
  });

  test('should have "Delete" option in context menu', async () => {
    // Create a note first
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Right-click the note
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);

    // Look for "Delete" option
    const deleteOption = page.locator('[role="menuitem"]:has-text("Delete")');
    await expect(deleteOption).toBeVisible();

    // Close menu
    await page.keyboard.press('Escape');
  });
});

test.describe('Note Deletion', () => {
  test('should show confirmation dialog when deleting a note', async () => {
    // Create a note first
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Right-click and select Delete
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Delete")').click();
    await waitForDialog(page);

    // Confirmation dialog should appear
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/recently deleted/i);

    // Close dialog without deleting
    await page.keyboard.press('Escape');
  });

  test('should delete note when confirmed', async () => {
    // Create a note first
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Add some content to the note so we can identify it
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Test note to delete');
    // No observable signal for debounce save completion
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Count notes before deletion
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const beforeCount = await notesList.locator('li').count();

    // Right-click and select Delete
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Delete")').click();
    await waitForDialog(page);

    // Confirm deletion
    const dialog = page.locator('[role="dialog"]');
    const confirmButton = dialog.locator('button:has-text("Delete")');
    await confirmButton.click();
    await waitForDialogClosed(page);

    // Should have one fewer note in "All Notes"
    const afterCount = await notesList.locator('li').count();
    expect(afterCount).toBe(beforeCount - 1);
  });

  test('should move deleted note to "Recently Deleted" folder', async () => {
    // Create a note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Add content to identify the note
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Note for deletion test');
    // No observable signal for debounce save completion
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get the note title from the list
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    const noteTitle = await firstNote.locator('[data-testid="note-title"]').innerText();
    console.log('[E2E] Note title:', noteTitle);

    // Delete the note
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Delete")').click();
    await waitForDialog(page);
    const dialog = page.locator('[role="dialog"]');
    const confirmButton = dialog.locator('button:has-text("Delete")');
    await confirmButton.click();
    await waitForDialogClosed(page);

    // Click "Recently Deleted" folder
    const recentlyDeleted = page.locator('text=Recently Deleted');
    await recentlyDeleted.click();
    await expect(page.locator('#middle-panel [data-testid="notes-list"]')).toBeVisible({
      timeout: 5000,
    });

    // Should see the deleted note
    const deletedNotesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(deletedNotesList.locator('li')).toHaveCount(1);
    await expect(deletedNotesList).toContainText(noteTitle);
  });

  test('should not show deleted notes in "All Notes"', async () => {
    // Count notes before creating a new one (should have default note)
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const initialCount = await notesList.locator('li').count();

    // Create a note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Should now have one more note
    const afterCreateCount = await notesList.locator('li').count();
    expect(afterCreateCount).toBe(initialCount + 1);

    // Delete the first note (the newly created one)
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Delete")').click();
    await waitForDialog(page);
    const dialog = page.locator('[role="dialog"]');
    const confirmButton = dialog.locator('button:has-text("Delete")');
    await confirmButton.click();
    await waitForDialogClosed(page);

    // Switch to a different folder first (to ensure a clean refetch)
    const recentlyDeleted = page.locator('text=Recently Deleted').first();
    await recentlyDeleted.click();
    await waitForNotesListLoaded(page);

    // Now switch back to "All Notes"
    const allNotes = page.locator('text=All Notes/Tasks').first();
    await allNotes.click();
    await waitForNotesListLoaded(page);

    // Should be back to the initial count (deleted note should not show)
    const notesListAfter = page.locator('#middle-panel [data-testid="notes-list"]');
    const finalCount = await notesListAfter.locator('li').count();
    expect(finalCount).toBe(initialCount);
  });

  test('should not show deleted notes in search results', async () => {
    // Create a note with searchable content
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Unique search term XYZ123');
    // No observable signal for debounce save completion + search indexing
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify note appears in search
    const searchInput = page.locator('#middle-panel input[type="text"]').first();
    await searchInput.fill('XYZ123');

    // Retrying assertion handles search result timing
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(notesList.locator('li')).toHaveCount(1);

    // Clear search and wait for full note list to reload
    const clearButton = page.locator('#middle-panel button[aria-label*="clear" i]').first();
    await clearButton.click();
    await waitForNotesListLoaded(page);

    // Delete the note
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Delete")').click();
    await waitForDialog(page);
    const dialog = page.locator('[role="dialog"]');
    const confirmButton = dialog.locator('button:has-text("Delete")');
    await confirmButton.click();
    await waitForDialogClosed(page);

    // Search again — retrying assertion handles search result timing
    await searchInput.fill('XYZ123');

    // Should not find the deleted note
    const searchResults = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(searchResults.locator('li')).toHaveCount(0);
  });

  test('should restore note from Recently Deleted', async () => {
    // Create a note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Add content to identify the note
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Note to restore');
    // No observable signal for debounce save completion
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Count notes before deletion
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const beforeCount = await notesList.locator('li').count();

    // Delete the note
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Delete")').click();
    await waitForDialog(page);
    const dialog = page.locator('[role="dialog"]');
    const confirmButton = dialog.locator('button:has-text("Delete")');
    await confirmButton.click();
    await waitForDialogClosed(page);

    // Navigate to Recently Deleted
    const recentlyDeleted = page.locator('text=Recently Deleted').first();
    await recentlyDeleted.click();
    await expect(page.locator('#middle-panel [data-testid="notes-list"]')).toBeVisible({
      timeout: 5000,
    });

    // Should see the deleted note
    const deletedNotesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const deletedNote = deletedNotesList.locator('li').first();
    await expect(deletedNote).toBeVisible();

    // Restore the note via context menu
    await deletedNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Restore")').click();
    await waitForDialogClosed(page);

    // Recently Deleted should now be empty
    const afterRestoreCount = await deletedNotesList.locator('li').count();
    expect(afterRestoreCount).toBe(0);

    // Navigate back to All Notes
    const allNotes = page.locator('text=All Notes/Tasks').first();
    await allNotes.click();
    await expect(page.locator('#middle-panel [data-testid="notes-list"]')).toBeVisible({
      timeout: 5000,
    });

    // Should see the restored note
    const allNotesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const afterCount = await allNotesList.locator('li').count();
    expect(afterCount).toBe(beforeCount);
    await expect(allNotesList).toContainText('Note to restore');
  });

  test('should cancel deletion when clicking cancel', async () => {
    // Create a note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Count notes before
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const beforeCount = await notesList.locator('li').count();

    // Right-click and select Delete
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Delete")').click();
    await waitForDialog(page);

    // Cancel deletion
    const dialog = page.locator('[role="dialog"]');
    const cancelButton = dialog.locator('button:has-text("Cancel")');
    await cancelButton.click();
    await waitForDialogClosed(page);

    // Should still have the same number of notes
    const afterCount = await notesList.locator('li').count();
    expect(afterCount).toBe(beforeCount);
  });
});

test.describe('Note Move to Folder (Phase 2.5.7.1)', () => {
  test('should show "Move to..." option in context menu', async () => {
    // Create a note first
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Right-click the note
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);

    // Look for "Move to..." option
    const moveOption = page.locator('[role="menuitem"]:has-text("Move to...")');
    await expect(moveOption).toBeVisible();

    // Close menu
    await page.keyboard.press('Escape');
  });

  test('should show move dialog with folder selection', async () => {
    // Wait for folder panel to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Select "All Notes" first to ensure we create a root-level folder
    await page.locator('text=All Notes/Tasks').first().click();
    await waitForNotesListLoaded(page);

    // Create a folder first
    const plusButton = page.locator('button[title="Create folder"]');
    await plusButton.click();

    // Wait for create dialog to appear
    await page.waitForSelector('text=Create New Folder');

    // Enter folder name in dialog
    const dialog = page.locator('div[role="dialog"]');
    const folderInput = dialog.locator('input[type="text"]');
    await folderInput.fill('Test Folder');

    // Click Create button
    const createButton = dialog.locator('button:has-text("Create")');
    await createButton.click();

    // Wait for dialog to close
    await page.waitForSelector('text=Create New Folder', { state: 'hidden' });

    // Wait for folder to appear in tree
    await page.waitForSelector('text=Test Folder', { timeout: 5000 });

    // Create a note
    const createNoteButton = page.locator('#middle-panel button[title="Create note"]');
    await createNoteButton.click();
    await waitForNoteCreated(page);

    // Right-click the note and select "Move to..."
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Move to...")').click();
    await waitForDialog(page);

    // Move dialog should appear
    const moveDialog = page.locator('[role="dialog"]:has-text("Move Note to Folder")');
    await expect(moveDialog).toBeVisible();

    // Should show "All Notes (No Folder)" option
    await expect(moveDialog).toContainText('All Notes (No Folder)');

    // Should show the folder we created
    await expect(moveDialog).toContainText('Test Folder');

    // Close dialog
    await page.keyboard.press('Escape');
  });

  test('should move note to a folder', async () => {
    // Wait for folder panel to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Create a note FIRST (in "All Notes" by default)
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Note to move to folder');
    // No observable signal for debounce save completion
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get note title
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    const noteTitle = await firstNote.locator('[data-testid="note-title"]').innerText();
    console.log('[E2E] Note title:', noteTitle);

    // Count notes in All Notes before move
    const beforeCount = await notesList.locator('li').count();

    // NOW create the folder - first select All Notes to ensure root-level folder
    await page.locator('text=All Notes/Tasks').first().click();
    await waitForNotesListLoaded(page);

    const plusButton = page.locator('button[title="Create folder"]');
    await plusButton.click();

    // Wait for create dialog to appear
    await page.waitForSelector('text=Create New Folder');

    // Enter folder name in dialog
    const dialog = page.locator('div[role="dialog"]');
    const folderInput = dialog.locator('input[type="text"]');
    await folderInput.fill('Work Notes');

    // Click Create button
    await dialog.locator('button:has-text("Create")').click();

    // Wait for dialog to close
    await page.waitForSelector('text=Create New Folder', { state: 'hidden' });

    // Wait for folder to appear in tree
    await page.waitForSelector('text=Work Notes', { timeout: 5000 });

    // Click "All Notes" to switch back to view our note
    await page.waitForSelector('text=All Notes/Tasks', { timeout: 5000 });
    const allNotesItem = page.locator('text=All Notes/Tasks').first();
    await allNotesItem.click();
    await waitForNotesListLoaded(page);

    // Re-capture note list references after navigation (they may have become stale)
    const notesListAfterNav = page.locator('#middle-panel [data-testid="notes-list"]');
    const noteToMove = notesListAfterNav.locator('li').first();
    const countBeforeMove = await notesListAfterNav.locator('li').count();

    // Move note to folder
    await noteToMove.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Move to...")').click();
    await waitForDialog(page);

    // Select the folder in the move dialog
    const moveDialog = page.locator('[role="dialog"]:has-text("Move Note to Folder")');
    const folderRadio = moveDialog.locator('[role="treeitem"]:has-text("Work Notes")');
    await folderRadio.click();
    // Brief settle for radio selection UI update — no observable signal
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Click Move button
    const moveButton = moveDialog.locator('button:has-text("Move")');
    await moveButton.click();

    // Wait for move dialog to close
    await moveDialog.waitFor({ state: 'hidden', timeout: 5000 });

    // Click on the folder to verify the note is there
    await page.waitForSelector('text=Work Notes', { timeout: 5000 });
    const workNotesFolder = page.locator('text=Work Notes').first();
    await workNotesFolder.click();
    await waitForNotesListLoaded(page);

    // Note should appear in the folder
    const folderNotesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(folderNotesList.locator('li')).toHaveCount(1);
    await expect(folderNotesList).toContainText(noteTitle);
  });

  test('should move note from folder to "All Notes (No Folder)"', async () => {
    // Wait for folder panel to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Select "All Notes" first to ensure we create a root-level folder
    await page.locator('text=All Notes/Tasks').first().click();
    await waitForNotesListLoaded(page);

    // Create a folder
    const plusButton = page.locator('button[title="Create folder"]');
    await plusButton.click();

    // Wait for create dialog to appear
    await page.waitForSelector('text=Create New Folder');

    // Enter folder name in dialog
    const folderDialog = page.locator('div[role="dialog"]');
    const folderInput = folderDialog.locator('input[type="text"]');
    await folderInput.fill('Temp Folder');

    // Click Create button
    await folderDialog.locator('button:has-text("Create")').click();

    // Wait for dialog to close and folder to appear
    await page.waitForSelector('text=Create New Folder', { state: 'hidden' });
    await page.waitForSelector('text=Temp Folder', { timeout: 5000 });

    // Click on the folder
    const folderItem = page.locator('text=Temp Folder').first();
    await folderItem.click();
    await waitForNotesListLoaded(page, { expectedCount: 0 });

    // Create a note in the folder
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Note in folder');
    // No observable signal for debounce save completion
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get note title
    const folderNotesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = folderNotesList.locator('li').first();
    const noteTitle = await firstNote.locator('[data-testid="note-title"]').innerText();

    // Move note to "All Notes"
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Move to...")').click();
    await waitForDialog(page);

    // Select "All Notes (No Folder)"
    const moveDialog = page.locator('[role="dialog"]:has-text("Move Note to Folder")');
    const noFolderRadio = moveDialog.locator('[role="treeitem"]:has-text("All Notes (No Folder)")');
    await noFolderRadio.click();
    // Brief settle for radio selection UI update — no observable signal
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Click Move button
    const moveButton = moveDialog.locator('button:has-text("Move")');
    await moveButton.click();
    await waitForDialogClosed(page);

    // Folder should now be empty
    await expect(folderNotesList.locator('li')).toHaveCount(0);

    // Click "All Notes" to verify note is there
    const allNotes = page.locator('text=All Notes/Tasks').first();
    await allNotes.click();
    await expect(page.locator('#middle-panel [data-testid="notes-list"]')).toBeVisible({
      timeout: 5000,
    });

    // Note should appear in All Notes
    const allNotesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(allNotesList).toContainText(noteTitle);
  });

  test('should move note between folders', async () => {
    // Wait for folder panel to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Select "All Notes" first to ensure we create root-level folders
    await page.locator('text=All Notes/Tasks').first().click();
    await waitForNotesListLoaded(page);

    // Create two folders
    const newFolderButton = page.locator('button[title="Create folder"]');

    // Create Folder A
    await newFolderButton.click();
    await page.waitForSelector('text=Create New Folder');
    let dialog = page.locator('div[role="dialog"]');
    let folderInput = dialog.locator('input[type="text"]');
    await folderInput.fill('Folder A');
    await dialog.locator('button:has-text("Create")').click();
    await page.waitForSelector('text=Create New Folder', { state: 'hidden' });
    await page.waitForSelector('text=Folder A', { timeout: 5000 });

    // Create Folder B
    await newFolderButton.click();
    await page.waitForSelector('text=Create New Folder');
    dialog = page.locator('div[role="dialog"]');
    folderInput = dialog.locator('input[type="text"]');
    await folderInput.fill('Folder B');
    await dialog.locator('button:has-text("Create")').click();
    await page.waitForSelector('text=Create New Folder', { state: 'hidden' });
    await page.waitForSelector('text=Folder B', { timeout: 5000 });

    // Click Folder A
    const folderA = page.locator('text=Folder A').first();
    await folderA.click();
    await waitForNotesListLoaded(page, { expectedCount: 0 });

    // Create note in Folder A
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Note moving between folders');
    // No observable signal for debounce save completion
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Get note title
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    const noteTitle = await firstNote.locator('[data-testid="note-title"]').innerText();

    // Move to Folder B
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Move to...")').click();
    await waitForDialog(page);

    const moveDialog = page.locator('[role="dialog"]:has-text("Move Note to Folder")');
    const folderBRadio = moveDialog.locator('[role="treeitem"]:has-text("Folder B")');
    await folderBRadio.click();
    // Brief settle for radio selection UI update — no observable signal
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const moveButton = moveDialog.locator('button:has-text("Move")');
    await moveButton.click();
    await waitForDialogClosed(page);

    // Folder A should be empty
    await expect(notesList.locator('li')).toHaveCount(0);

    // Click Folder B
    const folderB = page.locator('text=Folder B').first();
    await folderB.click();
    await waitForNotesListLoaded(page);

    // Note should be in Folder B
    const folderBNotesList = page.locator('#middle-panel [data-testid="notes-list"]');
    await expect(folderBNotesList.locator('li')).toHaveCount(1);
    await expect(folderBNotesList).toContainText(noteTitle);
  });

  test('should disable Move button when selecting current folder', async () => {
    // Wait for folder panel to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Select "All Notes" first to ensure we create a root-level folder
    await page.locator('text=All Notes/Tasks').first().click();
    await waitForNotesListLoaded(page);

    // Create a folder
    const plusButton = page.locator('button[title="Create folder"]');
    await plusButton.click();

    // Wait for create dialog to appear
    await page.waitForSelector('text=Create New Folder');

    // Enter folder name in dialog
    const dialog = page.locator('div[role="dialog"]');
    const folderInput = dialog.locator('input[type="text"]');
    await folderInput.fill('Current Folder');

    // Click Create button
    await dialog.locator('button:has-text("Create")').click();

    // Wait for dialog to close and folder to appear
    await page.waitForSelector('text=Create New Folder', { state: 'hidden' });
    await page.waitForSelector('text=Current Folder', { timeout: 5000 });

    // Click folder
    const folderItem = page.locator('text=Current Folder').first();
    await folderItem.click();
    await waitForNotesListLoaded(page, { expectedCount: 0 });

    // Create note in folder
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Open move dialog
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Move to...")').click();
    await waitForDialog(page);

    // Current folder radio button should be disabled
    const moveDialog = page.locator('[role="dialog"]:has-text("Move Note to Folder")');
    await moveDialog.waitFor({ state: 'visible', timeout: 5000 });

    // Find the tree item that contains "Current Folder" text (it should be pre-selected)
    const currentFolderItem = moveDialog.locator('[role="treeitem"]:has-text("Current Folder")');
    await expect(currentFolderItem).toHaveAttribute('aria-selected', 'true');

    // Move button should be disabled (current folder is pre-selected)
    const moveButton = moveDialog.locator('button:has-text("Move")');
    await expect(moveButton).toBeDisabled();

    // Close dialog
    await page.keyboard.press('Escape');
  });

  test('should cancel move operation', async () => {
    // Wait for folder panel to load
    await page.waitForSelector('text=Folders', { timeout: 10000 });

    // Create a note FIRST (in "All Notes" by default)
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Count notes before
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const beforeCount = await notesList.locator('li').count();

    // NOW create the folder - first select All Notes to ensure root-level folder
    await page.locator('text=All Notes/Tasks').first().click();
    await waitForNotesListLoaded(page);

    const plusButton = page.locator('button[title="Create folder"]');
    await plusButton.click();

    // Wait for create dialog to appear
    await page.waitForSelector('text=Create New Folder');

    // Enter folder name in dialog
    const dialog = page.locator('div[role="dialog"]');
    const folderInput = dialog.locator('input[type="text"]');
    await folderInput.fill('Test Folder');

    // Click Create button
    await dialog.locator('button:has-text("Create")').click();

    // Wait for dialog to close and folder to appear
    await page.waitForSelector('text=Create New Folder', { state: 'hidden' });
    await page.waitForSelector('text=Test Folder', { timeout: 5000 });

    // Click "All Notes" to switch back to view our note
    await page.waitForSelector('text=All Notes/Tasks', { timeout: 5000 });
    const allNotesItem = page.locator('text=All Notes/Tasks').first();
    await allNotesItem.click();
    await waitForNotesListLoaded(page);

    // Open move dialog
    const firstNote = notesList.locator('li').first();
    await firstNote.click({ button: 'right' });
    await waitForContextMenu(page);
    await page.locator('[role="menuitem"]:has-text("Move to...")').click();
    await waitForDialog(page);

    // Select a folder but cancel
    const moveDialog = page.locator('[role="dialog"]:has-text("Move Note to Folder")');
    await moveDialog.waitFor({ state: 'visible', timeout: 5000 });
    const folderRadio = moveDialog.locator('[role="treeitem"]:has-text("Test Folder")');
    await folderRadio.click();
    // Brief settle for radio selection UI update — no observable signal
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const cancelButton = moveDialog.locator('button:has-text("Cancel")');
    await cancelButton.click();
    await waitForDialogClosed(page);

    // Note should still be in All Notes
    const afterCount = await notesList.locator('li').count();
    expect(afterCount).toBe(beforeCount);
  });
});
