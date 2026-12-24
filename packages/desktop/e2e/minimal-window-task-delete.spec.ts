/**
 * E2E regression test for: deleting a task in a minimal window closes the window.
 *
 * Root cause: useSelectionState.ts task.onDeleted handler only called
 * setSelectedTaskId(null) without checking minimalMode. This left the minimal
 * window open showing an empty EditorPanel instead of closing.
 *
 * Fix: add `if (minimalModeRef.current) { window.close(); return; }` before
 * setSelectedTaskId(null), mirroring the existing note deletion handler.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForAppReady } from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask, deleteTask } from './cross-machine-sync-helpers';

test.describe('Minimal window — task deletion closes window', () => {
  let instance: ElectronApplication;
  let mainWindow: Page;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({
      storageDir,
      name: 'minimal-task-delete-instance',
      timeout: 60000,
    });
    instance = inst.app;
    mainWindow = inst.window;
    await waitForAppReady(mainWindow);
    // Double-click behaviour depends on the OpenIn setting, which defaults to
    // 'tab' on macOS (browser-like tabs). This test needs the minimal-window
    // path, so force 'window' explicitly.
    await mainWindow.evaluate(async () => {
      await window.electronAPI.appState.set('openIn', 'window');
    });
  });

  test('deleting the task shown in a minimal window closes the window', async () => {
    // ── Setup ──────────────────────────────────────────────────────────────────

    const sdId = await getFirstSdId(mainWindow);
    const project = await createProject(mainWindow, sdId, 'MinWin Delete Project', 'MWD');
    const task = await createTask(mainWindow, project.id, 'MinWin Delete Task');

    // ── Navigate to the tasks tab and open task in a minimal window ─────────────

    const tasksButton = mainWindow.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }

    const taskCard = mainWindow.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 10000 });

    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });
    await taskCard.dblclick();
    const minimalPage = await windowPromise;

    // Wait for the task to load in the minimal window
    await expect(minimalPage.getByText('MinWin Delete Task')).toBeVisible({ timeout: 10000 });

    // ── Delete the task via IPC from the minimal window ────────────────────────

    const windowClosedPromise = minimalPage.waitForEvent('close', { timeout: 10000 });
    await deleteTask(minimalPage, task.id);

    // ── Assert the minimal window closes ──────────────────────────────────────

    await windowClosedPromise;
    expect(minimalPage.isClosed()).toBe(true);
  });
});
