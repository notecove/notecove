/**
 * Cross-Machine Sloppy Sync E2E Tests - Tasks
 *
 * Tests task CRDT sync under unreliable cloud sync conditions using
 * FileSyncSimulator with partialSyncProbability > 0.
 *
 * Validates that task create, update (title, state, priority), and delete
 * operations converge correctly even with partial file writes and delayed sync.
 */

import { test, expect, electron } from './fixtures';
import type { ElectronApplication, Page } from './fixtures';
import { resolve } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { getFirstWindow, waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import {
  getFirstSdId,
  createProject,
  createTask,
  listTasks,
  getTask,
  updateTask,
  deleteTask,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

test.describe('cross-machine sloppy sync - tasks', () => {
  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sd1: string;
  let sd2: string;
  let userDataDir1: string;
  let userDataDir2: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sd1 = await mkdtemp(join(tmpdir(), `notecove-sloppytask-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-sloppytask-sd2-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-sloppytask-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-sloppytask-u2-${testId}-`));

    console.log('[SloppyTask] Test ID:', testId);
    console.log('[SloppyTask] SD1:', sd1);
    console.log('[SloppyTask] SD2:', sd2);
  }, 120000);

  test.afterEach(async () => {
    console.log('[SloppyTask] Cleaning up...');

    if (simulator) {
      await simulator.stop();
    }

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
        console.error(`[SloppyTask] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sd1, { recursive: true, force: true });
      await rm(sd2, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[SloppyTask] Cleanup complete');
    } catch (error) {
      console.error('[SloppyTask] Cleanup failed:', error);
    }
  });

  async function setupSloppyInstances(): Promise<void> {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    const logger = new SimulatorLogger({ prefix: '[SloppyTask]' });
    simulator = new FileSyncSimulator(sd1, sd2, {
      syncDelayRange: [1500, 3000],
      partialSyncProbability: 0.4,
      partialSyncRatio: [0.3, 0.7],
      logger,
    });
    await simulator.start();

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        TEST_STORAGE_DIR: sd1,
        INSTANCE_ID: 'sloppytask-01',
      },
      timeout: 60000,
    });
    instance1.on('console', (msg) => console.log('[I1]:', msg.text()));

    window1 = await getFirstWindow(instance1);
    await waitForEditorReady(window1, { timeout: 20000 });

    await waitForFileSyncBarrier(simulator);

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        TEST_STORAGE_DIR: sd2,
        INSTANCE_ID: 'sloppytask-02',
      },
      timeout: 60000,
    });
    instance2.on('console', (msg) => console.log('[I2]:', msg.text()));

    window2 = await getFirstWindow(instance2);
    await waitForEditorReady(window2, { timeout: 20000 });

    // File watcher initialization — no observable signal
    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window2.waitForTimeout(CRDT_SYNC_BARRIER);
  }

  /**
   * TEST: Task creation syncs under sloppy conditions.
   * Creates a project + task on instance 1, verifies both appear on instance 2.
   */
  test('should sync task creation with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Sloppy Task Project', 'STP');
    const task = await createTask(window1, project.id, 'Sloppy Test Task');
    console.log('[SloppyTask] Created project:', project.id, 'task:', task.id);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      const found = tasks.find((t) => t.id === task.id);
      expect(found).toBeTruthy();
      expect(found!.title).toBe('Sloppy Test Task');
    }).toPass({ timeout: 60000 });

    console.log('[SloppyTask] ✅ Task creation synced under sloppy conditions');
  });

  /**
   * TEST: Task title update syncs under sloppy conditions.
   */
  test('should sync task title update with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Title Sloppy', 'TLS');
    const task = await createTask(window1, project.id, 'Old Sloppy Title');

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Update title under sloppy conditions
    const newTitle = `New Sloppy Title ${Date.now()}`;
    await updateTask(window1, task.id, { title: newTitle });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const t = await getTask(window2, task.id);
      expect(t).toBeTruthy();
      expect(t!.title).toBe(newTitle);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyTask] ✅ Task title update synced under sloppy conditions');
  });

  /**
   * TEST: Task state and priority updates sync under sloppy conditions.
   */
  test('should sync task state and priority with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'State Sloppy', 'SLS');
    const task = await createTask(window1, project.id, 'State Priority Task');

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Update state and priority under sloppy conditions
    await updateTask(window1, task.id, { stateId: 'doing', priority: 4 });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const t = await getTask(window2, task.id);
      expect(t).toBeTruthy();
      expect(t!.stateId).toBe('doing');
      expect(t!.priority).toBe(4);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyTask] ✅ Task state/priority synced under sloppy conditions');
  });

  /**
   * TEST: Task deletion syncs under sloppy conditions.
   */
  test('should sync task deletion with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Delete Sloppy', 'DLS');
    const task = await createTask(window1, project.id, 'Sloppy Delete Task');

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Delete under sloppy conditions
    await deleteTask(window1, task.id);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      const found = tasks.find((t) => t.id === task.id);
      expect(!found || found.deleted).toBe(true);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyTask] ✅ Task deletion synced under sloppy conditions');
  });
});
