/**
 * iOS<->Desktop Folder Sync E2E Tests
 *
 * Tests the sync flow between desktop and iOS for folder operations.
 * Folders use a non-sharded SD-level CRDT doc (one FolderTreeDoc per SD),
 * stored at {SD}/folders/logs/.
 *
 * - iOS -> Desktop: iOS simulator writes folder CRDT log files, desktop picks them up
 * - Desktop -> iOS: Desktop creates folders, we verify CRDT files on disk
 */

import { test, expect, type Page } from './fixtures';
import { mkdtemp, rm, readdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { existsSync } from 'fs';
import * as Y from 'yjs';
import {
  simulateIOSCreateFolder,
  simulateIOSRenameFolder,
  simulateIOSSoftDeleteFolder,
  createFolderTreeDoc,
  getFolderLogsPath,
  loadExistingFolderDoc,
  writeFolderCRDTLog,
  writeActivityLogEntry,
} from './utils/ios-simulator';
import {
  getFirstSdId,
  createFolder,
  listFolders,
  deleteFolder as deleteFolderIPC,
} from './cross-machine-sync-helpers';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

test.setTimeout(120000);

test.describe('iOS -> Desktop Folder Sync', () => {
  let sdPath: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sdPath = await mkdtemp(join(tmpdir(), `notecove-e2e-folder-${testId}-`));
    console.log(`[Test Setup] SD path: ${sdPath}`);
  });

  test.afterEach(async () => {
    if (sdPath) {
      await rm(sdPath, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('folder created on iOS syncs to desktop', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'desktop-folder-test',
      storageDir: sdPath,
    });

    inst.window.on('console', (msg) => {
      console.log('[Renderer]:', msg.text());
    });

    await waitForEditorReady(inst.window);

    const sdId = await getFirstSdId(inst.window);
    console.log(`[Test] SD ID: ${sdId}`);

    const folderId = 'ios-folder-' + Date.now().toString(36);

    // Simulate iOS creating a folder
    await simulateIOSCreateFolder(sdPath, sdId, {
      id: folderId,
      name: 'Work',
      parentId: null,
      order: 0,
    });

    // Wait for desktop to pick up the folder via activity sync
    console.log('[Test] Waiting for desktop to sync folder...');
    await expect(async () => {
      const folders = await listFolders(inst.window, sdId);
      const found = folders.find((f) => f.id === folderId);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('Work');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Folder synced to desktop successfully');
  });

  test('folder renamed on iOS syncs to desktop', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'desktop-folder-test',
      storageDir: sdPath,
    });

    inst.window.on('console', (msg) => {
      console.log('[Renderer]:', msg.text());
    });

    await waitForEditorReady(inst.window);

    const sdId = await getFirstSdId(inst.window);
    const folderId = 'ios-rename-folder-' + Date.now().toString(36);

    // Create folder
    const doc = await simulateIOSCreateFolder(sdPath, sdId, {
      id: folderId,
      name: 'Old Name',
      parentId: null,
      order: 0,
    });

    // Wait for initial sync
    await expect(async () => {
      const folders = await listFolders(inst.window, sdId);
      expect(folders.find((f) => f.id === folderId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Rename folder
    await simulateIOSRenameFolder(sdPath, doc, folderId, 'New Name', 2);

    // Wait for rename to sync
    await expect(async () => {
      const folders = await listFolders(inst.window, sdId);
      const found = folders.find((f) => f.id === folderId);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('New Name');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Folder rename synced to desktop successfully');
  });

  test('folder deleted on iOS syncs to desktop', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'desktop-folder-test',
      storageDir: sdPath,
    });

    inst.window.on('console', (msg) => {
      console.log('[Renderer]:', msg.text());
    });

    await waitForEditorReady(inst.window);

    const sdId = await getFirstSdId(inst.window);
    const folderId = 'ios-delete-folder-' + Date.now().toString(36);

    // Create folder
    const doc = await simulateIOSCreateFolder(sdPath, sdId, {
      id: folderId,
      name: 'To Delete',
      parentId: null,
      order: 0,
    });

    // Wait for initial sync
    await expect(async () => {
      const folders = await listFolders(inst.window, sdId);
      expect(folders.find((f) => f.id === folderId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Soft-delete folder
    await simulateIOSSoftDeleteFolder(sdPath, doc, folderId, 2);

    // Wait for deletion to sync - folder should disappear from active list
    await expect(async () => {
      const folders = await listFolders(inst.window, sdId);
      const found = folders.find((f) => f.id === folderId);
      expect(found).toBeUndefined();
    }).toPass({ timeout: 30000 });

    console.log('[Test] Folder deletion synced to desktop successfully');
  });
});

test.describe('Desktop -> iOS Folder Sync', () => {
  let sdPath: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sdPath = await mkdtemp(join(tmpdir(), `notecove-e2e-folder-${testId}-`));
    console.log(`[Test Setup] SD path: ${sdPath}`);
  });

  test.afterEach(async () => {
    if (sdPath) {
      await rm(sdPath, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('folder created on desktop produces CRDT files for iOS', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'desktop-folder-test',
      storageDir: sdPath,
    });

    inst.window.on('console', (msg) => {
      console.log('[Renderer]:', msg.text());
    });

    await waitForEditorReady(inst.window);

    const sdId = await getFirstSdId(inst.window);
    console.log(`[Test] SD ID: ${sdId}`);

    // Create folder on desktop
    const folder = await createFolder(inst.window, sdId, 'Desktop Folder');
    console.log(`[Test] Created folder: ${folder.id}`);

    // Verify folder CRDT log files exist at the SD-level path
    const logsDir = getFolderLogsPath(sdPath);

    await expect(async () => {
      expect(existsSync(logsDir)).toBe(true);
      const files = await readdir(logsDir);
      const crdtFiles = files.filter((f) => f.endsWith('.crdtlog'));
      expect(crdtFiles.length).toBeGreaterThan(0);
      console.log(`[Test] Folder CRDT logs: ${crdtFiles.join(', ')}`);
    }).toPass({ timeout: 10000 });

    // Verify activity log has the folder entry
    const activityDir = join(sdPath, 'activity');
    await expect(async () => {
      expect(existsSync(activityDir)).toBe(true);
      const activityFiles = await readdir(activityDir);
      let found = false;
      for (const file of activityFiles) {
        if (file.endsWith('.log')) {
          const content = await readFile(join(activityDir, file), 'utf-8');
          if (content.includes(`folder|0|`)) {
            found = true;
            break;
          }
        }
      }
      expect(found).toBe(true);
    }).toPass({ timeout: 10000 });

    // Verify iOS can read the folder from CRDT logs
    const doc = await loadExistingFolderDoc(sdPath, sdId);
    const foldersMap = doc.getMap('folders');
    expect(foldersMap.size).toBeGreaterThan(0);

    console.log('[Test] Desktop folder CRDT files readable by iOS');
  });

  test('folder renamed on desktop updates CRDT files', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'desktop-folder-test',
      storageDir: sdPath,
    });

    inst.window.on('console', (msg) => {
      console.log('[Renderer]:', msg.text());
    });

    await waitForEditorReady(inst.window);

    const sdId = await getFirstSdId(inst.window);

    // Create folder
    const folder = await createFolder(inst.window, sdId, 'Before Rename');
    console.log(`[Test] Created folder: ${folder.id}`);

    // Wait for initial CRDT files
    const logsDir = getFolderLogsPath(sdPath);
    await expect(async () => {
      expect(existsSync(logsDir)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Rename folder via IPC
    await inst.window.evaluate(
      async ({ sdId, folderId, newName }) => {
        const api = window as unknown as {
          electronAPI: {
            folder: { rename: (sdId: string, folderId: string, name: string) => Promise<void> };
          };
        };
        await api.electronAPI.folder.rename(sdId, folderId, newName);
      },
      { sdId, folderId: folder.id, newName: 'After Rename' }
    );

    // No observable signal for CRDT flush to disk; wait for debounce save period
    await inst.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify iOS can read the renamed folder from CRDT logs
    const doc = await loadExistingFolderDoc(sdPath, sdId);
    const foldersMap = doc.getMap('folders');

    let foundRenamed = false;
    foldersMap.forEach((value) => {
      const folderMap = value as Map<string, unknown>;
      if (typeof folderMap.get === 'function' && folderMap.get('id') === folder.id) {
        if (folderMap.get('name') === 'After Rename') {
          foundRenamed = true;
        }
      }
    });

    expect(foundRenamed).toBe(true);
    console.log('[Test] Desktop folder rename readable by iOS');
  });
});

test.describe('iOS -> Desktop Folder Reparent', () => {
  let sdPath: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sdPath = await mkdtemp(join(tmpdir(), `notecove-e2e-folder-${testId}-`));
    console.log(`[Test Setup] SD path: ${sdPath}`);
  });

  test.afterEach(async () => {
    if (sdPath) {
      await rm(sdPath, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('folder reparented on iOS syncs hierarchy to desktop', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'desktop-folder-test',
      storageDir: sdPath,
    });

    inst.window.on('console', (msg) => {
      console.log('[Renderer]:', msg.text());
    });

    await waitForEditorReady(inst.window);

    const sdId = await getFirstSdId(inst.window);
    const parentId = 'ios-parent-' + Date.now().toString(36);
    const childId = 'ios-child-' + Date.now().toString(36);

    // iOS creates both parent and child (both at root initially)
    const doc = createFolderTreeDoc(sdId, [
      { id: parentId, name: 'iOS Parent', parentId: null, order: 0 },
      { id: childId, name: 'iOS Child', parentId: null, order: 1 },
    ]);
    await writeFolderCRDTLog(sdPath, doc, 1);
    await writeActivityLogEntry(sdPath, 'folder', parentId, 1);

    // Wait for initial sync
    await expect(async () => {
      const folders = await listFolders(inst.window, sdId);
      expect(folders.find((f) => f.id === parentId)).toBeTruthy();
      expect(folders.find((f) => f.id === childId)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Now iOS reparents child under parent
    const foldersMap = doc.getMap('folders');
    const childFolder = foldersMap.get(childId) as Y.Map<unknown>;
    doc.transact(() => {
      childFolder.set('parentId', parentId);
    });
    await writeFolderCRDTLog(sdPath, doc, 2);
    await writeActivityLogEntry(sdPath, 'folder', childId, 2);

    // Verify desktop sees the hierarchy
    await expect(async () => {
      const folders = await listFolders(inst.window, sdId);
      const child = folders.find((f) => f.id === childId);
      expect(child).toBeTruthy();
      expect(child!.parentId).toBe(parentId);
    }).toPass({ timeout: 30000 });

    console.log('[Test] iOS folder reparent synced to desktop');
  });
});

test.describe('Desktop -> iOS Folder Delete CRDT', () => {
  let sdPath: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sdPath = await mkdtemp(join(tmpdir(), `notecove-e2e-folder-${testId}-`));
    console.log(`[Test Setup] SD path: ${sdPath}`);
  });

  test.afterEach(async () => {
    if (sdPath) {
      await rm(sdPath, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('folder deleted on desktop -> CRDT contains deleted=true', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'desktop-folder-test',
      storageDir: sdPath,
    });

    inst.window.on('console', (msg) => {
      console.log('[Renderer]:', msg.text());
    });

    await waitForEditorReady(inst.window);

    const sdId = await getFirstSdId(inst.window);

    // Create folder on desktop
    const folder = await createFolder(inst.window, sdId, 'Delete CRDT Check');
    console.log(`[Test] Created folder: ${folder.id}`);

    // Wait for CRDT files
    await expect(async () => {
      const logsDir = getFolderLogsPath(sdPath);
      expect(existsSync(logsDir)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Delete the folder
    await deleteFolderIPC(inst.window, sdId, folder.id);
    // No observable signal for CRDT flush to disk; wait for debounce save period
    await inst.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify CRDT shows deleted=true for iOS to read
    const doc = await loadExistingFolderDoc(sdPath, sdId);
    const foldersMap = doc.getMap('folders');
    let foundDeleted = false;
    foldersMap.forEach((value) => {
      const folderMap = value as Map<string, unknown>;
      if (typeof folderMap.get === 'function' && folderMap.get('id') === folder.id) {
        if (folderMap.get('deleted') === true) {
          foundDeleted = true;
        }
      }
    });

    expect(foundDeleted).toBe(true);
    console.log('[Test] Desktop folder delete CRDT readable by iOS');
  });
});

test.describe('Round-trip Folder Sync', () => {
  let sdPath: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sdPath = await mkdtemp(join(tmpdir(), `notecove-e2e-folder-${testId}-`));
    console.log(`[Test Setup] SD path: ${sdPath}`);
  });

  test.afterEach(async () => {
    if (sdPath) {
      await rm(sdPath, { recursive: true, force: true }).catch(() => {});
    }
  });

  test('desktop creates folder, iOS reads it, iOS renames it, desktop sees rename', async ({
    launchInstance,
  }) => {
    const inst = await launchInstance({
      name: 'desktop-folder-test',
      storageDir: sdPath,
    });

    inst.window.on('console', (msg) => {
      console.log('[Renderer]:', msg.text());
    });

    await waitForEditorReady(inst.window);

    const sdId = await getFirstSdId(inst.window);

    // Desktop creates folder
    const folder = await createFolder(inst.window, sdId, 'Round Trip Folder');
    console.log(`[Test] Desktop created folder: ${folder.id}`);

    // Wait for CRDT files to be written
    await expect(async () => {
      const logsDir = getFolderLogsPath(sdPath);
      expect(existsSync(logsDir)).toBe(true);
    }).toPass({ timeout: 10000 });

    // iOS reads the folder and renames it
    const doc = await loadExistingFolderDoc(sdPath, sdId);
    const foldersMap = doc.getMap('folders');
    expect(foldersMap.size).toBeGreaterThan(0);

    // Find the folder and rename it
    foldersMap.forEach((value) => {
      const folderMap = value as Map<string, unknown>;
      if (typeof folderMap.set === 'function' && folderMap.get('id') === folder.id) {
        folderMap.set('name', 'iOS Renamed');
      }
    });

    await writeFolderCRDTLog(sdPath, doc, 100);
    await writeActivityLogEntry(sdPath, 'folder', folder.id, 100);

    // Wait for desktop to see the rename
    console.log('[Test] Waiting for desktop to sync iOS rename...');
    await expect(async () => {
      const folders = await listFolders(inst.window, sdId);
      const found = folders.find((f) => f.id === folder.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('iOS Renamed');
    }).toPass({ timeout: 30000 });

    console.log('[Test] Round-trip folder rename synced successfully');
  });
});
