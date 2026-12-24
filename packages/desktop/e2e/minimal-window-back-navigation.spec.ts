/**
 * E2E regression test for: Back arrow in a minimal window landing on the wrong note.
 *
 * Flow: a note containing a task link is opened in a minimal window (the pool path used by
 * `notecove open`); the task link is followed, then Back is clicked. The window must return
 * to the note it was opened with — not to the main window's last-selected note.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask, createNote } from './cross-machine-sync-helpers';

test.describe('Minimal window — Back arrow returns to the opened note', () => {
  let instance: ElectronApplication;
  let mainWindow: Page;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({
      storageDir,
      name: 'minimal-back-nav-instance',
      timeout: 60000,
    });
    instance = inst.app;
    mainWindow = inst.window;
    await waitForAppReady(mainWindow);
  });

  test('Back after following a task link returns to the note, not the saved note', async () => {
    const sdId = await getFirstSdId(mainWindow);
    const project = await createProject(mainWindow, sdId, 'Back Nav Project', 'BNP');
    const task = await createTask(mainWindow, project.id, 'Back Nav Task');

    // Note B: the "last selected" note persisted for the main window.
    const noteB = await createNote(mainWindow, sdId, null, '');
    await mainWindow.evaluate(async (id) => {
      await window.electronAPI.appState.set('selectedNoteId', id);
    }, noteB.id);

    // Note A: contains a link to the task. Created through the editor so the link is real.
    await mainWindow.click('button[title="Create note"]');
    const editor = mainWindow.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await mainWindow.keyboard.type(`Note A body [[T:${task.id}|Back Nav Task]]`);
    await expect(mainWindow.locator('.ProseMirror .task-link')).toBeVisible({ timeout: 5000 });
    // Find note A by its content (the saved selection may not have been persisted yet).
    let noteAId: string | undefined;
    await expect
      .poll(
        async () => {
          noteAId = await mainWindow.evaluate(async (sd) => {
            const notes = await window.electronAPI.note.list(sd);
            return notes.find((n) => `${n.title} ${n.contentPreview}`.includes('Note A body'))?.id;
          }, sdId);
          return noteAId;
        },
        { timeout: 10000 }
      )
      .toBeTruthy();

    // Restore B as the saved note so a stale restore would pick it.
    await mainWindow.evaluate(async (id) => {
      await window.electronAPI.appState.set('selectedNoteId', id);
    }, noteB.id);

    // Open A in a minimal window
    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });
    await mainWindow.evaluate(async (id) => {
      await window.electronAPI.window.openNoteInNewWindow(id);
    }, noteAId);
    const minimalPage = await windowPromise;

    await expect(minimalPage.getByText('Note A body')).toBeVisible({ timeout: 10000 });

    // Follow the task link
    await minimalPage.locator('.ProseMirror .task-link').click();
    await minimalPage.getByRole('button', { name: /Open Task/i }).click();
    await expect(minimalPage.getByText('Back Nav Task').first()).toBeVisible({ timeout: 10000 });

    // Back must return to note A
    const backButton = minimalPage.locator('[data-testid="nav-back-button"]');
    await expect(backButton).toBeEnabled({ timeout: 5000 });
    await backButton.click();

    await expect(minimalPage.getByText('Note A body')).toBeVisible({ timeout: 10000 });
    await expect(backButton).toBeDisabled();
  });
});
