/**
 * Cross-Machine Sloppy Sync E2E Tests - Folders
 *
 * Tests folder CRDT sync under unreliable cloud sync conditions using
 * FileSyncSimulator with partialSyncProbability > 0.
 *
 * Validates that folder create, rename, move, and delete operations
 * converge correctly even with partial file writes and delayed sync.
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
  createFolder,
  listFolders,
  renameFolder,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

test.describe('cross-machine sloppy sync - folders', () => {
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
    sd1 = await mkdtemp(join(tmpdir(), `notecove-sloppyfolder-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-sloppyfolder-sd2-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-sloppyfolder-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-sloppyfolder-u2-${testId}-`));

    console.log('[SloppyFolder] Test ID:', testId);
    console.log('[SloppyFolder] SD1:', sd1);
    console.log('[SloppyFolder] SD2:', sd2);
  }, 120000);

  test.afterEach(async () => {
    console.log('[SloppyFolder] Cleaning up...');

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
        console.error(`[SloppyFolder] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sd1, { recursive: true, force: true });
      await rm(sd2, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[SloppyFolder] Cleanup complete');
    } catch (error) {
      console.error('[SloppyFolder] Cleanup failed:', error);
    }
  });

  async function setupSloppyInstances(): Promise<void> {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    const logger = new SimulatorLogger({ prefix: '[SloppyFolder]' });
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
        INSTANCE_ID: 'sloppyfolder-01',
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
        INSTANCE_ID: 'sloppyfolder-02',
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
   * TEST: Folder creation syncs under sloppy conditions.
   */
  test('should sync folder creation with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId1 = await getFirstSdId(window1);
    const sdId2 = await getFirstSdId(window2);
    const folderName = `Sloppy Folder ${Date.now()}`;
    const folder = await createFolder(window1, sdId1, folderName);
    console.log('[SloppyFolder] Created folder:', folder.id);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);

    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const folders = await listFolders(window2, sdId2);
      const found = folders.find((f) => f.id === folder.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe(folderName);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyFolder] ✅ Folder creation synced under sloppy conditions');
  });

  /**
   * TEST: Folder rename syncs under sloppy conditions.
   */
  test('should sync folder rename with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId1 = await getFirstSdId(window1);
    const sdId2 = await getFirstSdId(window2);
    const folder = await createFolder(window1, sdId1, 'Sloppy Original');

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const folders = await listFolders(window2, sdId2);
      expect(folders.find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Rename under sloppy conditions
    const newName = `Sloppy Renamed ${Date.now()}`;
    await renameFolder(window1, sdId1, folder.id, newName);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const folders = await listFolders(window2, sdId2);
      const found = folders.find((f) => f.id === folder.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe(newName);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyFolder] ✅ Folder rename synced under sloppy conditions');
  });

  /**
   * TEST: Nested folder structure syncs under sloppy conditions.
   */
  test('should sync nested folder hierarchy with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId1 = await getFirstSdId(window1);
    const sdId2 = await getFirstSdId(window2);
    const parent = await createFolder(window1, sdId1, 'Sloppy Parent');
    const child = await createFolder(window1, sdId1, 'Sloppy Child', parent.id);
    console.log('[SloppyFolder] Created nested folders:', parent.id, child.id);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const folders = await listFolders(window2, sdId2);
      const parentF = folders.find((f) => f.id === parent.id);
      const childF = folders.find((f) => f.id === child.id);
      expect(parentF).toBeTruthy();
      expect(childF).toBeTruthy();
      expect(parentF!.parentId).toBeNull();
      expect(childF!.parentId).toBe(parent.id);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyFolder] ✅ Nested folder hierarchy synced under sloppy conditions');
  });

  /**
   * TEST: Folder deletion syncs under sloppy conditions.
   */
  test('should sync folder deletion with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId1 = await getFirstSdId(window1);
    const sdId2 = await getFirstSdId(window2);
    const folder = await createFolder(window1, sdId1, 'Sloppy Delete Me');

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Wait for initial sync
    await expect(async () => {
      const folders = await listFolders(window2, sdId2);
      expect(folders.find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Delete under sloppy conditions
    await window1.evaluate(
      async ({ sdId, folderId }) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const api = window as any;
        return api.electronAPI.folder.delete(sdId, folderId);
      },
      { sdId: sdId1, folderId: folder.id }
    );

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const folders = await listFolders(window2, sdId2);
      expect(folders.find((f) => f.id === folder.id)).toBeUndefined();
    }).toPass({ timeout: 60000 });

    console.log('[SloppyFolder] ✅ Folder deletion synced under sloppy conditions');
  });
});
