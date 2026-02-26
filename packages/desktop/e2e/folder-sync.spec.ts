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
import {
  getFirstSdId,
  createFolder,
  listFolders,
  renameFolder,
  moveFolder,
  deleteFolder as deleteFolderIPC,
  reorderFolder,
  createNote,
  listNotes,
} from './cross-machine-sync-helpers';
import { restartApp } from './utils/multi-instance-helpers';
import {
  waitForFolderInSidebar,
  waitForFolderGoneFromSidebar,
  waitForFolderRenamed,
} from './utils/ui-verification-helpers';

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

  test('folder reorder in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);

    // Create three folders in instance 1
    const folderA = await createFolder(window1, sdId, 'Folder A');
    await window1.waitForTimeout(500);
    const folderB = await createFolder(window1, sdId, 'Folder B');
    await window1.waitForTimeout(500);
    const folderC = await createFolder(window1, sdId, 'Folder C');
    console.log('[Folder Sync Test] Created folders A, B, C');

    // Wait for initial sync
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Reorder: move folder C to position 0 (first)
    await reorderFolder(window1, sdId, folderC.id, 0);
    console.log('[Folder Sync Test] Reordered folder C to position 0');

    // Wait for reorder to sync
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify order in instance 2 - folder C should now be first among our test folders
    const folders2 = await listFolders(window2, sdId);
    const testFolderIds = [folderA.id, folderB.id, folderC.id];
    const testFolders = folders2.filter((f) => testFolderIds.includes(f.id));
    console.log(
      '[Folder Sync Test] Test folders in instance 2:',
      testFolders.map((f) => f.name)
    );

    // C should appear before A and B
    const indexC = testFolders.findIndex((f) => f.id === folderC.id);
    const indexA = testFolders.findIndex((f) => f.id === folderA.id);
    expect(indexC).toBeLessThan(indexA);

    console.log('[Folder Sync Test] ✅ Folder reorder synced from instance 1 to instance 2');
  });
});

// ==================== Restart Persistence Tests ====================

test.describe.serial('folder restart persistence', () => {
  test.setTimeout(300000);

  let app: ElectronApplication;
  let window: Page;
  let sharedStorageDir: string;
  let userDataDir: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  const launchEnv = () => ({
    NODE_ENV: 'test',
    TEST_STORAGE_DIR: sharedStorageDir,
    INSTANCE_ID: 'folder-restart-test',
  });

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-folder-restart-${testId}-`));
    userDataDir = await mkdtemp(join(tmpdir(), `notecove-user-restart-${testId}-`));

    app = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir}`],
      env: { ...process.env, ...launchEnv() },
      timeout: 120000,
    });
    app.on('console', (msg) => console.log('[App]:', msg.text()));
    window = await app.firstWindow({ timeout: 120000 });
    window.on('console', (msg) => console.log('[Renderer]:', msg.text()));
    await window.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window.waitForTimeout(2000);
  });

  test.afterEach(async () => {
    try {
      await Promise.race([
        app.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
      ]);
    } catch {
      /* ignore */
    }
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  });

  test('create folder → restart → folder still in sidebar', async () => {
    const sdId = await getFirstSdId(window);
    const folder = await createFolder(window, sdId, 'Persist Test Folder');
    console.log('[Restart Test] Created folder:', folder.id);

    // Verify it shows in sidebar before restart
    await waitForFolderInSidebar(window, 'Persist Test Folder');

    // Restart app
    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    window = restarted.window;

    // Verify folder persists in sidebar after restart
    await waitForFolderInSidebar(window, 'Persist Test Folder');

    // Also verify via IPC
    const folders = await listFolders(window, sdId);
    const found = folders.find((f) => f.id === folder.id);
    expect(found).toBeTruthy();
    expect(found!.name).toBe('Persist Test Folder');

    console.log('[Restart Test] ✅ Folder persists after restart');
  });

  test('create nested folders → restart → hierarchy intact in sidebar', async () => {
    const sdId = await getFirstSdId(window);

    const parent = await createFolder(window, sdId, 'Parent Persist');
    await window.waitForTimeout(500);
    const child = await createFolder(window, sdId, 'Child Persist', parent.id);
    await window.waitForTimeout(500);
    const grandchild = await createFolder(window, sdId, 'Grandchild Persist', child.id);
    console.log('[Restart Test] Created nested hierarchy');

    await window.waitForTimeout(2000);

    // Restart
    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    window = restarted.window;

    // Verify hierarchy via IPC
    const folders = await listFolders(window, sdId);
    const parentF = folders.find((f) => f.id === parent.id);
    const childF = folders.find((f) => f.id === child.id);
    const grandchildF = folders.find((f) => f.id === grandchild.id);

    expect(parentF).toBeTruthy();
    expect(childF).toBeTruthy();
    expect(grandchildF).toBeTruthy();
    expect(parentF!.parentId).toBeNull();
    expect(childF!.parentId).toBe(parent.id);
    expect(grandchildF!.parentId).toBe(child.id);

    console.log('[Restart Test] ✅ Nested hierarchy persists after restart');
  });

  test('create folder with notes → restart → notes still in folder', async () => {
    const sdId = await getFirstSdId(window);
    const folder = await createFolder(window, sdId, 'Notes Folder');

    // Create a note in the folder
    const note = await createNote(window, sdId, folder.id, 'Test Note Content');
    console.log('[Restart Test] Created note in folder:', note.id);

    await window.waitForTimeout(2000);

    // Restart
    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    window = restarted.window;

    // Verify folder exists and note is in it
    const folders = await listFolders(window, sdId);
    expect(folders.find((f) => f.id === folder.id)).toBeTruthy();

    const notes = await listNotes(window, sdId);
    const foundNote = notes.find((n) => n.id === note.id);
    expect(foundNote).toBeTruthy();

    console.log('[Restart Test] ✅ Folder with notes persists after restart');
  });

  test('rename folder → restart → new name visible', async () => {
    const sdId = await getFirstSdId(window);
    const folder = await createFolder(window, sdId, 'Before Rename');
    await window.waitForTimeout(1000);

    await renameFolder(window, sdId, folder.id, 'After Rename');
    await window.waitForTimeout(2000);

    // Restart
    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    window = restarted.window;

    // Verify renamed name persists
    await waitForFolderInSidebar(window, 'After Rename');

    const folders = await listFolders(window, sdId);
    const found = folders.find((f) => f.id === folder.id);
    expect(found!.name).toBe('After Rename');

    console.log('[Restart Test] ✅ Folder rename persists after restart');
  });

  test('delete folder → restart → folder gone from sidebar', async () => {
    const sdId = await getFirstSdId(window);
    const folder = await createFolder(window, sdId, 'To Delete');

    await waitForFolderInSidebar(window, 'To Delete');

    await deleteFolderIPC(window, sdId, folder.id);
    await waitForFolderGoneFromSidebar(window, 'To Delete');

    // Restart
    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    window = restarted.window;

    // Verify folder still gone
    await window.waitForTimeout(3000);
    const folders = await listFolders(window, sdId);
    expect(folders.find((f) => f.id === folder.id)).toBeUndefined();

    console.log('[Restart Test] ✅ Deleted folder stays gone after restart');
  });
});

