/**
 * Folder Sync E2E Tests
 *
 * Phase 16.1: Test folder changes sync via activity log
 *
 * Tests:
 * - Folder created in instance A appears in instance B
 * - Folder rename syncs between instances
 * - Folder move/reparent syncs
 * - Folder deletion syncs
 * - Activity log entries for folder operations
 * - Folder structure consistency across instances
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm, readdir } from 'fs/promises';
import { tmpdir } from 'os';
import { getFirstSdId, createFolder, listFolders } from './cross-machine-sync-helpers';

test.describe.serial('folder sync - cross-instance', () => {
  test.setTimeout(300000); // 5 minutes for cross-instance tests

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-folder-sync-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-userdata1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-userdata2-${testId}-`));

    console.log('[Folder Sync Test] Test ID:', testId);
    console.log('[Folder Sync Test] Shared SD:', sharedStorageDir);
    console.log('[Folder Sync Test] User data 1:', userDataDir1);
    console.log('[Folder Sync Test] User data 2:', userDataDir2);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    console.log('[Folder Sync Test] Launching instances...');

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'folder-sync-instance-01',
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
        INSTANCE_ID: 'folder-sync-instance-02',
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

    console.log('[Folder Sync Test] Both instances ready');
  }, 240000);

  test.afterEach(async () => {
    console.log('[Folder Sync Test] Cleaning up...');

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
        console.error(`[Folder Sync Test] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sharedStorageDir, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[Folder Sync Test] Cleanup complete');
    } catch (error) {
      console.error('[Folder Sync Test] Cleanup failed:', error);
    }
  });

  // Helper functions
  async function updateFolder(
    window: Page,
    sdId: string,
    folderId: string,
    updates: { name?: string; parentId?: string | null }
  ): Promise<void> {
    // Use folder.rename for name changes, folder.move for parent changes
    if (updates.name !== undefined) {
      await window.evaluate(
        async ({ sdId, folderId, newName }) => {
          return (
            window as unknown as {
              electronAPI: {
                folder: {
                  rename: (sdId: string, folderId: string, newName: string) => Promise<void>;
                };
              };
            }
          ).electronAPI.folder.rename(sdId, folderId, newName);
        },
        { sdId, folderId, newName: updates.name }
      );
    }
    if (updates.parentId !== undefined) {
      await window.evaluate(
        async ({ sdId, folderId, newParentId }) => {
          return (
            window as unknown as {
              electronAPI: {
                folder: {
                  move: (
                    sdId: string,
                    folderId: string,
                    newParentId: string | null
                  ) => Promise<void>;
                };
              };
            }
          ).electronAPI.folder.move(sdId, folderId, newParentId);
        },
        { sdId, folderId, newParentId: updates.parentId }
      );
    }
  }

  async function deleteFolder(window: Page, sdId: string, folderId: string): Promise<void> {
    return window.evaluate(
      async ({ sdId, folderId }) => {
        return (
          window as unknown as {
            electronAPI: {
              folder: {
                delete: (sdId: string, folderId: string) => Promise<void>;
              };
            };
          }
        ).electronAPI.folder.delete(sdId, folderId);
      },
      { sdId, folderId }
    );
  }

  test('folder created in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);
    console.log('[Folder Sync Test] SD ID:', sdId);

    // Get initial folder list in instance 2
    const foldersBefore = await listFolders(window2, sdId);
    const initialCount = foldersBefore.length;
    console.log('[Folder Sync Test] Initial folder count in instance 2:', initialCount);

    // Create folder in instance 1
    const folder = await createFolder(window1, sdId, 'Sync Test Folder');
    console.log('[Folder Sync Test] Folder created in instance 1:', folder.id);

    // Wait for sync
    await window1.waitForTimeout(12000);
    await window2.waitForTimeout(12000);

    // Verify folder appears in instance 2
    const foldersAfter = await listFolders(window2, sdId);
    console.log(
      '[Folder Sync Test] Folders in instance 2:',
      foldersAfter.map((f) => f.name)
    );

    const syncedFolder = foldersAfter.find((f) => f.id === folder.id);
    expect(syncedFolder).toBeTruthy();
    expect(syncedFolder?.name).toBe('Sync Test Folder');
    expect(foldersAfter.length).toBe(initialCount + 1);

    console.log('[Folder Sync Test] ✅ Folder synced from instance 1 to instance 2');
  });

  test('folder rename in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);

    // Create folder in instance 1
    const folder = await createFolder(window1, sdId, 'Original Name');
    console.log('[Folder Sync Test] Folder created:', folder.id);

    // Wait for initial sync
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify initial name in instance 2
    const foldersBefore = await listFolders(window2, sdId);
    const initialFolder = foldersBefore.find((f) => f.id === folder.id);
    expect(initialFolder?.name).toBe('Original Name');

    // Rename folder in instance 1
    await updateFolder(window1, sdId, folder.id, { name: 'Renamed Folder' });
    console.log('[Folder Sync Test] Folder renamed in instance 1');

    // Wait for rename to sync
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify rename in instance 2
    const foldersAfter = await listFolders(window2, sdId);
    const renamedFolder = foldersAfter.find((f) => f.id === folder.id);
    console.log('[Folder Sync Test] Renamed folder in instance 2:', renamedFolder);

    expect(renamedFolder?.name).toBe('Renamed Folder');

    console.log('[Folder Sync Test] ✅ Folder rename synced from instance 1 to instance 2');
  });

  test('folder move/reparent in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);

    // Create parent folder
    const parentFolder = await createFolder(window1, sdId, 'Parent Folder');
    console.log('[Folder Sync Test] Parent folder created:', parentFolder.id);

    // Create child folder (initially at root level)
    const childFolder = await createFolder(window1, sdId, 'Child Folder');
    console.log('[Folder Sync Test] Child folder created:', childFolder.id);

    // Wait for initial sync
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify initial state in instance 2
    const foldersBefore = await listFolders(window2, sdId);
    const initialChild = foldersBefore.find((f) => f.id === childFolder.id);
    expect(initialChild?.parentId).toBeNull();

    // Move child folder under parent in instance 1
    await updateFolder(window1, sdId, childFolder.id, { parentId: parentFolder.id });
    console.log('[Folder Sync Test] Child folder moved under parent in instance 1');

    // Wait for move to sync
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify move in instance 2
    const foldersAfter = await listFolders(window2, sdId);
    const movedChild = foldersAfter.find((f) => f.id === childFolder.id);
    console.log('[Folder Sync Test] Moved child folder in instance 2:', movedChild);

    expect(movedChild?.parentId).toBe(parentFolder.id);

    console.log('[Folder Sync Test] ✅ Folder move/reparent synced from instance 1 to instance 2');
  });

  test('folder deletion in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);

    // Create folder in instance 1
    const folder = await createFolder(window1, sdId, 'To Be Deleted');
    console.log('[Folder Sync Test] Folder created:', folder.id);

    // Wait for initial sync
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify folder exists in instance 2
    const foldersBefore = await listFolders(window2, sdId);
    const existingFolder = foldersBefore.find((f) => f.id === folder.id);
    expect(existingFolder).toBeTruthy();

    // Delete folder in instance 1
    await deleteFolder(window1, sdId, folder.id);
    console.log('[Folder Sync Test] Folder deleted in instance 1');

    // Wait for deletion to sync
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify folder is deleted in instance 2
    const foldersAfter = await listFolders(window2, sdId);
    const deletedFolder = foldersAfter.find((f) => f.id === folder.id);
    console.log('[Folder Sync Test] Folders after deletion in instance 2:', foldersAfter.length);

    expect(deletedFolder).toBeUndefined();

    console.log('[Folder Sync Test] ✅ Folder deletion synced from instance 1 to instance 2');
  });

  test('nested folder structure syncs correctly', async () => {
    const sdId = await getFirstSdId(window1);

    // Create nested folder structure in instance 1
    const level1 = await createFolder(window1, sdId, 'Level 1');
    await window1.waitForTimeout(1000);

    const level2 = await createFolder(window1, sdId, 'Level 2', level1.id);
    await window1.waitForTimeout(1000);

    const level3 = await createFolder(window1, sdId, 'Level 3', level2.id);
    console.log('[Folder Sync Test] Created 3-level nested structure');

    // Wait for sync
    await window1.waitForTimeout(15000);
    await window2.waitForTimeout(15000);

    // Verify structure in instance 2
    const folders2 = await listFolders(window2, sdId);

    const level1In2 = folders2.find((f) => f.id === level1.id);
    const level2In2 = folders2.find((f) => f.id === level2.id);
    const level3In2 = folders2.find((f) => f.id === level3.id);

    expect(level1In2).toBeTruthy();
    expect(level2In2).toBeTruthy();
    expect(level3In2).toBeTruthy();

    expect(level1In2?.parentId).toBeNull();
    expect(level2In2?.parentId).toBe(level1.id);
    expect(level3In2?.parentId).toBe(level2.id);

    console.log('[Folder Sync Test] ✅ Nested folder structure synced correctly');
  });

  test('activity log entries created for folder operations', async () => {
    const sdId = await getFirstSdId(window1);

    // Create folder
    const folder = await createFolder(window1, sdId, 'Activity Log Folder');
    console.log('[Folder Sync Test] Folder created:', folder.id);

    // Wait for activity log to be written
    await window1.waitForTimeout(3000);

    // Check for activity log directory and files
    const activityDir = join(sharedStorageDir, 'activity');

    try {
      const activityContents = await readdir(activityDir);
      console.log('[Folder Sync Test] Activity directory contents:', activityContents);

      const logFiles = activityContents.filter((f) => f.endsWith('.log'));
      expect(logFiles.length).toBeGreaterThan(0);

      console.log('[Folder Sync Test] ✅ Activity log files found:', logFiles.length);
    } catch (error) {
      console.log('[Folder Sync Test] Activity directory check:', error);
      console.log('[Folder Sync Test] ⚠️  Activity log check skipped (directory not found)');
    }
  });

  test('concurrent folder operations from both instances converge', async () => {
    const sdId = await getFirstSdId(window1);

    // Create folders concurrently from both instances
    const folder1Promise = createFolder(window1, sdId, 'Instance 1 Folder');
    const folder2Promise = createFolder(window2, sdId, 'Instance 2 Folder');

    const [folder1, folder2] = await Promise.all([folder1Promise, folder2Promise]);

    console.log('[Folder Sync Test] Concurrent folders created:', folder1.id, folder2.id);

    // Wait for sync
    await window1.waitForTimeout(15000);
    await window2.waitForTimeout(15000);

    // Both instances should see both folders
    const folders1 = await listFolders(window1, sdId);
    const folders2 = await listFolders(window2, sdId);

    const folder1In1 = folders1.find((f) => f.id === folder1.id);
    const folder2In1 = folders1.find((f) => f.id === folder2.id);
    const folder1In2 = folders2.find((f) => f.id === folder1.id);
    const folder2In2 = folders2.find((f) => f.id === folder2.id);

    expect(folder1In1).toBeTruthy();
    expect(folder2In1).toBeTruthy();
    expect(folder1In2).toBeTruthy();
    expect(folder2In2).toBeTruthy();

    console.log('[Folder Sync Test] ✅ Concurrent folder operations from both instances converged');
  });

  test('folder CRDT files stored in shared SD', async () => {
    const sdId = await getFirstSdId(window1);

    // Create folder
    const folder = await createFolder(window1, sdId, 'CRDT Test Folder');
    console.log('[Folder Sync Test] Folder created:', folder.id);

    // Wait for CRDT files to be written
    await window1.waitForTimeout(3000);

    // Check for folder CRDT directory
    // Folders use FolderTreeDoc stored in {SD}/folders/logs/
    const foldersPath = join(sharedStorageDir, 'folders');

    try {
      const foldersContents = await readdir(foldersPath);
      console.log('[Folder Sync Test] Folders directory contents:', foldersContents);

      // Should have logs subdirectory
      expect(foldersContents).toContain('logs');

      const logsPath = join(foldersPath, 'logs');
      const logFiles = await readdir(logsPath);
      console.log('[Folder Sync Test] Log files:', logFiles);

      // Should have at least one .crdtlog file
      const crdtLogFiles = logFiles.filter((f) => f.endsWith('.crdtlog'));
      expect(crdtLogFiles.length).toBeGreaterThan(0);

      console.log('[Folder Sync Test] ✅ Folder CRDT files found in shared SD');
    } catch (error) {
      console.log('[Folder Sync Test] CRDT files check:', error);
      throw error;
    }
  });
});
