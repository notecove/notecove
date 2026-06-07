/**
 * E2E tests for "Open in new window" feature
 *
 * Tests that double-clicking a note card or task card opens a minimal window
 * for that note/task, and that the context menu offers the same action.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForAppReady, waitForNoteCreated } from './utils/e2e-wait-helpers';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';

// ─── Note tests ──────────────────────────────────────────────────────────────

test.describe('Open note in new window', () => {
  let instance: ElectronApplication;
  let window: Page;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({
      storageDir,
      name: 'open-note-window-instance',
      timeout: 60000,
    });
    instance = inst.app;
    window = inst.window;
    await waitForAppReady(window);
  });

  test('double-clicking a note card opens a new minimal window', async () => {
    // Create a note
    const createButton = window.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(window);

    const initialWindowCount = instance.windows().length;

    // Start listening for window event BEFORE double-click
    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });

    // Double-click the note card
    const notesList = window.locator('#middle-panel [data-testid="notes-list"]');
    const firstNoteItem = notesList.locator('[data-testid="note-list-item"]').first();
    await firstNoteItem.dblclick();

    // Wait for the new window to open
    await windowPromise;

    expect(instance.windows().length).toBe(initialWindowCount + 1);
  });

  test('context menu "Open in new window" opens a new window for a note', async () => {
    // Create a note
    const createButton = window.locator('#middle-panel button[title="Create note"]');
    await createButton.click();
    await waitForNoteCreated(window);

    const initialWindowCount = instance.windows().length;

    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });

    // Right-click the note card
    const notesList = window.locator('#middle-panel [data-testid="notes-list"]');
    const firstNoteItem = notesList.locator('[data-testid="note-list-item"]').first();
    await firstNoteItem.click({ button: 'right' });

    // Click "Open in new window" in context menu
    const menuItem = window.locator('li[role="menuitem"]', { hasText: 'Open in new window' });
    await expect(menuItem).toBeVisible({ timeout: 3000 });
    await menuItem.click();

    await windowPromise;

    expect(instance.windows().length).toBe(initialWindowCount + 1);
  });
});

// ─── Task tests ──────────────────────────────────────────────────────────────

test.describe('Open task in new window', () => {
  let instance: ElectronApplication;
  let window: Page;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({
      storageDir,
      name: 'open-task-window-instance',
      timeout: 60000,
    });
    instance = inst.app;
    window = inst.window;
    await waitForAppReady(window);
    // Double-click behaviour depends on the OpenIn setting, which defaults to
    // 'tab' on macOS (browser-like tabs). These tests exercise the minimal-window
    // path, so force 'window' explicitly.
    await window.evaluate(async () => {
      await window.electronAPI.appState.set('openIn', 'window');
    });
  });

  test('double-clicking a task card opens a new minimal window showing the task', async () => {
    // Create project and task via API
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Open Window Project', 'OWP');
    const task = await createTask(window, project.id, 'Task To Open In New Window');

    // Navigate to the tasks-only view
    const tasksButton = window.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }

    // Wait for task card to appear
    const taskCard = window.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 10000 });

    const initialWindowCount = instance.windows().length;
    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });

    // Double-click the task card to open in new window
    await taskCard.dblclick();

    const newWindowPage = await windowPromise;

    expect(instance.windows().length).toBe(initialWindowCount + 1);

    // The new window should show the task title (TaskDetailPanel)
    await expect(newWindowPage.locator('text=Task To Open In New Window')).toBeVisible({
      timeout: 10000,
    });
  });

  test('context menu "Open in new window" opens a new window showing the task', async () => {
    // Create project and task via API
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Context Menu Project', 'CMP');
    const task = await createTask(window, project.id, 'Task For Context Menu Open');

    // Navigate to the tasks-only view
    const tasksButton = window.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }

    // Wait for task card to appear
    const taskCard = window.locator(`[data-testid="task-card-${task.id}"]`);
    await expect(taskCard).toBeVisible({ timeout: 10000 });

    const initialWindowCount = instance.windows().length;
    const windowPromise = instance.waitForEvent('window', { timeout: 10000 });

    // Right-click the task card
    await taskCard.click({ button: 'right' });

    // Click "Open in new window" in context menu
    const menuItem = window.locator('li[role="menuitem"]', { hasText: 'Open in new window' });
    await expect(menuItem).toBeVisible({ timeout: 3000 });
    await menuItem.click();

    const newWindowPage = await windowPromise;

    expect(instance.windows().length).toBe(initialWindowCount + 1);

    // The new window should show the task title (TaskDetailPanel)
    await expect(newWindowPage.locator('text=Task For Context Menu Open')).toBeVisible({
      timeout: 10000,
    });
  });
});
