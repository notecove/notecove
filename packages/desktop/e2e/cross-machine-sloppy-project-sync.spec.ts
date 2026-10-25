/**
 * Cross-Machine Sloppy Sync E2E Tests - Projects
 *
 * Tests project CRDT sync under unreliable cloud sync conditions using
 * FileSyncSimulator with partialSyncProbability > 0.
 *
 * Projects use a singleton CRDT doc per SD at {SD}/projects/logs/.
 * Validates that project create, rename, delete, and state management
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
  listProjects,
  getProject,
  updateProject,
  deleteProject,
  addProjectState,
  getProjectStates,
  addProjectBoard,
  updateProjectBoard,
  getProjectBoards,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

/**
 * Instance ids name each app's unix socket, so tests running in parallel workers need distinct
 * ones. Same scheme as the `launchInstance` fixture: suffix with the worker index on workers > 0.
 */
function instanceId(name: string): string {
  const parallelIndex = Number(process.env['TEST_PARALLEL_INDEX'] ?? '0');
  return parallelIndex > 0 ? `${name}-w${parallelIndex}` : name;
}

test.describe('cross-machine sloppy sync - projects', () => {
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
    sd1 = await mkdtemp(join(tmpdir(), `notecove-sloppyproj-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-sloppyproj-sd2-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-sloppyproj-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-sloppyproj-u2-${testId}-`));

    console.log('[SloppyProject] Test ID:', testId);
    console.log('[SloppyProject] SD1:', sd1);
    console.log('[SloppyProject] SD2:', sd2);
  }, 120000);

  test.afterEach(async () => {
    console.log('[SloppyProject] Cleaning up...');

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
        console.error(`[SloppyProject] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sd1, { recursive: true, force: true });
      await rm(sd2, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[SloppyProject] Cleanup complete');
    } catch (error) {
      console.error('[SloppyProject] Cleanup failed:', error);
    }
  });

  async function setupSloppyInstances(): Promise<void> {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
    // Without TEST_SD_ID, each instance derives its own SD id from a hash of its own
    // TEST_STORAGE_DIR path (see src/main/index.ts), so sd1 and sd2 — different temp
    // dirs — would never agree on an SD id even once their file contents converge.
    // Share one explicit id so both instances recognize the synced data as the same SD.
    const sharedSdId = 'test-sd-sloppyproj-shared';

    const logger = new SimulatorLogger({ prefix: '[SloppyProject]' });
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
        TEST_SD_ID: sharedSdId,
        INSTANCE_ID: instanceId('sloppyproj-01'),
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
        TEST_SD_ID: sharedSdId,
        INSTANCE_ID: instanceId('sloppyproj-02'),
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
   * TEST: Project creation syncs under sloppy conditions.
   */
  test('should sync project creation with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Sloppy Project', 'SLP');
    console.log('[SloppyProject] Created project:', project.id);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      const found = projects.find((p) => p.id === project.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('Sloppy Project');
    }).toPass({ timeout: 60000 });

    console.log('[SloppyProject] ✅ Project creation synced under sloppy conditions');
  });

  /**
   * TEST: Project rename syncs under sloppy conditions.
   */
  test('should sync project rename with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Old Sloppy Name', 'OSN');

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Rename under sloppy conditions
    const newName = `New Sloppy Name ${Date.now()}`;
    await updateProject(window1, project.id, { name: newName });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const p = await getProject(window2, project.id);
      expect(p).toBeTruthy();
      expect(p!.name).toBe(newName);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyProject] ✅ Project rename synced under sloppy conditions');
  });

  /**
   * TEST: Project deletion syncs under sloppy conditions.
   */
  test('should sync project deletion with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Sloppy Delete Proj', 'SDP');

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Delete under sloppy conditions
    await deleteProject(window1, project.id);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const p = await getProject(window2, project.id);
      expect(!p || p.deleted).toBe(true);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyProject] ✅ Project deletion synced under sloppy conditions');
  });

  /**
   * TEST: Project state additions sync under sloppy conditions.
   */
  test('should sync project state addition with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Sloppy State Proj', 'SSP');

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Add custom state under sloppy conditions
    await addProjectState(window1, project.id, {
      id: 'sloppy-review-' + Date.now().toString(36),
      name: 'Sloppy Review',
      color: '#FF9900',
      isTerminal: false,
    });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const states = await getProjectStates(window2, project.id);
      expect(states.find((s) => s.name === 'Sloppy Review')).toBeTruthy();
    }).toPass({ timeout: 60000 });

    console.log('[SloppyProject] ✅ Project state addition synced under sloppy conditions');
  });

  test('should sync column sort set, changed and cleared with sloppy sync (GH #54)', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Sloppy Sort Proj', 'SSO');

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);
    await expect(async () => {
      const projects = await listProjects(window2, sdId);
      expect(projects.find((p) => p.id === project.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    const flush = async (window: Page) => {
      // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
      await window.waitForTimeout(CRDT_SYNC_BARRIER);
      await simulator.completePendingPartialSyncs();
      await waitForFileSyncBarrier(simulator);
    };
    const column = async (window: Page, boardId: string, index: number) =>
      (await getProjectBoards(window, project.id)).find((b) => b.id === boardId)?.columns[index];

    const prioritySort = JSON.stringify({ criteria: [{ key: 'priority', direction: 'asc' }] });
    const tagSort = JSON.stringify({
      criteria: [
        { key: 'tag', direction: 'desc', tagPrefix: '#pr-', tagMode: 'natural' },
        { key: 'modified', direction: 'desc' },
      ],
    });
    const boardId = 'sloppy-sort-board-' + Date.now().toString(36);
    const cols = [
      { id: 'sort-c1', name: 'Sorted', order: 0, sort: prioritySort },
      { id: 'sort-c2', name: 'Manual', order: 1 },
    ];

    // 1. Board created with a sorted column on instance 1 arrives on instance 2
    await addProjectBoard(window1, project.id, {
      id: boardId,
      name: 'Sort Board',
      boardType: 'custom',
      columns: cols,
    });
    await flush(window1);
    await expect(async () => {
      expect((await column(window2, boardId, 0))?.sort).toBe(prioritySort);
      expect((await column(window2, boardId, 1))?.sort).toBeUndefined();
    }).toPass({ timeout: 60000 });

    // 2. Instance 2 changes the sort of column 1 and sorts column 2; both converge back
    await updateProjectBoard(window2, project.id, boardId, {
      columns: [
        { ...cols[0]!, sort: tagSort },
        { ...cols[1]!, sort: prioritySort },
      ],
    });
    await flush(window2);
    await expect(async () => {
      expect((await column(window1, boardId, 0))?.sort).toBe(tagSort);
      expect((await column(window1, boardId, 1))?.sort).toBe(prioritySort);
    }).toPass({ timeout: 60000 });

    // 3. Instance 1 clears column 1's sort with '' (what the settings dialog sends)
    await updateProjectBoard(window1, project.id, boardId, {
      columns: [
        { ...cols[0]!, sort: '' },
        { ...cols[1]!, sort: prioritySort },
      ],
    });
    await flush(window1);
    await expect(async () => {
      expect((await column(window2, boardId, 0))?.sort).toBeUndefined();
      expect((await column(window2, boardId, 1))?.sort).toBe(prioritySort);
    }).toPass({ timeout: 60000 });

    console.log(
      '[SloppyProject] ✅ Column sort set/changed/cleared synced under sloppy conditions'
    );
  });
});
