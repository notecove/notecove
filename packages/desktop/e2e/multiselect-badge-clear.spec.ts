/**
 * Multi-Select Badge Clear Test
 *
 * Tests Bug #1: After multiselecting and moving notes to a folder,
 * the multiselect badge (showing count of selected notes) doesn't clear.
 *
 * Steps:
 * 1. Delete welcome note
 * 2. Create notes a, b, c
 * 3. Create a target folder
 * 4. Multiselect and move notes to the folder
 * 5. Check if badge clears (selectedNoteIds.size should be 0)
 */

import { test, expect } from './fixtures';
import {
  waitForAppReady,
  waitForContextMenu,
  waitForDialog,
  waitForDialogClosed,
  waitForNotesListLoaded,
  KEYBOARD_SETTLE,
} from './utils/e2e-wait-helpers';

test.describe('Multi-Select Badge Clear', () => {
  test('should clear multiselect badge after moving notes to folder', async ({ page }) => {
    await waitForAppReady(page);

    // Get default SD ID
    const sd1Id = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return sds[0].id;
    });

    // Step 1: Delete welcome note
    await page.evaluate(async (sdId) => {
      // Find the welcome note by listing notes and looking for it
      const notes = await window.electronAPI.note.list(sdId);
      const welcomeNote = notes.find(
        (n: { title?: string }) => n.title && n.title.includes('Welcome')
      );
      if (welcomeNote) {
        await window.electronAPI.note.delete(welcomeNote.id);
      }
    }, sd1Id);
    await waitForNotesListLoaded(page, { expectedCount: 0 });

    // Step 2: Create notes a, b, c
    const noteAId = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return await window.electronAPI.note.create(sds[0].id, '', 'A');
    });
    // eslint-disable-next-line playwright/no-wait-for-timeout -- brief settle after IPC note creation; no observable UI signal for API-created notes
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const noteBId = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return await window.electronAPI.note.create(sds[0].id, '', 'B');
    });
    // eslint-disable-next-line playwright/no-wait-for-timeout -- brief settle after IPC note creation; no observable UI signal for API-created notes
    await page.waitForTimeout(KEYBOARD_SETTLE);

    const noteCId = await page.evaluate(async () => {
      const sds = await window.electronAPI.sd.list();
      return await window.electronAPI.note.create(sds[0].id, '', 'C');
    });
    // eslint-disable-next-line playwright/no-wait-for-timeout -- brief settle after IPC note creation; no observable UI signal for API-created notes
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Step 3: Create a folder to move notes into
    const folderId = await page.evaluate(async (sdId) => {
      // folder.create takes (sdId, parentId, name) - pass null for root-level folder
      return await window.electronAPI.folder.create(sdId, null, 'Target Folder');
    }, sd1Id);

    // Wait for folder to appear in sidebar
    await expect(
      page.locator('[data-testid^="folder-tree-node-"]', { hasText: 'Target Folder' })
    ).toBeVisible({ timeout: 10000 });

    // Step 4: Multiselect notes A, B, C using Cmd+Click in UI

    // Click on note A with Cmd key
    const noteAItem = page.locator(`[data-testid="note-list-item"][data-note-id="${noteAId}"]`);
    await noteAItem.waitFor({ state: 'visible', timeout: 10000 });
    await noteAItem.click({ modifiers: ['Meta'] });
    // Settle after click selection
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Click on note B with Cmd key
    const noteBItem = page.locator(`[data-testid="note-list-item"][data-note-id="${noteBId}"]`);
    await noteBItem.waitFor({ state: 'visible', timeout: 10000 });
    await noteBItem.click({ modifiers: ['Meta'] });
    // Settle after click selection
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Click on note C with Cmd key
    const noteCItem = page.locator(`[data-testid="note-list-item"][data-note-id="${noteCId}"]`);
    await noteCItem.waitFor({ state: 'visible', timeout: 10000 });
    await noteCItem.click({ modifiers: ['Meta'] });
    // Settle after click selection
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Verify badge is showing by looking for Typography component with the text
    const badgeBeforeMove = await page.evaluate(() => {
      // Look for any element containing "notes selected" or "note selected"
      const allElements = document.querySelectorAll('p, span, div');
      for (const el of allElements) {
        const text = el.textContent?.trim();
        if (text && /^\d+ notes? selected$/.test(text)) {
          return text;
        }
      }
      return null;
    });

    expect(badgeBeforeMove).toContain('3 notes selected');

    // Step 5: Right-click on a selected note and choose "Move to..."

    // Right-click on note C (which is part of the selection)
    await noteCItem.click({ button: 'right' });
    await waitForContextMenu(page);

    // Click "Move to..." menu item
    const moveToMenuItem = page.locator('text="Move 3 notes to..."');
    await moveToMenuItem.click();
    await waitForDialog(page);

    // Step 6: Select Target Folder in Move dialog

    // Wait for the move dialog to appear
    const moveDialog = page
      .locator('[role="dialog"]')
      .filter({ hasText: /Move.*Notes to Folder/i });
    await expect(moveDialog).toBeVisible({ timeout: 5000 });

    // Find and click on the "Target Folder" tree item
    const targetFolderItem = moveDialog
      .locator('[role="treeitem"]')
      .filter({ hasText: 'Target Folder' });
    await targetFolderItem.click();
    // Settle after selecting folder in dialog
    await page.waitForTimeout(KEYBOARD_SETTLE);

    // Click the Move button in the dialog
    const moveButton = page.locator('button:has-text("Move")');
    await moveButton.click();
    await waitForDialogClosed(page);

    // Step 7: Check if multiselect badge state is cleared

    // Check if the badge is still visible after move
    const badgeText = await page.evaluate(() => {
      const allElements = document.querySelectorAll('p, span, div');
      for (const el of allElements) {
        const text = el.textContent?.trim();
        if (text && /^\d+ notes? selected$/.test(text)) {
          return text;
        }
      }
      return null;
    });

    // Assertion
    expect(badgeText).toBe(null);
  }, 120000); // 2 minute timeout
});
