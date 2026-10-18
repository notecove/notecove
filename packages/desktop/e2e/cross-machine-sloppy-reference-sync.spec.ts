/**
 * Cross-Machine Sloppy Sync E2E Tests - References
 *
 * Tests reference CRDT sync under unreliable cloud sync conditions using
 * FileSyncSimulator with partialSyncProbability > 0.
 *
 * References use per-item sharded CRDTs at {SD}/references/{a}/{b}/{id}/logs/.
 * Validates that create, update, and delete operations converge correctly
 * even with partial file writes and delayed sync.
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
  createReference,
  getReference,
  listReferences,
  updateReference,
  deleteReference,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

function generateReferenceId(): string {
  return 'ref' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

test.describe('cross-machine sloppy sync - references', () => {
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
    sd1 = await mkdtemp(join(tmpdir(), `notecove-sloppyref-sd1-${testId}-`));
    sd2 = await mkdtemp(join(tmpdir(), `notecove-sloppyref-sd2-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-sloppyref-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-sloppyref-u2-${testId}-`));

    console.log('[SloppyRef] Test ID:', testId);
  }, 120000);

  test.afterEach(async () => {
    console.log('[SloppyRef] Cleaning up...');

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
        console.error(`[SloppyRef] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sd1, { recursive: true, force: true });
      await rm(sd2, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[SloppyRef] Cleanup complete');
    } catch (error) {
      console.error('[SloppyRef] Cleanup failed:', error);
    }
  });

  async function setupSloppyInstances(): Promise<void> {
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    const logger = new SimulatorLogger({ prefix: '[SloppyRef]' });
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
        INSTANCE_ID: 'sloppyref-01',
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
        INSTANCE_ID: 'sloppyref-02',
      },
      timeout: 60000,
    });
    instance2.on('console', (msg) => console.log('[I2]:', msg.text()));

    window2 = await getFirstWindow(instance2);
    await waitForEditorReady(window2, { timeout: 20000 });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    // eslint-disable-next-line playwright/no-wait-for-timeout -- cross-instance file watcher poll; no observable signal
    await window2.waitForTimeout(CRDT_SYNC_BARRIER);
  }

  test('should sync reference creation with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const refId = generateReferenceId();

    await createReference(window1, refId, {
      sdId,
      citekey: `sloppycreate${Date.now()}`,
      title: 'Sloppy Create Reference',
      authors: ['Sloppy Author'],
      year: 2024,
      type: 'article',
    });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const ref = await getReference(window2, refId);
      expect(ref).toBeTruthy();
      expect(ref!.title).toBe('Sloppy Create Reference');
    }).toPass({ timeout: 60000 });

    console.log('[SloppyRef] ✅ Reference creation synced under sloppy conditions');
  });

  test('should sync reference title update with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const refId = generateReferenceId();

    await createReference(window1, refId, {
      sdId,
      citekey: `sloppyupd${Date.now()}`,
      title: 'Old Sloppy Title',
      type: 'book',
    });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      expect(await getReference(window2, refId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    const newTitle = `New Sloppy Title ${Date.now()}`;
    await updateReference(window1, sdId, refId, { title: newTitle });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const ref = await getReference(window2, refId);
      expect(ref!.title).toBe(newTitle);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyRef] ✅ Reference title update synced under sloppy conditions');
  });

  test('should sync multi-field update with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const refId = generateReferenceId();

    await createReference(window1, refId, {
      sdId,
      citekey: `sloppymulti${Date.now()}`,
      title: 'Multi-Field Update',
      type: 'article',
    });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      expect(await getReference(window2, refId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await updateReference(window1, sdId, refId, {
      journal: 'Nature',
      doi: '10.1038/s41586-024-test',
      year: 2024,
      abstract: 'A groundbreaking study',
      authors: ['First Author', 'Second Author'],
    });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const ref = await getReference(window2, refId);
      expect(ref!.journal).toBe('Nature');
      expect(ref!.doi).toBe('10.1038/s41586-024-test');
      expect(ref!.year).toBe(2024);
      expect(ref!.abstract).toBe('A groundbreaking study');
      const authors = JSON.parse(ref!.authorsJson) as string[];
      expect(authors).toContain('Second Author');
    }).toPass({ timeout: 60000 });

    console.log('[SloppyRef] ✅ Multi-field update synced under sloppy conditions');
  });

  test('should sync reference deletion with sloppy sync', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const refId = generateReferenceId();

    await createReference(window1, refId, {
      sdId,
      citekey: `sloppydel${Date.now()}`,
      title: 'Sloppy Delete Reference',
      type: 'misc',
    });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const list = await listReferences(window2, sdId);
      expect(list.find((r) => r.id === refId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await deleteReference(window1, sdId, refId);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    await expect(async () => {
      const list = await listReferences(window2, sdId);
      const found = list.find((r) => r.id === refId);
      expect(!found || found.deleted).toBe(true);
    }).toPass({ timeout: 60000 });

    console.log('[SloppyRef] ✅ Reference deletion synced under sloppy conditions');
  });

  test('should converge concurrent updates from both instances', async () => {
    await setupSloppyInstances();

    const sdId = await getFirstSdId(window1);
    const refId = generateReferenceId();

    await createReference(window1, refId, {
      sdId,
      citekey: `sloppyconc${Date.now()}`,
      title: 'Concurrent Test',
      type: 'article',
      abstract: 'Initial',
    });

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Both instances must have the reference before concurrent editing
    await expect(async () => {
      expect(await getReference(window1, refId)).toBeTruthy();
      expect(await getReference(window2, refId)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    // Concurrent sloppy updates: A updates journal, B updates abstract
    await Promise.all([
      updateReference(window1, sdId, refId, { journal: 'Cell' }),
      updateReference(window2, sdId, refId, { abstract: 'New abstract from B' }),
    ]);

    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window1.waitForTimeout(CRDT_SYNC_BARRIER);
    // eslint-disable-next-line playwright/no-wait-for-timeout -- CRDT write flush; no observable signal
    await window2.waitForTimeout(CRDT_SYNC_BARRIER);
    await simulator.completePendingPartialSyncs();
    await waitForFileSyncBarrier(simulator);

    // Both instances should converge with both fields
    await expect(async () => {
      const ref = await getReference(window1, refId);
      expect(ref!.journal).toBe('Cell');
      expect(ref!.abstract).toBe('New abstract from B');
    }).toPass({ timeout: 60000 });

    await expect(async () => {
      const ref = await getReference(window2, refId);
      expect(ref!.journal).toBe('Cell');
      expect(ref!.abstract).toBe('New abstract from B');
    }).toPass({ timeout: 60000 });

    console.log('[SloppyRef] ✅ Concurrent updates converged under sloppy conditions');
  });
});
