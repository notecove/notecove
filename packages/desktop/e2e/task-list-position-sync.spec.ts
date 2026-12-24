/**
 * E2E Tests: Task List Position Sync
 *
 * Tests that task listPosition field syncs across instances.
 * Simpler version focusing just on the listPosition field.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('task list position sync across instances', () => {
  test.setTimeout(300000); // 5 minutes

  // Helper function for updating task
  async function updateTask(
    page: Page,
    taskId: string,
    updates: { listPosition?: string }
  ): Promise<void> {
    return page.evaluate(
      ({ taskId, updates }) => {
        return window.electronAPI.task.update(taskId, updates);
      },
      { taskId, updates }
    );
  }

  async function getTask(
    page: Page,
    taskId: string
  ): Promise<{ id: string; title: string; listPosition: string | null } | null> {
    return page.evaluate((taskId) => {
      return window.electronAPI.task.get(taskId);
    }, taskId);
  }

  test('listPosition change syncs across instances', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-listpos-'));
    try {
      const inst1 = await launchInstance({
        name: 'listpos-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'listpos-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'List Position Test', 'lpt');
      const task = await createTask(window1, project.id, 'Test Task');
      console.log(
        '[List Position Test] Task created:',
        task.id,
        'initial listPosition:',
        task.listPosition
      );

      let task2Initial: Awaited<ReturnType<typeof getTask>> = null;
      await expect(async () => {
        task2Initial = await getTask(window2, task.id);
        expect(task2Initial).not.toBeNull();
      }).toPass({ timeout: 30000 });

      const initialListPosition = task2Initial!.listPosition;
      console.log('[List Position Test] Initial listPosition in instance 2:', initialListPosition);

      const newListPosition = 'a5';
      await updateTask(window1, task.id, { listPosition: newListPosition });

      await expect(async () => {
        const updatedTask = await getTask(window2, task.id);
        expect(updatedTask?.listPosition).toBe(newListPosition);
      }).toPass({ timeout: 60000 });

      console.log('[List Position Test] listPosition change synced correctly');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('multiple listPosition changes sync correctly', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-listpos-'));
    try {
      const inst1 = await launchInstance({
        name: 'listpos-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'listpos-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'List Position Test 2', 'lpt2');

      const task1 = await createTask(window1, project.id, 'Task A');
      const task2 = await createTask(window1, project.id, 'Task B');

      await expect(async () => {
        const t1 = await getTask(window2, task1.id);
        const t2 = await getTask(window2, task2.id);
        expect(t1).not.toBeNull();
        expect(t2).not.toBeNull();
      }).toPass({ timeout: 30000 });

      await updateTask(window1, task1.id, { listPosition: 'b0' });
      await updateTask(window1, task2.id, { listPosition: 'a0' });

      await expect(async () => {
        const task1Updated = await getTask(window2, task1.id);
        const task2Updated = await getTask(window2, task2.id);
        expect(task1Updated?.listPosition).toBe('b0');
        expect(task2Updated?.listPosition).toBe('a0');
      }).toPass({ timeout: 60000 });

      console.log('[List Position Test 2] Both listPosition changes synced correctly');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
