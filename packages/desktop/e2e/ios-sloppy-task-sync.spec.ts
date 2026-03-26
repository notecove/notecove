/**
 * iOS <-> Desktop Sloppy Task Sync E2E Tests
 *
 * Tests that task CRDT files written by the iOS simulator sync correctly
 * to the desktop under unreliable cloud conditions (partial writes, delays).
 *
 * Pattern:
 *   - iosDir: where ios-simulator writes CRDT files (simulates iOS device storage)
 *   - desktopDir: desktop's storage directory
 *   - FileSyncSimulator(iosDir, desktopDir): simulates sloppy cloud sync between them
 *
 * Covers: create, title update, state change, priority change, type change,
 *         and soft-delete — all task fields — under sloppy conditions.
 */

import { test, expect, electron } from './fixtures';
import type { ElectronApplication, Page } from './fixtures';
import { resolve } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { FileSyncSimulator, SimulatorLogger } from './utils/sync-simulator';
import { getFirstWindow, waitForFileSyncBarrier } from './cross-machine-sync-helpers';
import { getFirstSdId, createProject, listTasks, getTask } from './cross-machine-sync-helpers';
import {
  createTaskDoc,
  writeTaskCRDTLog,
  writeActivityLogEntry,
  simulateIOSSoftDeleteTask,
} from './utils/ios-simulator';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

test.setTimeout(180000);

