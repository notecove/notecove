/**
 * Task UI Deletion E2E Tests
 *
 * Tests for Phase B1-B2 (Desktop Task Deletion UI):
 * - Delete task from detail panel
 * - Delete task from context menu
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask, listTasks } from './cross-machine-sync-helpers';

test.describe.serial('task UI deletion', () => {
  test.setTimeout(300000); // 5 minutes

  let instance: ElectronApplication;
  let window: Page;
  let sharedStorageDir: string;
  let userDataDir: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-task-ui-del-${testId}-`));
    userDataDir = await mkdtemp(join(tmpdir(), `notecove-user-${testId}-`));

    console.log('[Task UI Deletion Test] Test ID:', testId);
    console.log('[Task UI Deletion Test] Shared SD:', sharedStorageDir);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    instance = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'task-ui-del-instance-01',
      },
      timeout: 120000,
    });

    instance.on('console', (msg) => {
      console.log('[Instance]:', msg.text());
    });

    window = await instance.firstWindow({ timeout: 120000 });
    window.on('console', (msg) => {
      console.log('[Instance Renderer]:', msg.text());
    });

    await window.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window.waitForTimeout(3000);

    console.log('[Task UI Deletion Test] Instance ready');
  }, 240000);

  test.afterEach(async () => {
    console.log('[Task UI Deletion Test] Cleaning up...');

    if (instance) {
      try {
        await Promise.race([
          instance.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 15000)),
        ]);
      } catch (err) {
        console.log('[Task UI Deletion Test] Warning: Instance close timeout, forcing kill');
        await instance.process().kill('SIGKILL');
      }
    }

    await rm(sharedStorageDir, { recursive: true, force: true });
    await rm(userDataDir, { recursive: true, force: true });

    console.log('[Task UI Deletion Test] Cleanup complete');
  }, 60000);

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

    await window.waitForTimeout(2000);

    // Verify task exists
    const tasksBeforeDelete = await listTasks(window, project.id);
    expect(tasksBeforeDelete.some((t) => t.id === task.id)).toBe(true);

    console.log('[Test] Opening task in detail panel...');

    // Click "Tasks" filter to show tasks
    const tasksButton = await window.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
      await window.waitForTimeout(500);
    }

    const middlePanel = await window.locator('#middle-panel');

    // Click on task to open detail panel
    const taskElement = middlePanel.locator('text=Task to Delete from Detail Panel').first();
    await expect(taskElement).toBeVisible({ timeout: 5000 });
    await taskElement.click();
    await window.waitForTimeout(1000);

    console.log('[Test] Clicking delete button in detail panel...');

    // Click delete button in detail panel header (identified by aria-label)
    const deleteButton = await window.locator('[aria-label="Delete task"]');
    await expect(deleteButton).toBeVisible({ timeout: 5000 });
    await deleteButton.click();
    await window.waitForTimeout(500);

    console.log('[Test] Confirming deletion...');

    // Confirm deletion dialog
    const confirmButton = await window.locator('button:has-text("Delete")');
    await confirmButton.click();
    await window.waitForTimeout(2000);

    console.log('[Test] Verifying task is deleted...');

    // Verify task is soft-deleted
    const deletedTasks = await window.evaluate(
      async (sdId) => {
        return await window.electronAPI.task.list({ sdId, deleted: true });
      },
      sdId
    );
    expect(deletedTasks.some((t) => t.id === task.id && t.deleted)).toBe(true);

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

    await window.waitForTimeout(2000);

    // Verify task exists
    const tasksBeforeDelete = await listTasks(window, project.id);
    expect(tasksBeforeDelete.some((t) => t.id === task.id)).toBe(true);

    console.log('[Test] Right-clicking task to open context menu...');

    // Click "Tasks" filter to show tasks
    const tasksButton = await window.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
      await window.waitForTimeout(500);
    }

    const middlePanel = await window.locator('#middle-panel');

    // Right-click on task to open context menu
    const taskElement = middlePanel.locator('text=Task to Delete from Context Menu').first();
    await expect(taskElement).toBeVisible({ timeout: 5000 });
    await taskElement.click({ button: 'right' });
    await window.waitForTimeout(500);

    console.log('[Test] Clicking delete in context menu...');

    // Wait for context menu to appear
    await window.waitForTimeout(1000);

    // Find and click "Delete" menu item using role
    const deleteMenuItem = await window.getByRole('menuitem', { name: /delete/i });
    await deleteMenuItem.click();
    await window.waitForTimeout(500);

    console.log('[Test] Confirming deletion...');

    // Confirm deletion dialog
    const confirmButton = await window.locator('button:has-text("Delete")');
    await confirmButton.click();
    await window.waitForTimeout(2000);

    console.log('[Test] Verifying task is deleted...');

    // Verify task is soft-deleted
    const deletedTasks = await window.evaluate(
      async (sdId) => {
        return await window.electronAPI.task.list({ sdId, deleted: true });
      },
      sdId
    );
    expect(deletedTasks.some((t) => t.id === task.id && t.deleted)).toBe(true);

    // Verify task doesn't appear in active list
    const activeTasks = await listTasks(window, project.id);
    expect(activeTasks.some((t) => t.id === task.id)).toBe(false);

    console.log('[Test] Task successfully deleted from context menu');
  });
});
