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

    await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window2.waitForSelector('.ProseMirror', { timeout: 30000 });

    await window1.waitForTimeout(3000);
    await window2.waitForTimeout(3000);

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
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Create task
    console.log('[List Position Test] Creating task');
    const task = await createTask(window1, project.id, 'Test Task');
    console.log(
      '[List Position Test] Task created:',
      task.id,
      'initial listPosition:',
      task.listPosition
    );

    // Wait for initial sync
    await window1.waitForTimeout(10000);
    await window2.waitForTimeout(10000);

    // Verify task exists in instance 2
    const task2Initial = await getTask(window2, task.id);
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

    // Poll for update in instance 2
    let syncedCorrectly = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      await window1.waitForTimeout(5000);
      await window2.waitForTimeout(5000);

      const updatedTask = await getTask(window2, task.id);
      console.log(
        `[List Position Test] Attempt ${attempt + 1}: listPosition in instance 2:`,
        updatedTask?.listPosition,
        '(want:',
        newListPosition,
        ')'
      );

      if (updatedTask?.listPosition === newListPosition) {
        syncedCorrectly = true;
        break;
      }
    }

    expect(syncedCorrectly).toBe(true);
    console.log('[List Position Test] ✅ listPosition change synced correctly');
  });

  test('multiple listPosition changes sync correctly', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project
    console.log('[List Position Test 2] Creating project');
    const project = await createProject(window1, sdId, 'List Position Test 2', 'lpt2');
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Create two tasks
    console.log('[List Position Test 2] Creating tasks');
    const task1 = await createTask(window1, project.id, 'Task A');
    const task2 = await createTask(window1, project.id, 'Task B');

    // Wait for sync
    await window1.waitForTimeout(10000);
    await window2.waitForTimeout(10000);

    // Verify both tasks exist in instance 2
    const task1_i2 = await getTask(window2, task1.id);
    const task2_i2 = await getTask(window2, task2.id);
    console.log('[List Position Test 2] Task 1 in instance 2:', task1_i2?.listPosition);
    console.log('[List Position Test 2] Task 2 in instance 2:', task2_i2?.listPosition);
    expect(task1_i2).not.toBeNull();
    expect(task2_i2).not.toBeNull();

    // Change both listPositions
    console.log('[List Position Test 2] Changing listPositions');
    await updateTask(window1, task1.id, { listPosition: 'b0' });
    await updateTask(window1, task2.id, { listPosition: 'a0' });

    // Poll for updates
    let task1Synced = false;
    let task2Synced = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      await window1.waitForTimeout(5000);
      await window2.waitForTimeout(5000);

      const task1Updated = await getTask(window2, task1.id);
      const task2Updated = await getTask(window2, task2.id);
      console.log(
        `[List Position Test 2] Attempt ${attempt + 1}: Task 1:`,
        task1Updated?.listPosition,
        'Task 2:',
        task2Updated?.listPosition
      );

      if (task1Updated?.listPosition === 'b0') task1Synced = true;
      if (task2Updated?.listPosition === 'a0') task2Synced = true;

      if (task1Synced && task2Synced) break;
    }

    expect(task1Synced).toBe(true);
    expect(task2Synced).toBe(true);
    console.log('[List Position Test 2] ✅ Both listPosition changes synced correctly');
  });
});