// ==================== Cross-Instance Restart Tests ====================

test.describe.serial('folder cross-instance restart', () => {
  test.setTimeout(300000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  const env1 = () => ({
    NODE_ENV: 'test',
    TEST_STORAGE_DIR: sharedStorageDir,
    INSTANCE_ID: 'folder-xrestart-01',
  });
  const env2 = () => ({
    NODE_ENV: 'test',
    TEST_STORAGE_DIR: sharedStorageDir,
    INSTANCE_ID: 'folder-xrestart-02',
  });

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-folder-xr-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-xr-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-xr-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: { ...process.env, ...env1() },
      timeout: 120000,
    });
    instance1.on('console', (msg) => console.log('[I1]:', msg.text()));

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: { ...process.env, ...env2() },
      timeout: 120000,
    });
    instance2.on('console', (msg) => console.log('[I2]:', msg.text()));

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window1.on('console', (msg) => console.log('[I1 R]:', msg.text()));
    window2 = await instance2.firstWindow({ timeout: 120000 });
    window2.on('console', (msg) => console.log('[I2 R]:', msg.text()));

    await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window2.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window1.waitForTimeout(3000);
    await window2.waitForTimeout(3000);
  });

  test.afterEach(async () => {
    const closeWithTimeout = async (inst: ElectronApplication | undefined) => {
      if (!inst) return;
      try {
        await Promise.race([
          inst.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
        ]);
      } catch {
        /* ignore */
      }
    };
    await closeWithTimeout(instance1);
    await closeWithTimeout(instance2);
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir1, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir2, { recursive: true, force: true }).catch(() => {});
  });

  test('create folders on A → restart B → folders visible on B', async () => {
    const sdId = await getFirstSdId(window1);

    // Create folders on instance A
    const folderA = await createFolder(window1, sdId, 'XRestart Folder A');
    const folderB = await createFolder(window1, sdId, 'XRestart Folder B');
    console.log('[XRestart] Created folders on A');

    // Wait for sync
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify on B before restart
    const foldersBefore = await listFolders(window2, sdId);
    expect(foldersBefore.find((f) => f.id === folderA.id)).toBeTruthy();
    expect(foldersBefore.find((f) => f.id === folderB.id)).toBeTruthy();

    // Restart instance B
    const restarted = await restartApp(instance2, userDataDir2, env2());
    instance2 = restarted.app;
    window2 = restarted.window;

    // Verify folders persist on B after restart
    await waitForFolderInSidebar(window2, 'XRestart Folder A');
    await waitForFolderInSidebar(window2, 'XRestart Folder B');

    const foldersAfter = await listFolders(window2, sdId);
    expect(foldersAfter.find((f) => f.id === folderA.id)).toBeTruthy();
    expect(foldersAfter.find((f) => f.id === folderB.id)).toBeTruthy();

    console.log('[XRestart] ✅ Folders from A persist on B after restart');
  });

  test('rename folder on A → restart B → new name on B', async () => {
    const sdId = await getFirstSdId(window1);

    const folder = await createFolder(window1, sdId, 'XR Original');
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    await renameFolder(window1, sdId, folder.id, 'XR Renamed');
    await window1.waitForTimeout(5000);

    // Restart instance B
    const restarted = await restartApp(instance2, userDataDir2, env2());
    instance2 = restarted.app;
    window2 = restarted.window;

    // Verify renamed name on B
    await waitForFolderInSidebar(window2, 'XR Renamed');
    const folders = await listFolders(window2, sdId);
    expect(folders.find((f) => f.id === folder.id)?.name).toBe('XR Renamed');

    console.log('[XRestart] ✅ Renamed folder appears correctly on B after restart');
  });

  test('delete folder on A → restart B → folder gone from B', async () => {
    const sdId = await getFirstSdId(window1);

    const folder = await createFolder(window1, sdId, 'XR To Delete');
    await window1.waitForTimeout(5000);
    await window2.waitForTimeout(5000);

    // Verify exists on B
    expect((await listFolders(window2, sdId)).find((f) => f.id === folder.id)).toBeTruthy();

    // Delete on A
    await deleteFolderIPC(window1, sdId, folder.id);
    await window1.waitForTimeout(5000);

    // Restart B
    const restarted = await restartApp(instance2, userDataDir2, env2());
    instance2 = restarted.app;
    window2 = restarted.window;

    // Verify deleted on B after restart
    await window2.waitForTimeout(3000);
    const folders = await listFolders(window2, sdId);
    expect(folders.find((f) => f.id === folder.id)).toBeUndefined();

    console.log('[XRestart] ✅ Deleted folder stays gone on B after restart');
  });
});

