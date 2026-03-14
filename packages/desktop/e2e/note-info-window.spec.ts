/**
 * E2E tests for Note Info Window
 *
 * Tests the Note Info window functionality that displays comprehensive
 * information about a note in a separate window.
 *
 * Note: "Note Info" was removed from the context menu (see plans/remove-context-menu-items).
 * These tests open Note Info via the renderer API (window.electronAPI.window.openNoteInfo).
 */

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import {
  waitForAppReady,
  waitForNoteCreated,
  waitForEditorReady,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

/**
 * Open Note Info window for the currently selected note via the renderer API.
 * Returns the note ID that was used.
 */
async function openNoteInfoForSelectedNote(page: Page, app: ElectronApplication): Promise<string> {
  const noteId = await page.evaluate(async () => {
    // Get the currently selected note ID from the app state
    // data-note-id is on the ListItemButton (data-testid="note-list-item"), not on the li
    const notesList = document.querySelector('#middle-panel [data-testid="notes-list"]');
    const selectedNote = notesList?.querySelector('[data-testid="note-list-item"].Mui-selected');
    const id = selectedNote?.getAttribute('data-note-id');
    if (!id) {
      // Fallback: get the first note's ID
      const firstNote = notesList?.querySelector('[data-testid="note-list-item"]');
      const firstId = firstNote?.getAttribute('data-note-id');
      if (!firstId) throw new Error('No notes found');
      return firstId;
    }
    return id;
  });

  // Start listening for window event BEFORE triggering the action
  const windowPromise = app.waitForEvent('window', { timeout: 10000 });

  // Open Note Info via the renderer API
  await page.evaluate(async (id) => {
    await (window as any).electronAPI.window.openNoteInfo(id);
  }, noteId);

  // Wait for the new window to actually open
  await windowPromise;

  return noteId;
}

test.beforeEach(async ({ page }) => {
  // Wait for app to be ready
  await waitForAppReady(page);
});

test.describe('Note Info Window', () => {
  test('should open Note Info window via API', async ({ page, electronApp }) => {
    // Create a note first
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Add some content
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Test note content for info');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save — no observable signal

    // Select the note
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    // Open Note Info via API
    await openNoteInfoForSelectedNote(page, electronApp);

    // A new window should open
    const windows = electronApp.windows();
    expect(windows.length).toBeGreaterThan(1);

    // Find the Note Info window (it should be the window that isn't the main page)
    const noteInfoWindow = windows.find((w) => w !== page);
    expect(noteInfoWindow).toBeDefined();
  });

  // Note: This test is skipped because Playwright's keyboard.press() sends events
  // to the renderer process, not to Electron's native menu system. Menu accelerators
  // (like CmdOrCtrl+Shift+I) are handled at the OS level before reaching the renderer,
  // so they can't be triggered via Playwright in headless E2E tests.
  // The keyboard shortcut works correctly in the actual app.
  test.skip('should open Note Info window from keyboard shortcut', async ({
    page,
    electronApp,
  }) => {
    // Create a note and select it
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Add some content
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Test note for keyboard shortcut');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save — no observable signal

    // Make sure the note is selected
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    // Get initial window count
    const initialWindowCount = electronApp.windows().length;

    // Press Cmd+Shift+I (or Ctrl+Shift+I on non-Mac)
    await page.keyboard.press('Meta+Shift+I');

    // A new window should open
    const windows = electronApp.windows();
    expect(windows.length).toBe(initialWindowCount + 1);
  });

  test('Note Info window should display basic information', async ({ page, electronApp }) => {
    // Create a note with content
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('Note info test content');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save — no observable signal

    // Select the note and open Note Info via API
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    await openNoteInfoForSelectedNote(page, electronApp);

    // Get the Note Info window
    const windows = electronApp.windows();
    const noteInfoWindow = windows.find((w) => w !== page);
    expect(noteInfoWindow).toBeDefined();

    if (noteInfoWindow) {
      // Check for basic sections in the Note Info window
      await expect(noteInfoWindow.locator('text=Basic Information')).toBeVisible();
      await expect(noteInfoWindow.locator('text=Timestamps')).toBeVisible();
      await expect(noteInfoWindow.locator('text=Document Statistics')).toBeVisible();
      await expect(noteInfoWindow.locator('text=Advanced Information')).toBeVisible();

      // All sections should be visible inline (not collapsed in accordion)
      await expect(noteInfoWindow.locator('text=Vector Clock')).toBeVisible();
      await expect(noteInfoWindow.locator('text=CRDT Update Count')).toBeVisible();
    }
  });

  test('Note Info window should not show Pack Count', async ({ page, electronApp }) => {
    // Create a note
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Select the note and open Note Info via API
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    await openNoteInfoForSelectedNote(page, electronApp);

    // Get the Note Info window
    const windows = electronApp.windows();
    const noteInfoWindow = windows.find((w) => w !== page);
    expect(noteInfoWindow).toBeDefined();

    if (noteInfoWindow) {
      // Pack Count should NOT be present
      await expect(noteInfoWindow.locator('text=Pack Count')).not.toBeVisible();
    }
  });

  test('Note Info window should show full folder path with SD name', async ({
    page,
    electronApp,
  }) => {
    // Click "All Notes" first to set active SD context (required for folder creation)
    await page.locator('text=All Notes/Tasks').first().click();

    // Create a folder
    const plusButton = page.locator('button[title="Create folder"]');
    await plusButton.click();
    await page.waitForSelector('text=Create New Folder', { timeout: 5000 });

    const dialog = page.locator('div[role="dialog"]');
    const folderInput = dialog.locator('input[type="text"]');
    await folderInput.fill('Test Folder');
    await folderInput.press('Enter');

    // Wait for dialog to close and folder to appear
    await page.waitForSelector('text=Create New Folder', { state: 'hidden', timeout: 5000 });
    await page.waitForSelector('text=Test Folder', { timeout: 5000 });

    // Click the folder to select it
    const folderItem = page.locator('text=Test Folder').first();
    await folderItem.click();

    // Create a note in the folder
    const createButton = page.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(page);

    // Select the note and open Note Info via API
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstNote = notesList.locator('li').first();
    await firstNote.click();

    await openNoteInfoForSelectedNote(page, electronApp);

    // Get the Note Info window
    const windows = electronApp.windows();
    const noteInfoWindow = windows.find((w) => w !== page);
    expect(noteInfoWindow).toBeDefined();

    if (noteInfoWindow) {
      // Wait for the Note Info window to load data
      await noteInfoWindow.waitForLoadState('networkidle');

      // Should show the full folder path including SD name
      // The default SD in test mode is named "Test Storage"
      await expect(noteInfoWindow.locator('text=Test Storage / Test Folder')).toBeVisible({
        timeout: 10000,
      });
    }
  });

  test('should open multiple Note Info windows for different notes', async ({
    page,
    electronApp,
  }) => {
    // Create two notes
    const createButton = page.locator('#middle-panel button[title="Create note"]');

    // First note
    await createButton.click();
    await waitForNoteCreated(page);
    const editor = page.locator('.tiptap.ProseMirror');
    await editor.click();
    await editor.type('First note');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save — no observable signal

    // Second note
    await createButton.click();
    await waitForNoteCreated(page);
    await editor.click();
    await editor.type('Second note');
    await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // debounce auto-save — no observable signal

    // Open Note Info for second note (most recently created, currently selected)
    const notesList = page.locator('#middle-panel [data-testid="notes-list"]');
    const firstListItem = notesList.locator('li').first();
    await firstListItem.click();

    await openNoteInfoForSelectedNote(page, electronApp);

    const afterFirstWindowCount = electronApp.windows().length;
    expect(afterFirstWindowCount).toBe(2);

    // Open Note Info for the other note
    const secondListItem = notesList.locator('li').nth(1);
    await secondListItem.click();

    await openNoteInfoForSelectedNote(page, electronApp);

    // Should now have 3 windows (main + 2 Note Info)
    const afterSecondWindowCount = electronApp.windows().length;
    expect(afterSecondWindowCount).toBe(3);
  });
});
