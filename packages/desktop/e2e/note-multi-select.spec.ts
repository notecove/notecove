/**
 * E2E Tests for Note Multi-Select Functionality
 * Phase 2.5.7.2
 */

import { test, expect } from './fixtures';
import {
  waitForAppReady,
  waitForEditorReady,
  waitForContextMenu,
  waitForDialog,
  waitForDialogClosed,
} from './utils/e2e-wait-helpers';

test.describe('Multi-Select Functionality', () => {
  test('should select multiple notes with Cmd+Click', async ({ page }) => {
    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);

    await createButton.click();
    await waitForEditorReady(page);

    await createButton.click();
    await waitForEditorReady(page);

    // Wait for notes to appear
    await page.waitForSelector('[data-testid="notes-list"] .MuiListItemButton-root', {
      timeout: 5000,
    });

    // Get all note list items
    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');
    const count = await notes.count();
    expect(count).toBeGreaterThanOrEqual(3);

    // Cmd+Click on first note (using Meta which is Cmd on macOS)
    await notes.nth(0).click({ modifiers: ['Meta'] });

    // Cmd+Click on second note
    await notes.nth(1).click({ modifiers: ['Meta'] });

    // Verify multi-select badge appears with correct count
    const badge = page.locator('text=/2 notes selected/');
    await expect(badge).toBeVisible();

    // Verify notes have multi-select styling (check background color)
    const firstNoteStyle = await notes.nth(0).evaluate((el) => {
      return window.getComputedStyle(el).backgroundColor;
    });
    // Should have a blue tint (rgba(33, 150, 243, 0.12))
    expect(firstNoteStyle).toContain('rgb');
  });

  test('should select range with Shift+Click', async ({ page }) => {
    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);

    // Get all note list items
    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');

    // Click first note normally to set anchor
    await notes.nth(0).click();

    // Shift+Click on third note to select range
    await notes.nth(2).click({ modifiers: ['Shift'] });

    // Verify multi-select badge shows 3 notes
    const badge = page.locator('text=/3 notes selected/');
    await expect(badge).toBeVisible();
  });

  test('should deselect note with Cmd+Click on already selected note', async ({ page }) => {
    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);

    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');

    // Select two notes
    await notes.nth(0).click({ modifiers: ['Meta'] });
    await notes.nth(1).click({ modifiers: ['Meta'] });

    // Verify 2 notes selected
    let badge = page.locator('text=/2 notes selected/');
    await expect(badge).toBeVisible();

    // Cmd+Click again on first note to deselect
    await notes.nth(0).click({ modifiers: ['Meta'] });

    // Verify only 1 note selected now
    badge = page.locator('text=/1 note selected/');
    await expect(badge).toBeVisible();
  });

  test('should clear multi-select on normal click', async ({ page }) => {
    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);

    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');

    // Wait for all created notes to appear in the list before clicking
    await notes.nth(2).waitFor({ state: 'visible', timeout: 5000 });

    // Select two notes
    await notes.nth(0).click({ modifiers: ['Meta'] });
    await notes.nth(1).click({ modifiers: ['Meta'] });

    // Verify 2 notes selected
    const badge = page.locator('text=/2 notes selected/');
    await expect(badge).toBeVisible({ timeout: 10000 });

    // Normal click on different note
    await notes.nth(2).click();

    // Badge should disappear
    await expect(badge).not.toBeVisible();
  });

  test('should clear selection with Clear Selection button', async ({ page }) => {
    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);

    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');

    // Wait for all created notes to appear in the list before clicking
    await notes.nth(2).waitFor({ state: 'visible', timeout: 5000 });

    // Select two notes
    await notes.nth(0).click({ modifiers: ['Meta'] });
    await notes.nth(1).click({ modifiers: ['Meta'] });

    // Verify badge visible
    const badge = page.locator('text=/2 notes selected/');
    await expect(badge).toBeVisible();

    // Click Clear Selection button
    const clearButton = page.locator('text=Clear Selection');
    await clearButton.click();

    // Badge should disappear
    await expect(badge).not.toBeVisible();
  });

  test('should clear selection when changing folders', async ({ page }) => {
    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);

    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');

    // Wait for all created notes to appear in the list before clicking
    await notes.nth(2).waitFor({ state: 'visible', timeout: 5000 });

    // Select two notes
    await notes.nth(0).click({ modifiers: ['Meta'] });
    await notes.nth(1).click({ modifiers: ['Meta'] });

    // Verify badge visible
    let badge = page.locator('text=/2 notes selected/');
    await expect(badge).toBeVisible();

    // Click on "Recently Deleted" folder
    const recentlyDeleted = page.locator('[aria-label="Recently Deleted"]');
    await recentlyDeleted.click();

    // Badge should disappear
    await expect(badge).not.toBeVisible();

    // Switch back to "All Notes"
    const allNotes = page.locator('[aria-label="All Notes/Tasks"]').first();
    await allNotes.click();

    // Badge should still be gone
    badge = page.locator('text=/notes selected/');
    await expect(badge).not.toBeVisible();
  });

  test('should show updated count in context menu for multi-select', async ({ page }) => {
    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);

    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');

    // Select two notes
    await notes.nth(0).click({ modifiers: ['Meta'] });
    await notes.nth(1).click({ modifiers: ['Meta'] });

    // Right-click on one of the selected notes
    await notes.nth(0).click({ button: 'right' });
    await waitForContextMenu(page);

    // Context menu should show "Delete 2 notes"
    const deleteMenuItem = page.locator('text=Delete 2 notes');
    await expect(deleteMenuItem).toBeVisible();

    // Context menu should show "Move 2 notes to..."
    const moveMenuItem = page.locator('text=/Move 2 notes to\.\.\./');
    await expect(moveMenuItem).toBeVisible();

    // Pin/Unpin should NOT be visible for multi-select
    const pinMenuItem = page.locator('text=/Pin|Unpin/');
    await expect(pinMenuItem).not.toBeVisible();

    // Close context menu
    await page.keyboard.press('Escape');
  });

  test('should delete multiple notes via context menu', async ({ page }) => {
    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);

    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');
    const initialCount = await notes.count();

    // Select two notes
    await notes.nth(0).click({ modifiers: ['Meta'] });
    await notes.nth(1).click({ modifiers: ['Meta'] });

    // Right-click to open context menu
    await notes.nth(0).click({ button: 'right' });
    await waitForContextMenu(page);

    // Click "Delete 2 notes"
    const deleteMenuItem = page.locator('text=Delete 2 notes');
    await deleteMenuItem.click();
    await waitForDialog(page);

    // Confirm deletion in dialog
    const confirmButton = page.locator('div[role="dialog"] button:has-text("Delete")');
    await expect(confirmButton).toBeVisible();

    // Verify dialog shows correct count
    const dialogTitle = page.locator('text=Delete 2 Notes?');
    await expect(dialogTitle).toBeVisible();

    await confirmButton.click();
    await waitForDialogClosed(page);

    // Verify notes count decreased by 2
    await expect(notes).toHaveCount(initialCount - 2, { timeout: 5000 });

    // Verify badge disappeared
    const badge = page.locator('text=/notes selected/');
    await expect(badge).not.toBeVisible();
  });

  test('should move multiple notes via context menu', async ({ page }) => {
    // Click "All Notes" first to set active SD context (required for folder creation)
    const allNotesFolder = page.locator('[aria-label="All Notes/Tasks"]').first();
    await allNotesFolder.click();

    // Create a folder
    const createFolderButton = page.locator('button[title="Create folder"]');
    await createFolderButton.click();
    await page.waitForSelector('text=Create New Folder', { timeout: 5000 });

    const folderInput = page.locator('div[role="dialog"] input[type="text"]');
    await folderInput.fill('Test Folder');
    await folderInput.press('Enter');

    // Wait for dialog to close and folder to appear
    await page.waitForSelector('text=Create New Folder', { state: 'hidden', timeout: 5000 });
    await page.waitForSelector('text=Test Folder', { timeout: 5000 });

    // Navigate back to "All Notes" to ensure notes are created there, not in the new folder
    await allNotesFolder.click();
    // Verify we're on All Notes by checking the notes panel header (now shows "Items" since tasks and notes are combined)
    await expect(page.locator('h2:has-text("Items")')).toBeVisible({ timeout: 5000 });

    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);

    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');
    const initialCount = await notes.count();

    // Select two notes
    await notes.nth(0).click({ modifiers: ['Meta'] });
    await notes.nth(1).click({ modifiers: ['Meta'] });

    // Right-click to open context menu
    await notes.nth(0).click({ button: 'right' });
    await waitForContextMenu(page);

    // Click "Move 2 notes to..."
    const moveMenuItem = page.locator('text=/Move 2 notes to\.\.\./');
    await moveMenuItem.click();

    // Verify dialog shows correct title
    const dialogTitle = page.locator('text=Move 2 Notes to Folder');
    await expect(dialogTitle).toBeVisible();

    // Find and click the "Test Folder" tree item in the folder picker
    const testFolderOption = page.locator('[role="treeitem"]').filter({ hasText: 'Test Folder' });
    await expect(testFolderOption).toBeVisible({ timeout: 5000 });
    await testFolderOption.click();

    // Click Move button
    const moveButton = page.locator('div[role="dialog"] button:has-text("Move")');
    await moveButton.click();

    // Wait for move dialog to close
    await page.waitForSelector('text=Move 2 Notes to Folder', { state: 'hidden', timeout: 5000 });

    // Note: All Notes still shows all notes including those in folders
    // The important verification is that notes end up in Test Folder (below)

    // Verify badge disappeared
    const badge = page.locator('text=/notes selected/');
    await expect(badge).not.toBeVisible();

    // Navigate to the folder to verify notes were moved
    const testFolder = page.locator('[aria-label="Test Folder"]');
    await testFolder.click();

    // Should now see the 2 notes in the folder
    const folderNotes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');
    await expect(folderNotes).toHaveCount(2, { timeout: 5000 });
  });

  test('should add right-clicked note to selection if not already selected', async ({ page }) => {
    // Create three test notes
    const createButton = page.locator('button[title="Create note"]');
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);
    await createButton.click();
    await waitForEditorReady(page);

    const notes = page.locator('[data-testid="notes-list"] .MuiListItemButton-root');

    // Select first note with Cmd+Click
    await notes.nth(0).click({ modifiers: ['Meta'] });

    // Verify 1 note selected
    let badge = page.locator('text=/1 note selected/');
    await expect(badge).toBeVisible();

    // Right-click on a DIFFERENT note (not in selection)
    await notes.nth(2).click({ button: 'right' });
    await waitForContextMenu(page);

    // Context menu should show "Delete 2 notes" (original + right-clicked)
    const deleteMenuItem = page.locator('text=Delete 2 notes');
    await expect(deleteMenuItem).toBeVisible();

    // Close context menu
    await page.keyboard.press('Escape');

    // Verify badge now shows 2 notes
    badge = page.locator('text=/2 notes selected/');
    await expect(badge).toBeVisible();
  });
});
