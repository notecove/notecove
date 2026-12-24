/**
 * Cross-Machine Sloppy Sync E2E Tests - Smart Folders
 *
 * Tests smart folder (virtual folder) CRDT sync under unreliable cloud sync
 * conditions using FileSyncSimulator with partialSyncProbability > 0.
 *
 * Smart folders use a singleton CRDT doc per SD at {SD}/virtual-folders/logs/.
 * Validates that smart folder create, rename, filter update, and delete
 * operations converge correctly even with partial file writes and delayed sync.
 *
 * NOTE: Smart folder CRDT embeds the sdId from the creating instance. The SQL
 * cache uses this CRDT sdId (consistent with regular folders). Tests query
 * instance 2 with instance 1's sdId since that's what the CRDT contains.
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
  createSmartFolder,
  listSmartFolders,
  getSmartFolder,
  updateSmartFolder,
  deleteSmartFolder,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

test.describe('cross-machine sloppy sync - smart folders', () => {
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
    sd1 = await mkdtemp(join(tmpdir(), `notecove-sloppysf-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-sloppysf-sd2-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-sloppysf-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-sloppysf-u2-${testId}-`));

    console.log('[SloppySF] Test ID:', testId);
    console.log('[SloppySF] SD1:', sd1);
    console.log('[SloppySF] SD2:', sd2);
  }, 120000);

  test.afterEach(async () => {
    console.log('[SloppySF] Cleaning up...');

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
        console.error(`[SloppySF] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sd1, { recursive: true, force: true });
      await rm(sd2, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[SloppySF] Cleanup complete');
    } catch (error) {
      console.error('[SloppySF] Cleanup failed:', error);
    }
  });

  async function setupSloppyInstances(): Promise<void> {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    const logger = new SimulatorLogger({ prefix: '[SloppySF]' });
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
        INSTANCE_ID: 'sloppysf-01',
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
        INSTANCE_ID: 'sloppysf-02',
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
   * TEST: Smart folder creation syncs under sloppy conditions.
   */
  test('should sync smart folder creation with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const sfName = `Sloppy SF ${Date.now()}`;
    const sf = await createSmartFolder(
      window1,
      sdId,
      sfName,
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );
    console.log('[SloppySF] Created smart folder:', sf.id);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Smart folder CRDT embeds the creating instance's sdId, so SQL cache on
    // instance 2 stores it under instance 1's sdId (same as regular folders).
    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      const found = list.find((f) => f.id === sf.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe(sfName);
    }).toPass({ timeout: 60000 });

    console.log('[SloppySF] ✅ Smart folder creation synced under sloppy conditions');
  });

  /**
   * TEST: Smart folder rename syncs under sloppy conditions.
   */
  test('should sync smart folder rename with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Old Sloppy SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Rename under sloppy conditions
    const newName = `Renamed Sloppy SF ${Date.now()}`;
    await updateSmartFolder(window1, sf.id, sdId, { name: newName });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      const found = list.find((f) => f.id === sf.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe(newName);
    }).toPass({ timeout: 60000 });

    console.log('[SloppySF] ✅ Smart folder rename synced under sloppy conditions');
  });

  /**
   * TEST: Smart folder filter update syncs under sloppy conditions.
   */
  test('should sync smart folder filter update with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Filter Sloppy SF',
      'tag',
      { tags: ['work'] },
      { field: 'modified', direction: 'desc' }
    );

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Update filter under sloppy conditions
    await updateSmartFolder(window1, sf.id, sdId, { filter: { tags: ['personal', 'urgent'] } });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const item = await getSmartFolder(window2, sf.id);
      expect(item).toBeTruthy();
      const filter = JSON.parse(item!.filterJson);
      expect(filter.tags).toContain('personal');
      expect(filter.tags).toContain('urgent');
    }).toPass({ timeout: 60000 });

    console.log('[SloppySF] ✅ Smart folder filter update synced under sloppy conditions');
  });

  /**
   * TEST: Smart folder deletion syncs under sloppy conditions.
   */
  test('should sync smart folder deletion with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Sloppy Delete SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Delete under sloppy conditions
    await deleteSmartFolder(window1, sf.id, sdId);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      const found = list.find((f) => f.id === sf.id);
      expect(!found || found.deleted).toBe(true);
    }).toPass({ timeout: 60000 });

    console.log('[SloppySF] ✅ Smart folder deletion synced under sloppy conditions');
  });
});
