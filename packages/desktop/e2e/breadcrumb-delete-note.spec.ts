/**
 * E2E: the note breadcrumb has a Delete button (GitHub issue #31).
 *
 * Clicking it asks for confirmation, then soft-deletes the note (it moves to Recently
 * Deleted). Cancelling leaves the note alone. In a minimal window, deleting the note closes
 * the window.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady, waitForAppReady, waitForNoteCreated } from './utils/e2e-wait-helpers';
import { getFirstSdId, getNoteById, listNotes } from './cross-machine-sync-helpers';

test.describe('Breadcrumb delete button', () => {
  test.beforeEach(async ({ page }) => {
    await waitForEditorReady(page, { timeout: 15000 });
  });

  const typeTitle = async (page: Page, title: string) => {
    const editor = page.locator('.ProseMirror[contenteditable="true"]');
    await editor.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(title);
  };

  const findNoteIdByTitle = async (page: Page, title: string): Promise<string> => {
    const sdId = await getFirstSdId(page);
    let found = '';
    await expect
      .poll(
        async () => {
          const notes = await listNotes(page, sdId);
          found = notes.find((n) => n.title === title)?.id ?? '';
          return found;
        },
        { timeout: 15000 }
      )
      .not.toBe('');
    return found;
  };

  test('cancelling the confirmation keeps the note', async ({ page }) => {
    await typeTitle(page, 'Breadcrumb Keep Me');
    const noteId = await findNoteIdByTitle(page, 'Breadcrumb Keep Me');

    const breadcrumb = page.locator('[data-testid="note-breadcrumb"]');
    await breadcrumb.getByRole('button', { name: 'Delete note' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Delete Note?')).toBeVisible();

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    expect((await getNoteById(page, noteId))?.deleted).toBe(false);
  });

  test('confirming moves the note to Recently Deleted', async ({ page }) => {
    await typeTitle(page, 'Breadcrumb Delete Me');
    const noteId = await findNoteIdByTitle(page, 'Breadcrumb Delete Me');

    const breadcrumb = page.locator('[data-testid="note-breadcrumb"]');
    await breadcrumb.getByRole('button', { name: 'Delete note' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(dialog).toBeHidden();

    await expect.poll(async () => (await getNoteById(page, noteId))?.deleted).toBe(true);
    // The deleted note is no longer the one shown in the breadcrumb (it is removed entirely
    // when no other note is left to select)
    await expect(breadcrumb.filter({ hasText: 'Breadcrumb Delete Me' })).toHaveCount(0);
  });
});

test.describe('Breadcrumb delete button in a minimal window', () => {
  let instance: ElectronApplication;
  let mainWindow: Page;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({
      storageDir,
      name: 'breadcrumb-delete-minimal-instance',
      timeout: 60000,
    });
    instance = inst.app;
    mainWindow = inst.window;
    await waitForAppReady(mainWindow);
    // Double-click opens a minimal window only when openIn is 'window' (default is 'tab')
    await mainWindow.evaluate(async () => {
      await window.electronAPI.appState.set('openIn', 'window');
    });
  });

  test('deleting from the breadcrumb closes the minimal window', async () => {
    const createButton = mainWindow.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(mainWindow);

    const sdId = await getFirstSdId(mainWindow);
    const [note] = (await listNotes(mainWindow, sdId)).filter((n) => !n.deleted);
    if (!note) throw new Error('Expected a note to exist');

    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });
    await mainWindow
      .locator('#middle-panel [data-testid="notes-list"] [data-testid="note-list-item"]')
      .first()
      .dblclick();
    const minimalPage = await windowPromise;

    const breadcrumb = minimalPage.locator('[data-testid="note-breadcrumb"]');
    await expect(breadcrumb.getByRole('button', { name: 'Delete note' })).toBeVisible({
      timeout: 15000,
    });

    const closed = minimalPage.waitForEvent('close', { timeout: 10000 });
    await breadcrumb.getByRole('button', { name: 'Delete note' }).click();
    await minimalPage
      .getByRole('dialog')
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await closed;

    expect((await getNoteById(mainWindow, note.id))?.deleted).toBe(true);
  });
});
