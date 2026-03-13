/**
 * E2E Tests: Task List Position Sync
 *
 * Tests that task listPosition field syncs across instances.
 * Simpler version focusing just on the listPosition field.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('task list position sync across instances', () => {
  test.setTimeout(300000); // 5 minutes

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  let testId: string;

  test.beforeEach(async () => {
    testId = Date.now().toString();

    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-listpos-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-userdata1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-userdata2-${testId}-`));

    console.log('[List Position Sync Test] Test ID:', testId);
    console.log('[List Position Sync Test] Shared SD:', sharedStorageDir);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Launch both instances
    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: `listpos-${testId}-01`,
      },
      timeout: 120000,
    });

    instance1.on('console', (msg) => {
      console.log('[Instance1]:', msg.text());
    });

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: `listpos-${testId}-02`,
      },
      timeout: 120000,
    });

    instance2.on('console', (msg) => {
      console.log('[Instance2]:', msg.text());
    });

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window1.on('console', (msg) => {
      console.log('[Instance1 Renderer]:', msg.text());
    });

    window2 = await instance2.firstWindow({ timeout: 120000 });
    window2.on('console', (msg) => {
      console.log('[Instance2 Renderer]:', msg.text());
    });

    await waitForEditorReady(window1);
    await waitForEditorReady(window2);

    console.log('[List Position Sync Test] Both instances ready');
  }, 240000);

  test.afterEach(async () => {
    console.log('[List Position Sync Test] Cleaning up...');

    const closeWithTimeout = async (
      instance: ElectronApplication | undefined,
      name: string
    ): Promise<void> => {
      if (!instance) return;
      try {
        await Promise.race([
          instance.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 10000)),
        ]);
        console.log(`[List Position Sync Test] ${name} closed`);
      } catch (err) {
        console.error(`[List Position Sync Test] Failed to close ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'Instance1');
    await closeWithTimeout(instance2, 'Instance2');

    try {
      await rm(sharedStorageDir, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[List Position Sync Test] Cleanup complete');
    } catch (err) {
      console.error('[List Position Sync Test] Cleanup failed:', err);
    }
  });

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

  test('listPosition change syncs across instances', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project
    console.log('[List Position Test] Creating project');
    const project = await createProject(window1, sdId, 'List Position Test', 'lpt');

    // Create task
    console.log('[List Position Test] Creating task');
    const task = await createTask(window1, project.id, 'Test Task');
    console.log(
      '[List Position Test] Task created:',
      task.id,
      'initial listPosition:',
      task.listPosition
    );

    // Wait for task to sync to instance 2
    let task2Initial: Awaited<ReturnType<typeof getTask>> = null;
    await expect(async () => {
      task2Initial = await getTask(window2, task.id);
      expect(task2Initial).not.toBeNull();
    }).toPass({ timeout: 30000 });
    console.log(
      '[List Position Test] Initial task in instance 2:',
      task2Initial?.id,
      'listPosition:',
      task2Initial?.listPosition
    );
    expect(task2Initial).not.toBeNull();

    const initialListPosition = task2Initial!.listPosition;
    console.log('[List Position Test] Initial listPosition in instance 2:', initialListPosition);

    // Change listPosition in instance 1
    const newListPosition = 'a5';
    console.log('[List Position Test] Changing listPosition to:', newListPosition);
    await updateTask(window1, task.id, { listPosition: newListPosition });

    // Wait for listPosition change to sync to instance 2
    await expect(async () => {
      const updatedTask = await getTask(window2, task.id);
      console.log(
        '[List Position Test] listPosition in instance 2:',
        updatedTask?.listPosition,
        '(want:',
        newListPosition,
        ')'
      );
      expect(updatedTask?.listPosition).toBe(newListPosition);
    }).toPass({ timeout: 60000 });
    console.log('[List Position Test] ✅ listPosition change synced correctly');
  });

  test('multiple listPosition changes sync correctly', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project
    console.log('[List Position Test 2] Creating project');
    const project = await createProject(window1, sdId, 'List Position Test 2', 'lpt2');

    // Create two tasks
    console.log('[List Position Test 2] Creating tasks');
    const task1 = await createTask(window1, project.id, 'Task A');
    const task2 = await createTask(window1, project.id, 'Task B');

    // Wait for both tasks to sync to instance 2
    let task1_i2: Awaited<ReturnType<typeof getTask>> = null;
    let task2_i2: Awaited<ReturnType<typeof getTask>> = null;
    await expect(async () => {
      task1_i2 = await getTask(window2, task1.id);
      task2_i2 = await getTask(window2, task2.id);
      expect(task1_i2).not.toBeNull();
      expect(task2_i2).not.toBeNull();
    }).toPass({ timeout: 30000 });
    console.log('[List Position Test 2] Task 1 in instance 2:', task1_i2?.listPosition);
    console.log('[List Position Test 2] Task 2 in instance 2:', task2_i2?.listPosition);
    expect(task1_i2).not.toBeNull();
    expect(task2_i2).not.toBeNull();

    // Change both listPositions
    console.log('[List Position Test 2] Changing listPositions');
    await updateTask(window1, task1.id, { listPosition: 'b0' });
    await updateTask(window1, task2.id, { listPosition: 'a0' });

    // Wait for both listPosition changes to sync to instance 2
    await expect(async () => {
      const task1Updated = await getTask(window2, task1.id);
      const task2Updated = await getTask(window2, task2.id);
      console.log(
        '[List Position Test 2] Task 1:',
        task1Updated?.listPosition,
        'Task 2:',
        task2Updated?.listPosition
      );
      expect(task1Updated?.listPosition).toBe('b0');
      expect(task2Updated?.listPosition).toBe('a0');
    }).toPass({ timeout: 60000 });
    console.log('[List Position Test 2] ✅ Both listPosition changes synced correctly');
  });
});