test.describe('iOS <-> Desktop sloppy task sync', () => {
  let desktopInstance: ElectronApplication;
  let window: Page;
  let iosDir: string;
  let desktopDir: string;
  let userDataDir: string;
  let simulator: FileSyncSimulator;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    iosDir = await mkdtemp(join(tmpdir(), `nc-ios-sloppy-ios-${testId}-`));
    desktopDir = await mkdtemp(join(tmpdir(), `nc-ios-sloppy-desk-${testId}-`));
    userDataDir = await mkdtemp(join(tmpdir(), `nc-ios-sloppy-usr-${testId}-`));

    console.log('[iOSSloppy] iosDir:', iosDir);
    console.log('[iOSSloppy] desktopDir:', desktopDir);
  });

  test.afterEach(async () => {
    console.log('[iOSSloppy] Cleaning up...');

    if (simulator) {
      await simulator.stop();
    }

    if (desktopInstance) {
      try {
        await Promise.race([
          desktopInstance.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
        ]);
      } catch (err) {
        console.error('[iOSSloppy] Error closing desktop:', err);
      }
    }

    try {
      await rm(iosDir, { recursive: true, force: true });
      await rm(desktopDir, { recursive: true, force: true });
      await rm(userDataDir, { recursive: true, force: true });
      console.log('[iOSSloppy] Cleanup complete');
    } catch (error) {
      console.error('[iOSSloppy] Cleanup failed:', error);
    }
  });

  /**
   * Launch the desktop instance with sloppy sync between iosDir and desktopDir.
   * Returns the sdId from the desktop after initialization.
   */
  async function setupSloppyIOS(): Promise<string> {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    const logger = new SimulatorLogger({ prefix: '[iOSSloppy]' });
    simulator = new FileSyncSimulator(iosDir, desktopDir, {
      syncDelayRange: [1500, 3000],
      partialSyncProbability: 0.4,
      partialSyncRatio: [0.3, 0.7],
      logger,
    });
    await simulator.start();

    desktopInstance = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        E2E_HEADLESS: '1',
        E2E_SUPPRESS_STARTUP_TIPS: '1',
        TEST_STORAGE_DIR: desktopDir,
        INSTANCE_ID: 'ios-sloppy-desktop',
      },
      timeout: 60000,
    });
    desktopInstance.on('console', (msg) => console.log('[Desktop]:', msg.text()));

    window = await getFirstWindow(desktopInstance);
    await waitForEditorReady(window, { timeout: 20000 });

    // Wait for file watcher to settle
    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window.waitForTimeout(CRDT_SYNC_BARRIER);

    return getFirstSdId(window);
  }

  /**
   * TEST: Task created on iOS under sloppy conditions syncs to desktop.
   * Covers all task fields: title, state, priority, type.
   */
  test('iOS task creation with all fields syncs under sloppy conditions', async () => {
    const sdId = await setupSloppyIOS();

    const project = await createProject(window, sdId, 'iOS Sloppy Create Project', 'ISC');
    // No observable signal for project flush; wait for debounce
    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    const taskId = 'ios-sloppy-create-' + Date.now().toString(36);

    // iOS creates a task with all fields populated, writing to iosDir
    const doc = createTaskDoc(taskId, {
      title: 'Full Fields iOS Sloppy Task',
      sdId,
      projectId: project.id,
      stateId: 'doing',
      priority: 4,
      typeId: 'feature',
    });

    await writeTaskCRDTLog(iosDir, taskId, doc, 1);
    await writeActivityLogEntry(iosDir, 'task', taskId, 1);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      expect(found).toBeTruthy();
      expect(found!.title).toBe('Full Fields iOS Sloppy Task');
    }).toPass({ timeout: 60000 });

    // Verify all fields made it through
    const task = await getTask(window, taskId);
    expect(task).toBeTruthy();
    expect(task!.stateId).toBe('doing');
    expect(task!.priority).toBe(4);
    expect(task!.typeId).toBe('feature');

    console.log('[iOSSloppy] ✅ iOS task creation with all fields synced under sloppy conditions');
  });

  /**
   * TEST: Task title update on iOS syncs under sloppy conditions.
   */
  test('iOS task title update syncs under sloppy conditions', async () => {
    const sdId = await setupSloppyIOS();

    const project = await createProject(window, sdId, 'iOS Sloppy Title Project', 'IST');
    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    const taskId = 'ios-sloppy-title-' + Date.now().toString(36);

    const doc = createTaskDoc(taskId, {
      title: 'Original Title',
      sdId,
      projectId: project.id,
    });

    await writeTaskCRDTLog(iosDir, taskId, doc, 1);
    await writeActivityLogEntry(iosDir, 'task', taskId, 1);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial task to appear
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // iOS updates the title under sloppy conditions
    const metadata = doc.getMap('metadata');
    metadata.set('title', 'Updated Sloppy Title');
    metadata.set('modified', Date.now());

    await writeTaskCRDTLog(iosDir, taskId, doc, 2);
    await writeActivityLogEntry(iosDir, 'task', taskId, 2);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const t = await getTask(window, taskId);
      expect(t).toBeTruthy();
      expect(t!.title).toBe('Updated Sloppy Title');
    }).toPass({ timeout: 60000 });

    console.log('[iOSSloppy] ✅ iOS title update synced under sloppy conditions');
  });

  /**
   * TEST: Task state and priority changes on iOS sync under sloppy conditions.
   */
  test('iOS task state and priority changes sync under sloppy conditions', async () => {
    const sdId = await setupSloppyIOS();

    const project = await createProject(window, sdId, 'iOS Sloppy State Project', 'ISS');
    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    const taskId = 'ios-sloppy-state-' + Date.now().toString(36);

    const doc = createTaskDoc(taskId, {
      title: 'State Priority Task',
      sdId,
      projectId: project.id,
      stateId: 'todo',
      priority: 2,
    });

    await writeTaskCRDTLog(iosDir, taskId, doc, 1);
    await writeActivityLogEntry(iosDir, 'task', taskId, 1);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // iOS changes state (Kanban DnD) and priority
    const metadata = doc.getMap('metadata');
    metadata.set('stateId', 'done');
    metadata.set('priority', 4);
    metadata.set('modified', Date.now());

    await writeTaskCRDTLog(iosDir, taskId, doc, 2);
    await writeActivityLogEntry(iosDir, 'task', taskId, 2);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const t = await getTask(window, taskId);
      expect(t).toBeTruthy();
      expect(t!.stateId).toBe('done');
      expect(t!.priority).toBe(4);
    }).toPass({ timeout: 60000 });

    console.log('[iOSSloppy] ✅ iOS state/priority changes synced under sloppy conditions');
  });

  /**
   * TEST: Task type change on iOS syncs under sloppy conditions.
   */
  test('iOS task type change syncs under sloppy conditions', async () => {
    const sdId = await setupSloppyIOS();

    const project = await createProject(window, sdId, 'iOS Sloppy Type Project', 'ITY');
    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    const taskId = 'ios-sloppy-type-' + Date.now().toString(36);

    const doc = createTaskDoc(taskId, {
      title: 'Type Change Task',
      sdId,
      projectId: project.id,
      typeId: 'bug',
    });

    await writeTaskCRDTLog(iosDir, taskId, doc, 1);
    await writeActivityLogEntry(iosDir, 'task', taskId, 1);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      expect(found).toBeTruthy();
      expect(found!.typeId).toBe('bug');
    }).toPass({ timeout: 60000 });

    // iOS changes type from bug to feature
    const metadata = doc.getMap('metadata');
    metadata.set('typeId', 'feature');
    metadata.set('modified', Date.now());

    await writeTaskCRDTLog(iosDir, taskId, doc, 2);
    await writeActivityLogEntry(iosDir, 'task', taskId, 2);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const t = await getTask(window, taskId);
      expect(t).toBeTruthy();
      expect(t!.typeId).toBe('feature');
    }).toPass({ timeout: 60000 });

    console.log('[iOSSloppy] ✅ iOS task type change synced under sloppy conditions');
  });

  /**
   * TEST: Task soft-delete on iOS syncs under sloppy conditions.
   */
  test('iOS task soft-delete syncs under sloppy conditions', async () => {
    const sdId = await setupSloppyIOS();

    const project = await createProject(window, sdId, 'iOS Sloppy Delete Project', 'ISD');
    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    const taskId = 'ios-sloppy-del-' + Date.now().toString(36);

    const doc = createTaskDoc(taskId, {
      title: 'To Be Deleted (Sloppy)',
      sdId,
      projectId: project.id,
    });

    await writeTaskCRDTLog(iosDir, taskId, doc, 1);
    await writeActivityLogEntry(iosDir, 'task', taskId, 1);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      expect(tasks.find((t) => t.id === taskId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // iOS soft-deletes the task under sloppy conditions
    await simulateIOSSoftDeleteTask(iosDir, taskId, doc, 2);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      if (found) {
        expect(found.deleted).toBe(true);
      }
    }).toPass({ timeout: 60000 });

    console.log('[iOSSloppy] ✅ iOS task soft-delete synced under sloppy conditions');
  });
});
