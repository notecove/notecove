/**
 * Task UI Deletion E2E Tests
 *
 * Tests for Phase B1-B2 (Desktop Task Deletion UI):
 * - Delete task from detail panel
 * - Delete task from context menu
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { getFirstSdId, createProject, createTask, listTasks } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('task UI deletion', () => {
  test.setTimeout(300000); // 5 minutes

  let instance: ElectronApplication;
  let window: Page;

  test.beforeEach(async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({
      storageDir,
      name: 'task-ui-del-instance-01',
      timeout: 120000,
    });

    instance = inst.app;
    window = inst.window;

    await waitForEditorReady(window);

    console.log('[Task UI Deletion Test] Instance ready');
  });

  test('delete task from detail panel', async () => {
    console.log('[Test] Creating project and task...');

    // Get SD ID
    const sdId = await getFirstSdId(window);
    expect(sdId).toBeTruthy();

    // Create project
    const project = await createProject(window, sdId, 'Test Project', 'test');
    expect(project).toBeTruthy();

    // Create task
    const task = await createTask(window, project.id, 'Task to Delete from Detail Panel');
    expect(task).toBeTruthy();

    console.log('[Test] Task created:', task.id);

    // Verify task exists
    const tasksBeforeDelete = await listTasks(window, project.id);
    expect(tasksBeforeDelete.some((t) => t.id === task.id)).toBe(true);

    console.log('[Test] Opening task in detail panel...');

    // Click "Tasks" filter to show tasks
    const tasksButton = window.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }

    const middlePanel = window.locator('#middle-panel');

    // Click on task to open detail panel
    const taskElement = middlePanel.locator('text=Task to Delete from Detail Panel').first();
    await expect(taskElement).toBeVisible({ timeout: 5000 });
    await taskElement.click();

    console.log('[Test] Clicking delete button in detail panel...');

    // Click delete button in detail panel header (identified by aria-label)
    const deleteButton = window.locator('[aria-label="Delete task"]');
    await expect(deleteButton).toBeVisible({ timeout: 5000 });
    await deleteButton.click();

    console.log('[Test] Confirming deletion...');

    // Confirm deletion dialog
    const confirmButton = window.locator('button:has-text("Delete")');
    await confirmButton.click();

    console.log('[Test] Verifying task is deleted...');

    // Verify task is soft-deleted (retry because deletion is async)
    await expect(async () => {
      const deletedTasks = await window.evaluate(async (sdId) => {
        return await window.electronAPI.task.list({ sdId, deleted: true });
      }, sdId);
      expect(deletedTasks.some((t) => t.id === task.id && t.deleted)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Verify task doesn't appear in active list
    const activeTasks = await listTasks(window, project.id);
    expect(activeTasks.some((t) => t.id === task.id)).toBe(false);

    console.log('[Test] Task successfully deleted from detail panel');
  });

  test('delete task from context menu', async () => {
    console.log('[Test] Creating project and task...');

    // Get SD ID
    const sdId = await getFirstSdId(window);
    expect(sdId).toBeTruthy();

    // Create project
    const project = await createProject(window, sdId, 'Test Project', 'test');
    expect(project).toBeTruthy();

    // Create task
    const task = await createTask(window, project.id, 'Task to Delete from Context Menu');
    expect(task).toBeTruthy();

    console.log('[Test] Task created:', task.id);

    // Verify task exists
    const tasksBeforeDelete = await listTasks(window, project.id);
    expect(tasksBeforeDelete.some((t) => t.id === task.id)).toBe(true);

    console.log('[Test] Right-clicking task to open context menu...');

    // Click "Tasks" filter to show tasks
    const tasksButton = window.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
    }

    const middlePanel = window.locator('#middle-panel');

    // Right-click on task to open context menu
    const taskElement = middlePanel.locator('text=Task to Delete from Context Menu').first();
    await expect(taskElement).toBeVisible({ timeout: 5000 });
    await taskElement.click({ button: 'right' });

    console.log('[Test] Clicking delete in context menu...');

    // Find and click "Delete" menu item using role
    const deleteMenuItem = window.getByRole('menuitem', { name: /delete/i });
    await expect(deleteMenuItem).toBeVisible({ timeout: 5000 });
    await deleteMenuItem.click();

    console.log('[Test] Confirming deletion...');

    // Confirm deletion dialog
    const confirmButton = window.locator('button:has-text("Delete")');
    await confirmButton.click();

    console.log('[Test] Verifying task is deleted...');

    // Verify task is soft-deleted (retry because deletion is async)
    await expect(async () => {
      const deletedTasks = await window.evaluate(async (sdId) => {
        return await window.electronAPI.task.list({ sdId, deleted: true });
      }, sdId);
      expect(deletedTasks.some((t) => t.id === task.id && t.deleted)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Verify task doesn't appear in active list
    const activeTasks = await listTasks(window, project.id);
    expect(activeTasks.some((t) => t.id === task.id)).toBe(false);

    console.log('[Test] Task successfully deleted from context menu');
  });
});
