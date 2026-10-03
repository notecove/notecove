/**
 * E2E: moving a note updates other windows live.
 *
 * Regression for GitHub issue #25 ("moving a note doesn't update the breadcrumb bar, and if
 * another tab/window has the folder open it doesn't update to show it").
 *
 * The note is open in a second window (minimal window via openNoteInNewWindow). The move is
 * made from the main window's IPC; the second window must follow.
 */

import { test, expect, type Page } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { waitForEditorReady, SD_INIT_SETTLE, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

async function getFirstSdId(page: Page): Promise<string> {
  return page.evaluate(async () => (await window.electronAPI.sd.list())[0]!.id);
}

async function createFolder(page: Page, sdId: string, name: string): Promise<string> {
  return page.evaluate(
    async ({ sdId, name }) => window.electronAPI.folder.create(sdId, null, name),
    { sdId, name }
  );
}

async function createNote(
  page: Page,
  sdId: string,
  folderId: string | null,
  title: string
): Promise<string> {
  const noteId = await page.evaluate(
    async ({ sdId, folderId, title }) => {
      const id = await window.electronAPI.note.create(sdId, folderId, title);
      await window.electronAPI.note.updateTitle(id, title);
      return id;
    },
    { sdId, folderId, title }
  );
  await page.waitForTimeout(DEBOUNCE_SAVE_PERIOD);
  return noteId;
}

async function openInNewWindow(
  electronApp: import('@playwright/test').ElectronApplication,
  page: Page,
  noteId: string
): Promise<Page> {
  const windowPromise = electronApp.waitForEvent('window', { timeout: 15000 });
  await page.evaluate(async (id) => window.electronAPI.window.openNoteInNewWindow(id), noteId);
  const win = await windowPromise;
  await win.waitForLoadState('domcontentloaded');
  await expect(win.locator('[data-testid="note-breadcrumb"]')).toBeVisible({ timeout: 10000 });
  return win;
}

test.describe('Note move — live updates in other windows', () => {
  let sd2Path: string;

  test.beforeEach(() => {
    sd2Path = mkdtempSync(join(tmpdir(), 'notecove-e2e-move-live-sd2-'));
  });

  test.afterEach(() => {
    try {
      rmSync(sd2Path, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('breadcrumb in another window shows the new folder after a move', async ({
    page,
    electronApp,
  }) => {
    await waitForEditorReady(page, { timeout: 15000 });
    const sdId = await getFirstSdId(page);
    const folderA = await createFolder(page, sdId, 'Folder Alpha');
    const folderB = await createFolder(page, sdId, 'Folder Beta');
    const noteId = await createNote(page, sdId, folderA, 'Mover Note');

    const win = await openInNewWindow(electronApp, page, noteId);
    const breadcrumb = win.locator('[data-testid="note-breadcrumb"]');
    await expect(breadcrumb).toContainText('Folder Alpha', { timeout: 10000 });

    await page.evaluate(
      async ({ noteId, folderB }) => window.electronAPI.note.move(noteId, folderB),
      { noteId, folderB }
    );

    await expect(breadcrumb).toContainText('Folder Beta', { timeout: 10000 });
    await expect(breadcrumb).not.toContainText('Folder Alpha');
  });

  test('breadcrumb follows a folder rename made elsewhere', async ({ page, electronApp }) => {
    await waitForEditorReady(page, { timeout: 15000 });
    const sdId = await getFirstSdId(page);
    const folderA = await createFolder(page, sdId, 'Before Rename');
    const noteId = await createNote(page, sdId, folderA, 'Rename Watcher');

    const win = await openInNewWindow(electronApp, page, noteId);
    const breadcrumb = win.locator('[data-testid="note-breadcrumb"]');
    await expect(breadcrumb).toContainText('Before Rename', { timeout: 10000 });

    await page.evaluate(
      async ({ sdId, folderA }) => window.electronAPI.folder.rename(sdId, folderA, 'After Rename'),
      { sdId, folderA }
    );

    await expect(breadcrumb).toContainText('After Rename', { timeout: 10000 });
  });

  test('a window open on a note follows it across SDs instead of closing', async ({
    page,
    electronApp,
  }) => {
    await waitForEditorReady(page, { timeout: 15000 });
    const sd1Id = await getFirstSdId(page);
    const noteId = await createNote(page, sd1Id, null, 'Traveller Note');

    const sd2Id = await page.evaluate(
      async (path) => window.electronAPI.sd.create('Target SD', path),
      sd2Path
    );
    await page.waitForTimeout(SD_INIT_SETTLE);
    const targetFolder = await createFolder(page, sd2Id, 'Destination');

    const win = await openInNewWindow(electronApp, page, noteId);
    const breadcrumb = win.locator('[data-testid="note-breadcrumb"]');

    await page.evaluate(
      async ({ noteId, targetFolder, sd2Id }) =>
        window.electronAPI.note.move(noteId, targetFolder, sd2Id),
      { noteId, targetFolder, sd2Id }
    );

    // Without note:migrated, the old note's deletion closes the minimal window
    await expect(breadcrumb).toContainText('Destination', { timeout: 15000 });
    expect(win.isClosed()).toBe(false);
  });
});
