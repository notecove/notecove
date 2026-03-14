/**
 * iOS↔Desktop Smart Folder Sync E2E Tests
 *
 * Tests the sync flow between desktop and iOS for smart folder operations.
 * Smart folders use a singleton CRDT doc per SD at {SD}/virtual-folders/logs/.
 *
 * - iOS → Desktop: iOS simulator writes smart folder CRDT log files, desktop picks them up
 * - Desktop → iOS: Desktop creates smart folders, we verify CRDT files on disk
 */

import { test, expect } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { _electron as electron } from 'playwright';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { existsSync } from 'fs';
import {
  simulateIOSCreateSmartFolder,
  simulateIOSUpdateSmartFolder,
  simulateIOSDeleteSmartFolder,
  getSmartFolderLogsPath,
  loadExistingSmartFolderDoc,
} from './utils/ios-simulator';
import {
  getFirstSdId,
  createSmartFolder,
  listSmartFolders,
  updateSmartFolder,
  deleteSmartFolder as deleteSmartFolderIPC,
  getFirstWindow,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

test.setTimeout(120000);

let app: ElectronApplication;
let window: Page;
let sdPath: string;
let userDataDir: string;

test.beforeEach(async () => {
  const testId = Date.now().toString();

  sdPath = await mkdtemp(join(tmpdir(), `notecove-e2e-sf-${testId}-`));
  userDataDir = await mkdtemp(join(tmpdir(), `notecove-e2e-sf-user-${testId}-`));

  console.log(`[Test Setup] SD path: ${sdPath}`);

  const mainPath = join(__dirname, '..', 'dist-electron', 'main', 'index.js');

  app = await electron.launch({
    args: [mainPath, `--user-data-dir=${userDataDir}`],
    env: {
      ...process.env,
      TEST_STORAGE_DIR: sdPath,
      INSTANCE_ID: 'desktop-sf-test',
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  window = await getFirstWindow(app);
  window.on('console', (msg) => {
    console.log('[Renderer]:', msg.text());
  });

  await waitForEditorReady(window);

  console.log('[Test Setup] App ready');
});

test.afterEach(async () => {
  if (app) {
    await app.close().catch(() => {});
  }
  if (sdPath) {
    await rm(sdPath, { recursive: true, force: true }).catch(() => {});
  }
  if (userDataDir) {
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test.describe('iOS → Desktop Smart Folder Sync', () => {
  test('smart folder created on iOS syncs to desktop', async () => {
    const sdId = await getFirstSdId(window);
    const sfId = 'ios-sf-' + Date.now().toString(36);

    await simulateIOSCreateSmartFolder(sdPath, sdId, {
      id: sfId,
      name: 'iOS Smart Folder',
      icon: 'star',
      filter: { tags: ['work'] },
      sort: { field: 'modified', direction: 'desc' },
    });

    await expect(async () => {
      const list = await listSmartFolders(window, sdId);
      const found = list.find((f) => f.id === sfId);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('iOS Smart Folder');
    }).toPass({ timeout: 30000 });

    console.log('[Test] iOS smart folder synced to desktop');
  });

  test('smart folder renamed on iOS syncs to desktop', async () => {
    const sdId = await getFirstSdId(window);
    const sfId = 'ios-sf-rename-' + Date.now().toString(36);

    const doc = await simulateIOSCreateSmartFolder(sdPath, sdId, {
      id: sfId,
      name: 'Old SF Name',
      icon: 'star',
      filter: { tags: [] },
      sort: { field: 'modified', direction: 'desc' },
    });

    await expect(async () => {
      const list = await listSmartFolders(window, sdId);
      expect(list.find((f) => f.id === sfId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Rename on iOS
    await simulateIOSUpdateSmartFolder(sdPath, doc, sfId, { name: 'New SF Name' }, 2);

    await expect(async () => {
      const list = await listSmartFolders(window, sdId);
      const found = list.find((f) => f.id === sfId);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('New SF Name');
    }).toPass({ timeout: 30000 });

    console.log('[Test] iOS smart folder rename synced to desktop');
  });

  test('smart folder filter updated on iOS syncs to desktop', async () => {
    const sdId = await getFirstSdId(window);
    const sfId = 'ios-sf-filter-' + Date.now().toString(36);

    const doc = await simulateIOSCreateSmartFolder(sdPath, sdId, {
      id: sfId,
      name: 'Filter SF',
      icon: 'star',
      filter: { tags: ['old'] },
      sort: { field: 'modified', direction: 'desc' },
    });

    await expect(async () => {
      const list = await listSmartFolders(window, sdId);
      expect(list.find((f) => f.id === sfId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Update filter on iOS
    await simulateIOSUpdateSmartFolder(sdPath, doc, sfId, { filter: { tags: ['new'] } }, 2);

    await expect(async () => {
      const item = await window.evaluate(async (id) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const api = window as any;
        return api.electronAPI.smartFolder.get(id);
      }, sfId);
      expect(item).toBeTruthy();
      const filter = JSON.parse(item.filterJson);
      expect(filter.tags).toContain('new');
    }).toPass({ timeout: 30000 });

    console.log('[Test] iOS smart folder filter update synced to desktop');
  });

  test('smart folder deleted on iOS syncs to desktop', async () => {
    const sdId = await getFirstSdId(window);
    const sfId = 'ios-sf-delete-' + Date.now().toString(36);

    const doc = await simulateIOSCreateSmartFolder(sdPath, sdId, {
      id: sfId,
      name: 'Delete SF',
      icon: 'star',
      filter: { tags: [] },
      sort: { field: 'modified', direction: 'desc' },
    });

    await expect(async () => {
      const list = await listSmartFolders(window, sdId);
      expect(list.find((f) => f.id === sfId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Delete on iOS
    await simulateIOSDeleteSmartFolder(sdPath, doc, sfId, 2);

    await expect(async () => {
      const list = await listSmartFolders(window, sdId);
      const found = list.find((f) => f.id === sfId);
      expect(!found || found.deleted).toBe(true);
    }).toPass({ timeout: 30000 });

    console.log('[Test] iOS smart folder deletion synced to desktop');
  });
});

test.describe('Desktop → iOS Smart Folder Sync - CRDT Inspection', () => {
  test('desktop creates smart folder → CRDT files at virtual-folders/logs/', async () => {
    const sdId = await getFirstSdId(window);

    const sf = await createSmartFolder(
      window,
      sdId,
      'Desktop SF',
      'star',
      { tags: ['test'] },
      { field: 'modified', direction: 'desc' }
    );
    console.log(`[Test] Created smart folder: ${sf.id}`);

    // Verify CRDT log files exist
    const logsDir = getSmartFolderLogsPath(sdPath);

    await expect(async () => {
      expect(existsSync(logsDir)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Verify iOS can read the smart folder from CRDT logs
    const doc = await loadExistingSmartFolderDoc(sdPath);
    const sfMap = doc.getMap('smartFolders');
    expect(sfMap.size).toBeGreaterThan(0);

    console.log('[Test] Desktop smart folder CRDT files readable by iOS');
  });

  test('desktop updates smart folder → CRDT contains updated fields', async () => {
    const sdId = await getFirstSdId(window);

    const sf = await createSmartFolder(
      window,
      sdId,
      'Update CRDT SF',
      'star',
      { tags: ['before'] },
      { field: 'modified', direction: 'desc' }
    );

    // Wait for CRDT files
    await expect(async () => {
      expect(existsSync(getSmartFolderLogsPath(sdPath))).toBe(true);
    }).toPass({ timeout: 10000 });

    // Update on desktop
    await updateSmartFolder(window, sf.id, sdId, {
      name: 'Updated CRDT SF',
      icon: 'heart',
      filter: { tags: ['after'] },
    });
    // No observable signal for CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify CRDT has updated fields
    const doc = await loadExistingSmartFolderDoc(sdPath);
    const sfMap = doc.getMap('smartFolders');
    const folder = sfMap.get(sf.id) as Map<string, unknown>;
    expect(folder).toBeTruthy();
    expect(folder.get('name')).toBe('Updated CRDT SF');
    expect(folder.get('icon')).toBe('heart');
    const filter = JSON.parse(folder.get('filter') as string);
    expect(filter.tags).toContain('after');

    console.log('[Test] Desktop smart folder update readable by iOS via CRDT');
  });

  test('desktop deletes smart folder → CRDT contains deleted=true', async () => {
    const sdId = await getFirstSdId(window);

    const sf = await createSmartFolder(
      window,
      sdId,
      'Delete CRDT SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    // Wait for CRDT files
    await expect(async () => {
      expect(existsSync(getSmartFolderLogsPath(sdPath))).toBe(true);
    }).toPass({ timeout: 10000 });

    // Delete on desktop
    await deleteSmartFolderIPC(window, sf.id, sdId);
    // No observable signal for CRDT flush to disk; wait for debounce save period
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify CRDT shows deleted=true
    const doc = await loadExistingSmartFolderDoc(sdPath);
    const sfMap = doc.getMap('smartFolders');
    const folder = sfMap.get(sf.id) as Map<string, unknown>;
    expect(folder).toBeTruthy();
    expect(folder.get('deleted')).toBe(true);

    console.log('[Test] Desktop smart folder delete CRDT readable by iOS');
  });
});
