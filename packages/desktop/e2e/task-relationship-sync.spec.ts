/**
 * Task Relationship Cross-Instance Sync E2E Tests
 *
 * Tests that blocker, discovered-from, and parent task changes sync
 * between two desktop instances sharing the same SD directory.
 *
 * Measures actual latency to identify sync bottlenecks.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createProject,
  createTask,
  listTasks,
  addBlocker,
  getBlockers,
  removeBlocker,
  addDiscoveredFrom,
  getDiscoveredFrom,
  removeDiscoveredFrom,
  updateTask,
  getTask,
  getParentTask,
} from './cross-machine-sync-helpers';

test.describe.serial('task relationship cross-instance sync', () => {
  test.setTimeout(300000); // 5 minutes

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  let testId: string;

  // Shared state across tests
  let sdId: string;
  let projectId: string;
  let taskAId: string;
  let taskBId: string;
  let taskCId: string;

  test.beforeAll(async () => {
    testId = Date.now().toString();

    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-rel-sync-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-rel-ud1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-rel-ud2-${testId}-`));

    console.log('[RelSync] Test ID:', testId);
    console.log('[RelSync] Shared SD:', sharedStorageDir);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Launch instance 1
    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: `rel-sync-${testId}-01`,
      },
      timeout: 120000,
    });

    // Capture main process logs with timestamps
    instance1.on('console', (msg) => {
      console.log(`[I1 main ${Date.now()}]: ${msg.text()}`);
    });

    // Launch instance 2
    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: `rel-sync-${testId}-02`,
      },
      timeout: 120000,
    });

    instance2.on('console', (msg) => {
      console.log(`[I2 main ${Date.now()}]: ${msg.text()}`);
    });

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window1.on('console', (msg) => {
      console.log(`[I1 renderer ${Date.now()}]: ${msg.text()}`);
    });

    window2 = await instance2.firstWindow({ timeout: 120000 });
    window2.on('console', (msg) => {
      console.log(`[I2 renderer ${Date.now()}]: ${msg.text()}`);
    });

    // Wait for both instances to be ready
    await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window2.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window1.waitForTimeout(3000);
    await window2.waitForTimeout(3000);

    console.log('[RelSync] Both instances ready');

    // Get SD ID
    sdId = await getFirstSdId(window1);
    console.log('[RelSync] SD ID:', sdId);

    // Create project in instance 1
    const project = await createProject(window1, sdId, 'RelSync Test', 'RST');
    projectId = project.id;
    console.log('[RelSync] Created project:', projectId);

    // Wait for project to sync to instance 2
    await window2.waitForTimeout(5000);

    // Create three tasks in instance 1
    const taskA = await createTask(window1, projectId, 'Task A - Target');
    const taskB = await createTask(window1, projectId, 'Task B - Blocker');
    const taskC = await createTask(window1, projectId, 'Task C - Source');
    taskAId = taskA.id;
    taskBId = taskB.id;
    taskCId = taskC.id;
    console.log('[RelSync] Created tasks:', { taskAId, taskBId, taskCId });

    // Wait for tasks to sync to instance 2
    const syncStart = Date.now();
    await expect
      .poll(
        async () => {
          const tasks = await listTasks(window2, projectId);
          return tasks.filter((t) => !t.deleted).length;
        },
        { timeout: 30000, intervals: [500] }
      )
      .toBe(3);

    console.log(`[RelSync] Tasks synced to instance 2 in ${Date.now() - syncStart}ms`);
  });

  test.afterAll(async () => {
    const closeWithTimeout = async (
      instance: ElectronApplication | undefined,
      name: string
    ): Promise<void> => {
      if (!instance) return;
      try {
        await Promise.race([
          instance.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
        ]);
      } catch (err) {
        console.error(`[RelSync] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sharedStorageDir, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
    } catch (error) {
      console.error('[RelSync] Cleanup failed:', error);
    }
  });

  test('blocker added in instance 1 syncs to instance 2', async () => {
    console.log(`[RelSync] Adding blocker: task ${taskBId} blocks task ${taskAId}`);
    const addStart = Date.now();

    // Add blocker in instance 1
    await addBlocker(window1, taskAId, taskBId);
    console.log(`[RelSync] addBlocker IPC completed in ${Date.now() - addStart}ms`);

    // Verify instance 1 sees the blocker immediately
    const blockers1 = await getBlockers(window1, taskAId);
    expect(blockers1.length).toBe(1);
    expect(blockers1[0]!.id).toBe(taskBId);
    console.log(`[RelSync] Instance 1 has blocker (${Date.now() - addStart}ms)`);

    // Poll instance 2 for the blocker with tight timing
    const pollStart = Date.now();
    let pollCount = 0;
    let syncedAt: number | null = null;

    await expect
      .poll(
        async () => {
          pollCount++;
          const blockers = await getBlockers(window2, taskAId);
          if (blockers.length > 0 && !syncedAt) {
            syncedAt = Date.now();
            console.log(
              `[RelSync] Instance 2 received blocker after ${syncedAt - addStart}ms total, ` +
                `${syncedAt - pollStart}ms polling, ${pollCount} polls`
            );
          }
          return blockers.length;
        },
        {
          timeout: 15000,
          intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000],
          message: 'Blocker should sync to instance 2',
        }
      )
      .toBe(1);

    const totalTime = (syncedAt ?? Date.now()) - addStart;
    console.log(`[RelSync] BLOCKER SYNC LATENCY: ${totalTime}ms`);

    // Verify the correct blocker
    const blockers2 = await getBlockers(window2, taskAId);
    expect(blockers2[0]!.id).toBe(taskBId);
  });

  test('discovered-from added in instance 1 syncs to instance 2', async () => {
    console.log(`[RelSync] Adding discovered-from: task ${taskAId} discovered from ${taskCId}`);
    const addStart = Date.now();

    // Add discovered-from in instance 1
    await addDiscoveredFrom(window1, taskAId, taskCId);
    console.log(`[RelSync] addDiscoveredFrom IPC completed in ${Date.now() - addStart}ms`);

    // Verify instance 1 sees it
    const df1 = await getDiscoveredFrom(window1, taskAId);
    expect(df1.length).toBe(1);
    expect(df1[0]!.id).toBe(taskCId);

    // Poll instance 2
    const pollStart = Date.now();
    let syncedAt: number | null = null;

    await expect
      .poll(
        async () => {
          const df = await getDiscoveredFrom(window2, taskAId);
          if (df.length > 0 && !syncedAt) {
            syncedAt = Date.now();
            console.log(
              `[RelSync] Instance 2 received discovered-from after ${syncedAt - addStart}ms`
            );
          }
          return df.length;
        },
        {
          timeout: 15000,
          intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000],
          message: 'Discovered-from should sync to instance 2',
        }
      )
      .toBe(1);

    const totalTime = (syncedAt ?? Date.now()) - addStart;
    console.log(`[RelSync] DISCOVERED-FROM SYNC LATENCY: ${totalTime}ms`);
  });

  test('parent task set in instance 1 syncs to instance 2', async () => {
    console.log(`[RelSync] Setting parent of ${taskCId} to ${taskAId}`);
    const addStart = Date.now();

    // Set parent in instance 1
    await updateTask(window1, taskCId, { parentTaskId: taskAId });
    console.log(`[RelSync] updateTask (parentTaskId) IPC completed in ${Date.now() - addStart}ms`);

    // Verify instance 1 sees parent
    const parent1 = await getParentTask(window1, taskCId);
    expect(parent1).not.toBeNull();
    expect(parent1!.id).toBe(taskAId);

    // Poll instance 2
    const pollStart = Date.now();
    let syncedAt: number | null = null;

    await expect
      .poll(
        async () => {
          const parent = await getParentTask(window2, taskCId);
          if (parent && !syncedAt) {
            syncedAt = Date.now();
            console.log(`[RelSync] Instance 2 received parent task after ${syncedAt - addStart}ms`);
          }
          return parent?.id ?? null;
        },
        {
          timeout: 15000,
          intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000],
          message: 'Parent task should sync to instance 2',
        }
      )
      .toBe(taskAId);

    const totalTime = (syncedAt ?? Date.now()) - addStart;
    console.log(`[RelSync] PARENT TASK SYNC LATENCY: ${totalTime}ms`);
  });

  test('blocker added in instance 2 syncs back to instance 1', async () => {
    console.log(`[RelSync] Adding blocker in instance 2: task ${taskCId} blocks task ${taskBId}`);
    const addStart = Date.now();

    // Add blocker in instance 2
    await addBlocker(window2, taskBId, taskCId);
    console.log(`[RelSync] addBlocker IPC completed in ${Date.now() - addStart}ms`);

    // Poll instance 1
    let syncedAt: number | null = null;

    await expect
      .poll(
        async () => {
          const blockers = await getBlockers(window1, taskBId);
          if (blockers.length > 0 && !syncedAt) {
            syncedAt = Date.now();
            console.log(`[RelSync] Instance 1 received blocker after ${syncedAt - addStart}ms`);
          }
          return blockers.length;
        },
        {
          timeout: 15000,
          intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000],
          message: 'Blocker should sync from instance 2 to instance 1',
        }
      )
      .toBe(1);

    const totalTime = (syncedAt ?? Date.now()) - addStart;
    console.log(`[RelSync] REVERSE BLOCKER SYNC LATENCY: ${totalTime}ms`);
  });

  test('clearing parent task syncs to instance 2', async () => {
    // First verify the parent is set from previous test
    const parentBefore = await getParentTask(window2, taskCId);
    expect(parentBefore).not.toBeNull();
    console.log(`[RelSync] Parent before clear: ${parentBefore?.id}`);

    const clearStart = Date.now();

    // Clear parent in instance 1
    await updateTask(window1, taskCId, { parentTaskId: null });
    console.log(`[RelSync] Cleared parent task in instance 1 in ${Date.now() - clearStart}ms`);

    // Verify instance 1 sees null
    const parent1 = await getParentTask(window1, taskCId);
    expect(parent1).toBeNull();

    // Poll instance 2 for null parent
    let syncedAt: number | null = null;

    await expect
      .poll(
        async () => {
          const parent = await getParentTask(window2, taskCId);
          if (!parent && !syncedAt) {
            syncedAt = Date.now();
            console.log(
              `[RelSync] Instance 2 received cleared parent after ${syncedAt - clearStart}ms`
            );
          }
          return parent;
        },
        {
          timeout: 15000,
          intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000],
          message: 'Cleared parent should sync to instance 2',
        }
      )
      .toBeNull();

    const totalTime = (syncedAt ?? Date.now()) - clearStart;
    console.log(`[RelSync] CLEAR PARENT SYNC LATENCY: ${totalTime}ms`);
  });

  test('remove blocker on A → B blocker removed', async () => {
    // taskB already blocks taskA from earlier test
    const blockersBefore = await getBlockers(window1, taskAId);
    expect(blockersBefore.length).toBeGreaterThan(0);
    console.log(`[RelSync] Blockers before remove: ${blockersBefore.length}`);

    const removeStart = Date.now();
    await removeBlocker(window1, taskAId, taskBId);

    // Verify instance 1 sees no blocker
    const blockers1 = await getBlockers(window1, taskAId);
    expect(blockers1.find((b) => b.id === taskBId)).toBeUndefined();

    // Poll instance 2
    let syncedAt: number | null = null;

    await expect
      .poll(
        async () => {
          const blockers = await getBlockers(window2, taskAId);
          const found = blockers.find((b) => b.id === taskBId);
          if (!found && !syncedAt) {
            syncedAt = Date.now();
            console.log(
              `[RelSync] Instance 2 received blocker removal after ${syncedAt - removeStart}ms`
            );
          }
          return found;
        },
        {
          timeout: 15000,
          intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000],
          message: 'Blocker removal should sync to instance 2',
        }
      )
      .toBeUndefined();

    const totalTime = (syncedAt ?? Date.now()) - removeStart;
    console.log(`[RelSync] REMOVE BLOCKER SYNC LATENCY: ${totalTime}ms`);
  });

  test('remove discovered-from on A → B relationship removed', async () => {
    // taskA has discovered-from taskC from earlier test
    const dfBefore = await getDiscoveredFrom(window1, taskAId);
    expect(dfBefore.length).toBeGreaterThan(0);
    console.log(`[RelSync] DiscoveredFrom before remove: ${dfBefore.length}`);

    const removeStart = Date.now();
    await removeDiscoveredFrom(window1, taskAId, taskCId);

    // Verify instance 1 sees no relationship
    const df1 = await getDiscoveredFrom(window1, taskAId);
    expect(df1.find((d) => d.id === taskCId)).toBeUndefined();

    // Poll instance 2
    let syncedAt: number | null = null;

    await expect
      .poll(
        async () => {
          const df = await getDiscoveredFrom(window2, taskAId);
          const found = df.find((d) => d.id === taskCId);
          if (!found && !syncedAt) {
            syncedAt = Date.now();
            console.log(
              `[RelSync] Instance 2 received discovered-from removal after ${syncedAt - removeStart}ms`
            );
          }
          return found;
        },
        {
          timeout: 15000,
          intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000],
          message: 'Discovered-from removal should sync to instance 2',
        }
      )
      .toBeUndefined();

    const totalTime = (syncedAt ?? Date.now()) - removeStart;
    console.log(`[RelSync] REMOVE DISCOVERED-FROM SYNC LATENCY: ${totalTime}ms`);
  });
});
