/**
 * E2E Tests: Cross-SD Note Move — UI Level
 *
 * Tests that:
 * 1. Context menu "Move to..." flow works across SDs
 *    (folder picker → cross-SD confirm dialog → "Move Anyway" → note moved)
 * 2. Drag-and-drop of a note to a different SD's folder in the sidebar moves the note
 *
 * These are TDD RED tests that reproduce the user-reported bugs:
 * - Drag-and-drop across SDs didn't do anything
 * - Context menu move showed popup but clicking Move didn't do anything
 */

import { test, expect, type Page } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  waitForEditorReady,
  waitForSdInSidebar,
  SD_INIT_SETTLE,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function getFirstSdId(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const sds = await window.electronAPI.sd.list();
    return sds[0]!.id;
  });
}

async function addSd(page: Page, name: string, path: string): Promise<string> {
  const sdId = await page.evaluate(
    async ({ name, path }) => window.electronAPI.sd.create(name, path),
    { name, path }
  );
  await page.waitForTimeout(SD_INIT_SETTLE);
  return sdId;
}

async function createNoteViaApi(page: Page, sdId: string, title: string): Promise<string> {
  const noteId = await page.evaluate(
    async ({ sdId, title }) => {
      const id = await window.electronAPI.note.create(sdId, null, title);
      // initialContent param is not yet implemented — set title explicitly
      await window.electronAPI.note.updateTitle(id, title);
      return id;
    },
    { sdId, title }
  );
  await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
  return noteId;
}

/** Returns active (non-deleted) notes for an SD via the note:list IPC. */
async function getActiveNotes(
  page: Page,
  sdId: string
): Promise<{ id: string; title: string; folderId: string | null; deleted: boolean }[]> {
  return page.evaluate(async (id) => window.electronAPI.note.list(id, 'all-notes'), sdId);
}

/** Returns deleted notes for an SD via the note:list IPC. */
async function getDeletedNotes(
  page: Page,
  sdId: string
): Promise<{ id: string; title: string; folderId: string | null; deleted: boolean }[]> {
  return page.evaluate(async (id) => window.electronAPI.note.list(id, 'recently-deleted'), sdId);
}

/**
 * In multi-SD mode, expand an SD's tree (if collapsed) and return its "All Notes" node.
 * The SD header node may be collapsed — clicking it expands it and reveals sub-nodes.
 */
async function expandSdInSidebar(page: Page, sdId: string): Promise<void> {
  const sdHeaderNode = page.locator(`[data-testid="folder-tree-node-sd:${sdId}"]`);
  const allNotesNode = page.locator(`[data-testid="folder-tree-node-all-notes:${sdId}"]`);

  // If the All Notes sub-node is already visible, nothing to do
  const alreadyVisible = await allNotesNode.isVisible().catch(() => false);
  if (alreadyVisible) return;

  // Click the SD header to expand it
  await expect(sdHeaderNode).toBeVisible({ timeout: 10000 });
  await sdHeaderNode.click();
  await expect(allNotesNode).toBeVisible({ timeout: 5000 });
}

/** Switch the notes list to show Recently Deleted for a given SD. */
async function switchToRecentlyDeleted(page: Page, sdId: string): Promise<void> {
  await expandSdInSidebar(page, sdId);
  const node = page.locator(`[data-testid="folder-tree-node-recently-deleted:${sdId}"]`);
  await expect(node).toBeVisible({ timeout: 5000 });
  await node.click();
  await page.waitForTimeout(500);
}

