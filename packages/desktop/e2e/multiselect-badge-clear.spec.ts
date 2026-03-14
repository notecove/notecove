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

import { test, expect, _electron as electron } from '@playwright/test';
import { resolve } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  waitForAppReady,
  waitForContextMenu,
  waitForDialog,
  waitForDialogClosed,
  waitForNotesListLoaded,
  KEYBOARD_SETTLE,
} from './utils/e2e-wait-helpers';

test.describe('Multi-Select Badge Clear', () => {
  test('should clear multiselect badge after moving notes to folder', async () => {
    console.log('[Test] Testing multiselect badge clearing after folder move...');

    const userDataPath = await mkdtemp(join(tmpdir(), 'notecove-userdata-'));

    try {
      const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

      console.log('[Test] Launching app...');
      const electronApp = await electron.launch({
        args: [mainPath, `--user-data-dir=${userDataPath}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
        },
      });

      const window = await electronApp.firstWindow();
      window.on('console', (msg) => {
        if (msg.text().includes('multiselect') || msg.text().includes('badge')) {
          console.log('[Renderer Console]:', msg.text());
        }
      });

      await waitForAppReady(window);

      // Get default SD ID
      const sd1Id = await window.evaluate(async () => {
        const sds = await window.electronAPI.sd.list();
        return sds[0].id;
      });

      console.log('[Test] Step 1: Delete welcome note');
      await window.evaluate(async (sdId) => {
        // Find the welcome note by listing notes and looking for it
        const notes = await window.electronAPI.note.list(sdId);
        const welcomeNote = notes.find(
          (n: { title?: string }) => n.title && n.title.includes('Welcome')
        );
        if (welcomeNote) {
          await window.electronAPI.note.delete(welcomeNote.id);
        }
      }, sd1Id);
      await waitForNotesListLoaded(window, { expectedCount: 0 });

      console.log('[Test] Step 2: Create notes a, b, c');
      const noteAId = await window.evaluate(async () => {
        const sds = await window.electronAPI.sd.list();
        return await window.electronAPI.note.create(sds[0].id, '', 'A');
      });
      // eslint-disable-next-line playwright/no-wait-for-timeout -- brief settle after IPC note creation; no observable UI signal for API-created notes
      await window.waitForTimeout(KEYBOARD_SETTLE);

      const noteBId = await window.evaluate(async () => {
        const sds = await window.electronAPI.sd.list();
        return await window.electronAPI.note.create(sds[0].id, '', 'B');
      });
      // eslint-disable-next-line playwright/no-wait-for-timeout -- brief settle after IPC note creation; no observable UI signal for API-created notes
      await window.waitForTimeout(KEYBOARD_SETTLE);

      const noteCId = await window.evaluate(async () => {
        const sds = await window.electronAPI.sd.list();
        return await window.electronAPI.note.create(sds[0].id, '', 'C');
      });
      // eslint-disable-next-line playwright/no-wait-for-timeout -- brief settle after IPC note creation; no observable UI signal for API-created notes
      await window.waitForTimeout(KEYBOARD_SETTLE);

      console.log('[Test] Created notes:', { noteAId, noteBId, noteCId });

      console.log('[Test] Step 3: Create a folder to move notes into');
      const folderId = await window.evaluate(async (sdId) => {
        // folder.create takes (sdId, parentId, name) - pass null for root-level folder
        return await window.electronAPI.folder.create(sdId, null, 'Target Folder');
      }, sd1Id);

      console.log('[Test] Created folder with ID:', folderId);
      // Wait for folder to appear in sidebar
      await expect(
        window.locator('[data-testid^="folder-tree-node-"]', { hasText: 'Target Folder' })
      ).toBeVisible({ timeout: 10000 });

      console.log('[Test] Step 4: Multiselect notes A, B, C using Cmd+Click in UI');

      // Debug: Check what notes are in the UI
      const notesInUI = await window.evaluate(() => {
        const noteItems = document.querySelectorAll('[data-testid="note-list-item"]');
        return Array.from(noteItems).map((item) => item.getAttribute('data-note-id'));
      });
      console.log('[Test] Note items in UI:', notesInUI);

      // Click on note A with Cmd key
      const noteAItem = window.locator(`[data-testid="note-list-item"][data-note-id="${noteAId}"]`);
      await noteAItem.waitFor({ state: 'visible', timeout: 10000 });
      console.log('[Test] Clicking note A with Cmd');
      await noteAItem.click({ modifiers: ['Meta'] });
      // Settle after click selection
      await window.waitForTimeout(KEYBOARD_SETTLE);

      // Click on note B with Cmd key
      const noteBItem = window.locator(`[data-testid="note-list-item"][data-note-id="${noteBId}"]`);
      await noteBItem.waitFor({ state: 'visible', timeout: 10000 });
      console.log('[Test] Clicking note B with Cmd');
      await noteBItem.click({ modifiers: ['Meta'] });
      // Settle after click selection
      await window.waitForTimeout(KEYBOARD_SETTLE);

      // Click on note C with Cmd key
      const noteCItem = window.locator(`[data-testid="note-list-item"][data-note-id="${noteCId}"]`);
      await noteCItem.waitFor({ state: 'visible', timeout: 10000 });
      console.log('[Test] Clicking note C with Cmd');
      await noteCItem.click({ modifiers: ['Meta'] });
      // Settle after click selection
      await window.waitForTimeout(KEYBOARD_SETTLE);

      // Verify badge is showing by looking for Typography component with the text
      const badgeBeforeMove = await window.evaluate(() => {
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

      console.log('[Test] Badge before move:', badgeBeforeMove);
      expect(badgeBeforeMove).toContain('3 notes selected');

      console.log('[Test] Step 5: Right-click on a selected note and choose "Move to..."');

      // Right-click on note C (which is part of the selection)
      await noteCItem.click({ button: 'right' });
      await waitForContextMenu(window);

      // Click "Move to..." menu item
      const moveToMenuItem = window.locator('text="Move 3 notes to..."');
      await moveToMenuItem.click();
      await waitForDialog(window);

      console.log('[Test] Step 6: Select Target Folder in Move dialog');

      // Wait for the move dialog to appear
      const moveDialog = window
        .locator('[role="dialog"]')
        .filter({ hasText: /Move.*Notes to Folder/i });
      await expect(moveDialog).toBeVisible({ timeout: 5000 });

      // Find and click on the "Target Folder" tree item
      const targetFolderItem = moveDialog
        .locator('[role="treeitem"]')
        .filter({ hasText: 'Target Folder' });
      await targetFolderItem.click();
      // Settle after selecting folder in dialog
      await window.waitForTimeout(KEYBOARD_SETTLE);

      // Click the Move button in the dialog
      const moveButton = window.locator('button:has-text("Move")');
      await moveButton.click();
      await waitForDialogClosed(window);

      console.log('[Test] Step 7: Check if multiselect badge state is cleared');

      // Check if the badge is still visible after move
      const badgeText = await window.evaluate(() => {
        const allElements = document.querySelectorAll('p, span, div');
        for (const el of allElements) {
          const text = el.textContent?.trim();
          if (text && /^\d+ notes? selected$/.test(text)) {
            return text;
          }
        }
        return null;
      });

      console.log('[Test] Badge text after move:', badgeText);

      if (badgeText) {
        console.log('[Test] BUG CONFIRMED: Badge text:', badgeText);
        console.log('[Test] The multiselect badge should have cleared after the move!');
      } else {
        console.log('[Test] Badge is not visible (correct)');
      }

      // Assertion
      expect(badgeText).toBe(null);

      await electronApp.close();
    } finally {
      console.log('[Test] Cleaning up...');
      await rm(userDataPath, { recursive: true, force: true });
    }
  }, 120000); // 2 minute timeout
});