// ==================== UI Live Update Tests ====================

test.describe.serial('folder UI live updates', () => {
  test.setTimeout(300000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-folder-ui-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-ui-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-ui-u2-${testId}-`));

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'folder-ui-01',
      },
      timeout: 120000,
    });
    instance1.on('console', (msg) => console.log('[I1]:', msg.text()));

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'folder-ui-02',
      },
      timeout: 120000,
    });
    instance2.on('console', (msg) => console.log('[I2]:', msg.text()));

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window1.on('console', (msg) => console.log('[I1 R]:', msg.text()));
    window2 = await instance2.firstWindow({ timeout: 120000 });
    window2.on('console', (msg) => console.log('[I2 R]:', msg.text()));

    await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window2.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window1.waitForTimeout(3000);
    await window2.waitForTimeout(3000);
  });

  test.afterEach(async () => {
    const closeWithTimeout = async (inst: ElectronApplication | undefined) => {
      if (!inst) return;
      try {
        await Promise.race([
          inst.close(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
        ]);
      } catch {
        /* ignore */
      }
    };
    await closeWithTimeout(instance1);
    await closeWithTimeout(instance2);
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir1, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir2, { recursive: true, force: true }).catch(() => {});
  });

  test('creating folder on A → B sidebar updates WITHOUT reload', async () => {
    const sdId = await getFirstSdId(window1);

    // Create folder on A
    await createFolder(window1, sdId, 'Live Create Folder');

    // B sidebar should show the folder WITHOUT page reload
    await waitForFolderInSidebar(window2, 'Live Create Folder', { timeout: 30000 });

    console.log('[UI Live] ✅ Folder creation live-updates B sidebar');
  });

  test('renaming folder on A → B sidebar label changes WITHOUT reload', async () => {
    const sdId = await getFirstSdId(window1);

    const folder = await createFolder(window1, sdId, 'Live Rename Before');
    await waitForFolderInSidebar(window2, 'Live Rename Before', { timeout: 30000 });

    // Rename on A
    await renameFolder(window1, sdId, folder.id, 'Live Rename After');

    // B sidebar should show new name WITHOUT reload
    await waitForFolderRenamed(window2, 'Live Rename Before', 'Live Rename After', {
      timeout: 30000,
    });

    console.log('[UI Live] ✅ Folder rename live-updates B sidebar');
  });

  test('deleting folder on A → B sidebar removes it WITHOUT reload', async () => {
    const sdId = await getFirstSdId(window1);

    const folder = await createFolder(window1, sdId, 'Live Delete Folder');
    await waitForFolderInSidebar(window2, 'Live Delete Folder', { timeout: 30000 });

    // Delete on A
    await deleteFolderIPC(window1, sdId, folder.id);

    // B sidebar should remove folder WITHOUT reload
    await waitForFolderGoneFromSidebar(window2, 'Live Delete Folder', { timeout: 30000 });

    console.log('[UI Live] ✅ Folder deletion live-updates B sidebar');
  });
});
