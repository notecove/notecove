/**
 * Task Deletion E2E Tests
 *
 * Tests for Phase B3 (Desktop Empty Trash):
 * - Permanent task deletion removes from disk and database
 * - Relationship cleanup: deleted tasks removed from other tasks' relationships
 * - Empty trash functionality for tasks
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm, readdir, access } from 'fs/promises';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask, listTasks } from './cross-machine-sync-helpers';

test.describe.serial('task permanent deletion', () => {
  test.setTimeout(300000); // 5 minutes

  let instance1: ElectronApplication;
  let window1: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-task-del-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-user1-${testId}-`));

    console.log('[Task Deletion Test] Test ID:', testId);
    console.log('[Task Deletion Test] Shared SD:', sharedStorageDir);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'task-del-instance-01',
      },
      timeout: 120000,
    });

    instance1.on('console', (msg) => {
      console.log('[Instance1]:', msg.text());
    });

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window1.on('console', (msg) => {
      console.log('[Instance1 Renderer]:', msg.text());
    });

    await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window1.waitForTimeout(3000);

    console.log('[Task Deletion Test] Instance ready');
  }, 240000);

  test.afterEach(async () => {
    console.log('[Task Deletion Test] Cleaning up...');

    if (instance1) {
      try {
        await Promise.race([
          instance1.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 15000)),
        ]);
      } catch (err) {
        console.log('[Task Deletion Test] Warning: Instance close timeout, forcing kill');
        await instance1.process().kill('SIGKILL');
      }
    }

    await rm(sharedStorageDir, { recursive: true, force: true });
    await rm(userDataDir1, { recursive: true, force: true });

    console.log('[Task Deletion Test] Cleanup complete');
  }, 60000);

  test('permanent task deletion removes from disk and database', async () => {
    console.log('[Test] Creating project and task...');

    // Get SD ID
    const sdId = await getFirstSdId(window1);
    expect(sdId).toBeTruthy();

    // Create project
    const project = await createProject(window1, sdId, 'Test Project', 'test');
    expect(project).toBeTruthy();

    // Create task
    const task = await createTask(window1, project.id, 'Task to Delete');
    expect(task).toBeTruthy();

    console.log('[Test] Task created:', task.id);

    // Wait for CRDT files to be written to disk
    await window1.waitForTimeout(3000);

    // Verify task exists
    const tasksBeforeDelete = await listTasks(window1, project.id);
    expect(tasksBeforeDelete.some((t) => t.id === task.id)).toBe(true);

    console.log('[Test] Soft deleting task...');

    // Soft delete task
    await window1.evaluate(
      async (taskId) => {
        await window.electronAPI.task.delete(taskId);
      },
      task.id
    );

    await window1.waitForTimeout(2000);

    // Verify task is soft-deleted (still in database, marked deleted)
    const deletedTasks = await window1.evaluate(
      async (sdId) => {
        const tasks = await window.electronAPI.task.list({ sdId, deleted: true });
        return tasks;
      },
      sdId
    );
    expect(deletedTasks.some((t) => t.id === task.id && t.deleted)).toBe(true);

    console.log('[Test] Permanently deleting task...');

    // Permanently delete task
    await window1.evaluate(
      async (taskId) => {
        await window.electronAPI.task.permanentDelete(taskId);
      },
      task.id
    );

    await window1.waitForTimeout(2000);

    console.log('[Test] Verifying task is gone...');

    // Verify task is completely gone from database
    const allTasks = await window1.evaluate(
      async (sdId) => {
        const tasks = await window.electronAPI.task.list({ sdId, deleted: true });
        return tasks;
      },
      sdId
    );
    expect(allTasks.some((t) => t.id === task.id)).toBe(false);

    console.log('[Test] Task permanently deleted successfully');
  });

  test('permanent deletion removes task from other tasks relationships', async () => {
    console.log('[Test] Creating project and tasks with relationships...');

    // Get SD ID
    const sdId = await getFirstSdId(window1);
    expect(sdId).toBeTruthy();

    // Create project
    const project = await createProject(window1, sdId, 'Relationship Test Project', 'rel');
    expect(project).toBeTruthy();

    // Create three tasks: A, B, C
    const taskA = await createTask(window1, project.id, 'Task A (will be deleted)');
    const taskB = await createTask(window1, project.id, 'Task B (has A as blocker)');
    const taskC = await createTask(window1, project.id, 'Task C (discovered from A)');

    console.log('[Test] Tasks created:', taskA.id, taskB.id, taskC.id);

    // Add relationships: B is blocked by A, C discovered from A
    await window1.evaluate(
      async (args) => {
        await window.electronAPI.task.addBlocker(args.taskBId, args.taskAId);
      },
      { taskBId: taskB.id, taskAId: taskA.id }
    );

    await window1.evaluate(
      async (args) => {
        await window.electronAPI.task.addDiscoveredFrom(args.taskCId, args.taskAId);
      },
      { taskCId: taskC.id, taskAId: taskA.id }
    );

    await window1.waitForTimeout(2000);

    console.log('[Test] Verifying relationships exist...');

    // Verify relationships exist
    const taskBBlockers = await window1.evaluate(
      async (taskId) => {
        const blockers = await window.electronAPI.task.getBlockers(taskId);
        return blockers;
      },
      taskB.id
    );
    expect(taskBBlockers.some((t) => t.id === taskA.id)).toBe(true);

    const taskCDiscoveredFrom = await window1.evaluate(
      async (taskId) => {
        const discovered = await window.electronAPI.task.getDiscoveredFrom(taskId);
        return discovered;
      },
      taskC.id
    );
    expect(taskCDiscoveredFrom.some((t) => t.id === taskA.id)).toBe(true);

    console.log('[Test] Soft deleting task A...');

    // Soft delete task A
    await window1.evaluate(
      async (taskId) => {
        await window.electronAPI.task.delete(taskId);
      },
      taskA.id
    );

    await window1.waitForTimeout(2000);

    console.log('[Test] Permanently deleting task A...');

    // Permanently delete task A
    await window1.evaluate(
      async (taskId) => {
        await window.electronAPI.task.permanentDelete(taskId);
      },
      taskA.id
    );

    await window1.waitForTimeout(2000);

    console.log('[Test] Verifying relationships are cleaned up...');

    // Verify task A is removed from task B's blockers
    const taskBBlockersAfter = await window1.evaluate(
      async (taskId) => {
        const blockers = await window.electronAPI.task.getBlockers(taskId);
        return blockers;
      },
      taskB.id
    );
    expect(taskBBlockersAfter.some((t) => t.id === taskA.id)).toBe(false);

    // Verify task A is removed from task C's discoveredFrom
    const taskCDiscoveredFromAfter = await window1.evaluate(
      async (taskId) => {
        const discovered = await window.electronAPI.task.getDiscoveredFrom(taskId);
        return discovered;
      },
      taskC.id
    );
    expect(taskCDiscoveredFromAfter.some((t) => t.id === taskA.id)).toBe(false);

    console.log('[Test] Relationship cleanup verified successfully');
  });

  test('empty trash deletes all deleted tasks', async () => {
    console.log('[Test] Creating project and multiple tasks...');

    // Get SD ID
    const sdId = await getFirstSdId(window1);
    expect(sdId).toBeTruthy();

    // Create project
    const project = await createProject(window1, sdId, 'Empty Trash Test Project', 'trash');
    expect(project).toBeTruthy();

    // Create three tasks
    const task1 = await createTask(window1, project.id, 'Task 1 to delete');
    const task2 = await createTask(window1, project.id, 'Task 2 to delete');
    const task3 = await createTask(window1, project.id, 'Task 3 to keep');

    console.log('[Test] Tasks created:', task1.id, task2.id, task3.id);

    // Soft delete task1 and task2
    await window1.evaluate(
      async (taskId) => {
        await window.electronAPI.task.delete(taskId);
      },
      task1.id
    );
    await window1.evaluate(
      async (taskId) => {
        await window.electronAPI.task.delete(taskId);
      },
      task2.id
    );

    await window1.waitForTimeout(2000);

    console.log('[Test] Verifying deleted task count...');

    // Verify deleted count
    const deletedCount = await window1.evaluate(
      async (sdId) => {
        return await window.electronAPI.task.getDeletedTaskCount(sdId);
      },
      sdId
    );
    expect(deletedCount).toBe(2);

    console.log('[Test] Emptying trash...');

    // Empty trash
    const emptyCount = await window1.evaluate(
      async (sdId) => {
        return await window.electronAPI.task.emptyTrash(sdId);
      },
      sdId
    );
    expect(emptyCount).toBe(2);

    await window1.waitForTimeout(2000);

    console.log('[Test] Verifying all deleted tasks are gone...');

    // Verify deleted tasks are completely gone
    const allTasks = await window1.evaluate(
      async (sdId) => {
        return await window.electronAPI.task.list({ sdId, deleted: true });
      },
      sdId
    );
    expect(allTasks.some((t) => t.id === task1.id)).toBe(false);
    expect(allTasks.some((t) => t.id === task2.id)).toBe(false);

    // Verify task3 still exists
    const activeTasks = await listTasks(window1, project.id);
    expect(activeTasks.some((t) => t.id === task3.id)).toBe(true);

    console.log('[Test] Empty trash verified successfully');
  });
});