/** Switch the notes list to show a given SD by clicking its "All Notes" node. */
async function switchToSd(page: Page, sdId: string): Promise<void> {
  // Ensure the SD's tree is expanded (may be collapsed in multi-SD mode)
  await expandSdInSidebar(page, sdId);

  const allNotesNode = page.locator(`[data-testid="folder-tree-node-all-notes:${sdId}"]`);
  await allNotesNode.click();
  // Brief settle for the notes list to reload
  await page.waitForTimeout(1000);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

test.describe('Cross-SD Note Move — UI', () => {
  let sd2Path: string;

  test.beforeEach(() => {
    sd2Path = mkdtempSync(join(tmpdir(), 'notecove-e2e-ui-sd2-'));
  });

  test.afterEach(() => {
    try {
      rmSync(sd2Path, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('context menu move across SDs: note disappears from SD1 and appears in SD2', async ({
    page,
  }) => {
    await waitForEditorReady(page);

    const sd1Id = await getFirstSdId(page);

    // Create note while still in single-SD mode so it appears in the initial notes list
    const noteTitle = 'Move Me Cross-SD';
    const noteId = await createNoteViaApi(page, sd1Id, noteTitle);

    // Add SD2 — tree switches to multi-SD mode
    const sd2Id = await addSd(page, 'Target SD', sd2Path);
    await waitForSdInSidebar(page, 'Target SD', { timeout: 15000 });

    // Navigate to SD1's all-notes to see the note
    await switchToSd(page, sd1Id);

    // Verify note appears in SD1 list
    const noteItem = page.locator('[data-testid="note-list-item"]', { hasText: noteTitle });
    await expect(noteItem).toBeVisible({ timeout: 10000 });

    // Right-click the note to open context menu
    await noteItem.click({ button: 'right' });
    await expect(page.locator('[role="menu"]')).toBeVisible({ timeout: 5000 });

    // Click "Move to..."
    await page.getByRole('menuitem', { name: /Move to/i }).click();

    // FolderPickerDialog should open with ALL SDs listed (not just SD1)
    const dialog = page.locator('[role="dialog"]').filter({ hasText: 'Move Note to Folder' });
    await expect(dialog).toBeVisible({ timeout: 5000 });

    // Both SDs must be visible in the folder picker (previously only showed current SD)
    await expect(dialog.locator('text=Target SD')).toBeVisible({ timeout: 5000 });

    // Both SDs start expanded by default in the dialog.
    // SD1's "All Notes (No Folder)" is aria-selected=true (pre-selected as source).
    // SD2's "All Notes (No Folder)" is aria-selected=false. Click that one to select it.
    const targetAllNotes = dialog.getByRole('treeitem', {
      name: 'All Notes (No Folder)',
      selected: false,
    });
    await expect(targetAllNotes).toBeVisible({ timeout: 5000 });
    await targetAllNotes.click();

    // Now "Move" should be enabled (selection is in a different SD)
    const moveButton = dialog.getByRole('button', { name: 'Move' });
    await expect(moveButton).toBeEnabled({ timeout: 3000 });
    await moveButton.click();

    // Cross-SD confirmation dialog must appear (the key UX step)
    const crossSdDialog = page.locator('[role="dialog"]').filter({
      hasText: 'Move to Different Storage Directory',
    });
    await expect(crossSdDialog).toBeVisible({ timeout: 5000 });

    // Click "Move Anyway"
    await crossSdDialog.getByRole('button', { name: 'Move Anyway' }).click();

    // The migration runs — note should disappear from SD1 view
    await expect(noteItem).not.toBeVisible({ timeout: 15000 });

    // Verify via API: original note is soft-deleted in SD1 with [Moved] prefix
    await expect(async () => {
      const deletedInSd1 = await getDeletedNotes(page, sd1Id);
      const deletedNote = deletedInSd1.find((n) => n.id === noteId);
      expect(deletedNote).toBeDefined();
      expect(deletedNote!.title).toBe(`[Moved] ${noteTitle}`);
    }).toPass({ timeout: 10000 });

    // Verify visually: recently-deleted view shows [Moved] prefix in the note title
    await switchToRecentlyDeleted(page, sd1Id);
    const movedItem = page.locator('[data-testid="note-list-item"]', {
      hasText: `[Moved] ${noteTitle}`,
    });
    await expect(movedItem).toBeVisible({ timeout: 10000 });

    // Switch to SD2 and verify note appears there
    await switchToSd(page, sd2Id);
    const noteInSd2 = page.locator('[data-testid="note-list-item"]', { hasText: noteTitle });
    await expect(noteInSd2).toBeVisible({ timeout: 15000 });

    // Verify via API: new copy is active in SD2 (with a different ID — migration creates new ID)
    const activeInSd2 = await getActiveNotes(page, sd2Id);
    expect(activeInSd2.some((n) => n.title === noteTitle)).toBe(true);
    // Confirm it's a different ID (cross-SD migration creates new ID Y, not X)
    expect(activeInSd2.find((n) => n.title === noteTitle)?.id).not.toBe(noteId);
  });

  test('drag-and-drop note to different SD in sidebar moves note cross-SD', async ({ page }) => {
    await waitForEditorReady(page);

    const sd1Id = await getFirstSdId(page);

    // Create note while in single-SD mode
    const noteTitle = 'DnD Me Cross-SD';
    const noteId = await createNoteViaApi(page, sd1Id, noteTitle);

    // Add SD2
    const sd2Id = await addSd(page, 'Drop Target SD', sd2Path);
    await waitForSdInSidebar(page, 'Drop Target SD', { timeout: 15000 });

    // Navigate to SD1's all-notes
    await switchToSd(page, sd1Id);

    const noteItem = page.locator('[data-testid="note-list-item"]', { hasText: noteTitle });
    await expect(noteItem).toBeVisible({ timeout: 10000 });

    // Expand SD2 so its "All Notes" drop target is visible, then drag to it
    await expandSdInSidebar(page, sd2Id);
    const sd2AllNotesNode = page.locator(`[data-testid="folder-tree-node-all-notes:${sd2Id}"]`);
    await expect(sd2AllNotesNode).toBeVisible({ timeout: 5000 });

    await noteItem.dragTo(sd2AllNotesNode);

    // DnD cross-SD shows a confirmation dialog — click "Move Anyway" to proceed
    const moveAnywayButton = page.locator('button', { hasText: 'Move Anyway' });
    await expect(moveAnywayButton).toBeVisible({ timeout: 5000 });
    await moveAnywayButton.click();

    // Note should disappear from SD1 list after confirmation
    await expect(noteItem).not.toBeVisible({ timeout: 15000 });

    // Verify via API: original soft-deleted in SD1 with [Moved] prefix
    await expect(async () => {
      const deletedInSd1 = await getDeletedNotes(page, sd1Id);
      const deletedNote = deletedInSd1.find((n) => n.id === noteId);
      expect(deletedNote).toBeDefined();
      expect(deletedNote!.title).toBe(`[Moved] ${noteTitle}`);
    }).toPass({ timeout: 10000 });

    // Verify visually: recently-deleted view shows [Moved] prefix in the note title
    await switchToRecentlyDeleted(page, sd1Id);
    const movedItem = page.locator('[data-testid="note-list-item"]', {
      hasText: `[Moved] ${noteTitle}`,
    });
    await expect(movedItem).toBeVisible({ timeout: 10000 });

    // Switch to SD2 and verify note is there
    await switchToSd(page, sd2Id);
    const noteInSd2 = page.locator('[data-testid="note-list-item"]', { hasText: noteTitle });
    await expect(noteInSd2).toBeVisible({ timeout: 15000 });

    // Verify via API
    const activeInSd2 = await getActiveNotes(page, sd2Id);
    expect(activeInSd2.some((n) => n.title === noteTitle)).toBe(true);
    expect(activeInSd2.find((n) => n.title === noteTitle)?.id).not.toBe(noteId);
  });
});
