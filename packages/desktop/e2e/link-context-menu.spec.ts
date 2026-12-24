/**
 * E2E tests: right-click on a note/task link offers Open / Open in new tab /
 * Open in new window (GH #43).
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import {
  waitForAppReady,
  waitForContextMenu,
  waitForContextMenuClosed,
} from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';

test.describe.configure({ mode: 'serial' });

test.describe('Link context menu — open options', () => {
  let instance: ElectronApplication;
  let mainWindow: Page;
  let taskId: string;
  let targetNoteId: string;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({ storageDir, name: 'link-context-menu', timeout: 60000 });
    instance = inst.app;
    mainWindow = inst.window;
    await waitForAppReady(mainWindow);

    const sdId = await getFirstSdId(mainWindow);
    const project = await createProject(mainWindow, sdId, 'Link Menu Project', 'LMP');
    const task = await createTask(mainWindow, project.id, 'Link Menu Task');
    taskId = task.id;

    // Target note, typed through the editor so it has real content. Its id is found by
    // diffing the note list: the list's title/preview only update after a debounced save.
    const idsBefore = await mainWindow.evaluate(
      async (sd) => (await window.electronAPI.note.list(sd)).map((n) => n.id),
      sdId
    );
    await mainWindow.click('button[title="Create note"]');
    const editor = mainWindow.locator('.ProseMirror');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await mainWindow.keyboard.type('Link Menu Target Body');
    await expect
      .poll(
        async () => {
          const found = await mainWindow.evaluate(
            async ({ sd, idsBefore }) => {
              const notes = await window.electronAPI.note.list(sd);
              return notes.find((n) => !idsBefore.includes(n.id))?.id;
            },
            { sd: sdId, idsBefore }
          );
          if (found) targetNoteId = found;
          return found;
        },
        { timeout: 10000 }
      )
      .toBeTruthy();

    // Source note containing both links
    await mainWindow.click('button[title="Create note"]');
    await expect(editor).toBeVisible({ timeout: 5000 });
    await editor.click();
    await mainWindow.keyboard.type(
      `Links: [[${targetNoteId}|Link Menu Target]] and [[T:${taskId}|Link Menu Task]]`
    );
    await expect(mainWindow.locator('.ProseMirror .inter-note-link')).toBeVisible({
      timeout: 5000,
    });
    await expect(mainWindow.locator('.ProseMirror .task-link')).toBeVisible({ timeout: 5000 });
  });

  test('note link: menu offers open options; new window opens the note', async () => {
    await mainWindow.locator('.ProseMirror .inter-note-link').click({ button: 'right' });
    await waitForContextMenu(mainWindow);

    const menu = mainWindow.locator('[role="menu"]');
    await expect(menu.getByRole('menuitem', { name: 'Open', exact: true })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Open in new window' })).toBeVisible();
    // Native tabs are macOS-only
    await expect(menu.getByRole('menuitem', { name: 'Open in new tab' })).toHaveCount(
      process.platform === 'darwin' ? 1 : 0
    );

    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });
    await menu.getByRole('menuitem', { name: 'Open in new window' }).click();
    const minimalPage = await windowPromise;
    await expect(minimalPage.getByText('Link Menu Target Body')).toBeVisible({ timeout: 10000 });
  });

  test('note link: Open navigates in place', async () => {
    await mainWindow.locator('.ProseMirror .inter-note-link').click({ button: 'right' });
    await waitForContextMenu(mainWindow);
    await mainWindow.getByRole('menuitem', { name: 'Open', exact: true }).click();
    await waitForContextMenuClosed(mainWindow);
    await expect(mainWindow.getByText('Link Menu Target Body').first()).toBeVisible({
      timeout: 10000,
    });
  });

  test('task link: menu offers open options; new window opens the task', async () => {
    await mainWindow.locator('.ProseMirror .task-link').click({ button: 'right' });
    await waitForContextMenu(mainWindow);

    const menu = mainWindow.locator('[role="menu"]');
    await expect(menu.getByRole('menuitem', { name: 'Open', exact: true })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Open in new window' })).toBeVisible();

    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });
    await menu.getByRole('menuitem', { name: 'Open in new window' }).click();
    const minimalPage = await windowPromise;
    await expect(minimalPage.getByText('Link Menu Task').first()).toBeVisible({ timeout: 10000 });
  });

  test('right-click on plain text does not show link items', async () => {
    // Click at the start of the paragraph ("Links:"), away from the link chips
    await mainWindow
      .locator('.ProseMirror')
      .getByText('Links:')
      .click({ button: 'right', position: { x: 5, y: 5 } });
    await waitForContextMenu(mainWindow);
    await expect(mainWindow.getByRole('menuitem', { name: 'Open in new window' })).toHaveCount(0);
  });
});
