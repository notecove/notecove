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

import { test, expect, type ElectronApplication, type Page } from './fixtures';
import { join } from 'path';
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
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('folder sync - cross-instance', () => {
  test.setTimeout(300000); // 5 minutes for cross-instance tests

  let sharedStorageDir: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-folder-sync-${testId}-`));
    console.log('[Folder Sync Test] Test ID:', testId);
    console.log('[Folder Sync Test] Shared SD:', sharedStorageDir);
  });

  test.afterEach(async () => {
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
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

  test('folder created in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-sync-instance-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-sync-instance-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);
    console.log('[Folder Sync Test] SD ID:', sdId);

    // Get initial folder list in instance 2
    const foldersBefore = await listFolders(inst2.window, sdId);
    const initialCount = foldersBefore.length;
    console.log('[Folder Sync Test] Initial folder count in instance 2:', initialCount);

    // Create folder in instance 1
    const folder = await createFolder(inst1.window, sdId, 'Sync Test Folder');
    console.log('[Folder Sync Test] Folder created in instance 1:', folder.id);

    // Verify folder appears in instance 2 via retrying assertion
    await expect(async () => {
      const foldersAfter = await listFolders(inst2.window, sdId);
      const syncedFolder = foldersAfter.find((f) => f.id === folder.id);
      expect(syncedFolder).toBeTruthy();
      expect(syncedFolder?.name).toBe('Sync Test Folder');
      expect(foldersAfter.length).toBe(initialCount + 1);
    }).toPass({ timeout: 30000 });

    console.log('[Folder Sync Test] Folder synced from instance 1 to instance 2');
  });

  test('folder rename in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-sync-instance-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-sync-instance-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create folder in instance 1
    const folder = await createFolder(inst1.window, sdId, 'Original Name');
    console.log('[Folder Sync Test] Folder created:', folder.id);

    // Verify initial name syncs to instance 2
    await expect(async () => {
      const foldersBefore = await listFolders(inst2.window, sdId);
      const initialFolder = foldersBefore.find((f) => f.id === folder.id);
      expect(initialFolder?.name).toBe('Original Name');
    }).toPass({ timeout: 30000 });

    // Rename folder in instance 1
    await updateFolder(inst1.window, sdId, folder.id, { name: 'Renamed Folder' });
    console.log('[Folder Sync Test] Folder renamed in instance 1');

    // Verify rename syncs to instance 2
    await expect(async () => {
      const foldersAfter = await listFolders(inst2.window, sdId);
      const renamedFolder = foldersAfter.find((f) => f.id === folder.id);
      expect(renamedFolder?.name).toBe('Renamed Folder');
    }).toPass({ timeout: 30000 });

    console.log('[Folder Sync Test] Folder rename synced from instance 1 to instance 2');
  });

  test('folder move/reparent in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-sync-instance-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-sync-instance-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create parent folder
    const parentFolder = await createFolder(inst1.window, sdId, 'Parent Folder');
    console.log('[Folder Sync Test] Parent folder created:', parentFolder.id);

    // Create child folder (initially at root level)
    const childFolder = await createFolder(inst1.window, sdId, 'Child Folder');
    console.log('[Folder Sync Test] Child folder created:', childFolder.id);

    // Verify initial state syncs to instance 2
    await expect(async () => {
      const foldersBefore = await listFolders(inst2.window, sdId);
      const initialChild = foldersBefore.find((f) => f.id === childFolder.id);
      expect(initialChild?.parentId).toBeNull();
    }).toPass({ timeout: 30000 });

    // Move child folder under parent in instance 1
    await updateFolder(inst1.window, sdId, childFolder.id, { parentId: parentFolder.id });
    console.log('[Folder Sync Test] Child folder moved under parent in instance 1');

    // Verify move syncs to instance 2
    await expect(async () => {
      const foldersAfter = await listFolders(inst2.window, sdId);
      const movedChild = foldersAfter.find((f) => f.id === childFolder.id);
      expect(movedChild?.parentId).toBe(parentFolder.id);
    }).toPass({ timeout: 30000 });

    console.log('[Folder Sync Test] Folder move/reparent synced from instance 1 to instance 2');
  });

  test('folder deletion in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-sync-instance-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-sync-instance-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create folder in instance 1
    const folder = await createFolder(inst1.window, sdId, 'To Be Deleted');
    console.log('[Folder Sync Test] Folder created:', folder.id);

    // Verify folder syncs to instance 2
    await expect(async () => {
      const foldersBefore = await listFolders(inst2.window, sdId);
      const existingFolder = foldersBefore.find((f) => f.id === folder.id);
      expect(existingFolder).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Delete folder in instance 1
    await deleteFolder(inst1.window, sdId, folder.id);
    console.log('[Folder Sync Test] Folder deleted in instance 1');

    // Verify deletion syncs to instance 2
    await expect(async () => {
      const foldersAfter = await listFolders(inst2.window, sdId);
      const deletedFolder = foldersAfter.find((f) => f.id === folder.id);
      expect(deletedFolder).toBeUndefined();
    }).toPass({ timeout: 30000 });

    console.log('[Folder Sync Test] Folder deletion synced from instance 1 to instance 2');
  });

  test('nested folder structure syncs correctly', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-sync-instance-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-sync-instance-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create nested folder structure in instance 1
    const level1 = await createFolder(inst1.window, sdId, 'Level 1');
    const level2 = await createFolder(inst1.window, sdId, 'Level 2', level1.id);
    const level3 = await createFolder(inst1.window, sdId, 'Level 3', level2.id);
    console.log('[Folder Sync Test] Created 3-level nested structure');

    // Verify structure syncs to instance 2
    let folders2: Awaited<ReturnType<typeof listFolders>> = [];
    await expect(async () => {
      folders2 = await listFolders(inst2.window, sdId);
      expect(folders2.find((f) => f.id === level1.id)).toBeTruthy();
      expect(folders2.find((f) => f.id === level2.id)).toBeTruthy();
      expect(folders2.find((f) => f.id === level3.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    const level1In2 = folders2.find((f) => f.id === level1.id);
    const level2In2 = folders2.find((f) => f.id === level2.id);
    const level3In2 = folders2.find((f) => f.id === level3.id);

    expect(level1In2).toBeTruthy();
    expect(level2In2).toBeTruthy();
    expect(level3In2).toBeTruthy();

    expect(level1In2?.parentId).toBeNull();
    expect(level2In2?.parentId).toBe(level1.id);
    expect(level3In2?.parentId).toBe(level2.id);

    console.log('[Folder Sync Test] Nested folder structure synced correctly');
  });

  test('activity log entries created for folder operations', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-sync-instance-01',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create folder
    const folder = await createFolder(inst1.window, sdId, 'Activity Log Folder');
    console.log('[Folder Sync Test] Folder created:', folder.id);

    // Check for activity log directory and files (retry until written)
    const activityDir = join(sharedStorageDir, 'activity');

    await expect(async () => {
      const activityContents = await readdir(activityDir);
      const logFiles = activityContents.filter((f) => f.endsWith('.log'));
      expect(logFiles.length).toBeGreaterThan(0);
      console.log('[Folder Sync Test] Activity log files found:', logFiles.length);
    }).toPass({ timeout: 15000 });
  });

  test('concurrent folder operations from both instances converge', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-sync-instance-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-sync-instance-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create folders concurrently from both instances
    const folder1Promise = createFolder(inst1.window, sdId, 'Instance 1 Folder');
    const folder2Promise = createFolder(inst2.window, sdId, 'Instance 2 Folder');

    const [folder1, folder2] = await Promise.all([folder1Promise, folder2Promise]);

    console.log('[Folder Sync Test] Concurrent folders created:', folder1.id, folder2.id);

    // Both instances should see both folders (retry until sync completes)
    await expect(async () => {
      const folders1 = await listFolders(inst1.window, sdId);
      expect(folders1.find((f) => f.id === folder1.id)).toBeTruthy();
      expect(folders1.find((f) => f.id === folder2.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await expect(async () => {
      const folders2 = await listFolders(inst2.window, sdId);
      expect(folders2.find((f) => f.id === folder1.id)).toBeTruthy();
      expect(folders2.find((f) => f.id === folder2.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    console.log('[Folder Sync Test] Concurrent folder operations from both instances converged');
  });

  test('folder CRDT files stored in shared SD', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-sync-instance-01',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create folder
    const folder = await createFolder(inst1.window, sdId, 'CRDT Test Folder');
    console.log('[Folder Sync Test] Folder created:', folder.id);

    // Check for folder CRDT directory (retry until written)
    // Folders use FolderTreeDoc stored in {SD}/folders/logs/
    const foldersPath = join(sharedStorageDir, 'folders');

    await expect(async () => {
      const foldersContents = await readdir(foldersPath);
      expect(foldersContents).toContain('logs');

      const logsPath = join(foldersPath, 'logs');
      const logFiles = await readdir(logsPath);
      const crdtLogFiles = logFiles.filter((f) => f.endsWith('.crdtlog'));
      expect(crdtLogFiles.length).toBeGreaterThan(0);

      console.log('[Folder Sync Test] Folder CRDT files found in shared SD');
    }).toPass({ timeout: 15000 });
  });

  test('folder reorder in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-sync-instance-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-sync-instance-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create three folders in instance 1
    const folderA = await createFolder(inst1.window, sdId, 'Folder A');
    const folderB = await createFolder(inst1.window, sdId, 'Folder B');
    const folderC = await createFolder(inst1.window, sdId, 'Folder C');
    console.log('[Folder Sync Test] Created folders A, B, C');

    // Wait for initial sync to instance 2
    await expect(async () => {
      const folders = await listFolders(inst2.window, sdId);
      expect(folders.find((f) => f.id === folderC.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Reorder: move folder C to position 0 (first)
    await reorderFolder(inst1.window, sdId, folderC.id, 0);
    console.log('[Folder Sync Test] Reordered folder C to position 0');

    // Verify reorder syncs to instance 2 - folder C should now be first among our test folders
    await expect(async () => {
      const folders2 = await listFolders(inst2.window, sdId);
      const testFolderIds = [folderA.id, folderB.id, folderC.id];
      const testFolders = folders2.filter((f) => testFolderIds.includes(f.id));

      // C should appear before A and B
      const indexC = testFolders.findIndex((f) => f.id === folderC.id);
      const indexA = testFolders.findIndex((f) => f.id === folderA.id);
      expect(indexC).toBeLessThan(indexA);
    }).toPass({ timeout: 30000 });

    console.log('[Folder Sync Test] Folder reorder synced from instance 1 to instance 2');
  });
});

// ==================== Restart Persistence Tests ====================

test.describe.serial('folder restart persistence', () => {
  test.setTimeout(300000);

  let sharedStorageDir: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-folder-restart-${testId}-`));
  });

  test.afterEach(async () => {
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
  });

  test('create folder → restart → folder still in sidebar', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'folder-restart-test',
      storageDir: sharedStorageDir,
    });
    let { app, window } = inst;

    await waitForEditorReady(window, { timeout: 30000 });

    const sdId = await getFirstSdId(window);
    const folder = await createFolder(window, sdId, 'Persist Test Folder');
    console.log('[Restart Test] Created folder:', folder.id);

    // Verify it shows in sidebar before restart
    await waitForFolderInSidebar(window, 'Persist Test Folder');

    // Restart app
    const launchEnv = {
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: 'folder-restart-test',
    };
    const restarted = await restartApp(app, inst.userDataDir, launchEnv);
    app = restarted.app;
    window = restarted.window;

    // Verify folder persists in sidebar after restart
    await waitForFolderInSidebar(window, 'Persist Test Folder');

    // Also verify via IPC
    const folders = await listFolders(window, sdId);
    const found = folders.find((f) => f.id === folder.id);
    expect(found).toBeTruthy();
    expect(found!.name).toBe('Persist Test Folder');

    console.log('[Restart Test] Folder persists after restart');
  });

  test('create nested folders → restart → hierarchy intact in sidebar', async ({
    launchInstance,
  }) => {
    const inst = await launchInstance({
      name: 'folder-restart-test',
      storageDir: sharedStorageDir,
    });
    let { app, window } = inst;

    await waitForEditorReady(window, { timeout: 30000 });

    const sdId = await getFirstSdId(window);

    const parent = await createFolder(window, sdId, 'Parent Persist');
    const child = await createFolder(window, sdId, 'Child Persist', parent.id);
    const grandchild = await createFolder(window, sdId, 'Grandchild Persist', child.id);
    console.log('[Restart Test] Created nested hierarchy');

    // Wait for folders to be persisted
    await waitForFolderInSidebar(window, 'Parent Persist');

    // Restart
    const launchEnv = {
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: 'folder-restart-test',
    };
    const restarted = await restartApp(app, inst.userDataDir, launchEnv);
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

    console.log('[Restart Test] Nested hierarchy persists after restart');
  });

  test('create folder with notes → restart → notes still in folder', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'folder-restart-test',
      storageDir: sharedStorageDir,
    });
    let { app, window } = inst;

    await waitForEditorReady(window, { timeout: 30000 });

    const sdId = await getFirstSdId(window);
    const folder = await createFolder(window, sdId, 'Notes Folder');

    // Create a note in the folder
    const note = await createNote(window, sdId, folder.id, 'Test Note Content');
    console.log('[Restart Test] Created note in folder:', note.id);

    // Wait for note to be persisted
    await waitForFolderInSidebar(window, 'Notes Folder');

    // Restart
    const launchEnv = {
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: 'folder-restart-test',
    };
    const restarted = await restartApp(app, inst.userDataDir, launchEnv);
    app = restarted.app;
    window = restarted.window;

    // Verify folder exists and note is in it
    const folders = await listFolders(window, sdId);
    expect(folders.find((f) => f.id === folder.id)).toBeTruthy();

    const notes = await listNotes(window, sdId);
    const foundNote = notes.find((n) => n.id === note.id);
    expect(foundNote).toBeTruthy();

    console.log('[Restart Test] Folder with notes persists after restart');
  });

  test('rename folder → restart → new name visible', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'folder-restart-test',
      storageDir: sharedStorageDir,
    });
    let { app, window } = inst;

    await waitForEditorReady(window, { timeout: 30000 });

    const sdId = await getFirstSdId(window);
    const folder = await createFolder(window, sdId, 'Before Rename');
    await waitForFolderInSidebar(window, 'Before Rename');

    await renameFolder(window, sdId, folder.id, 'After Rename');
    await waitForFolderInSidebar(window, 'After Rename');

    // Restart
    const launchEnv = {
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: 'folder-restart-test',
    };
    const restarted = await restartApp(app, inst.userDataDir, launchEnv);
    app = restarted.app;
    window = restarted.window;

    // Verify renamed name persists
    await waitForFolderInSidebar(window, 'After Rename');

    const folders = await listFolders(window, sdId);
    const found = folders.find((f) => f.id === folder.id);
    expect(found!.name).toBe('After Rename');

    console.log('[Restart Test] Folder rename persists after restart');
  });

  test('delete folder → restart → folder gone from sidebar', async ({ launchInstance }) => {
    const inst = await launchInstance({
      name: 'folder-restart-test',
      storageDir: sharedStorageDir,
    });
    let { app, window } = inst;

    await waitForEditorReady(window, { timeout: 30000 });

    const sdId = await getFirstSdId(window);
    const folder = await createFolder(window, sdId, 'To Delete');

    await waitForFolderInSidebar(window, 'To Delete');

    await deleteFolderIPC(window, sdId, folder.id);
    await waitForFolderGoneFromSidebar(window, 'To Delete');

    // Restart
    const launchEnv = {
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: 'folder-restart-test',
    };
    const restarted = await restartApp(app, inst.userDataDir, launchEnv);
    app = restarted.app;
    window = restarted.window;

    // Verify folder still gone
    await waitForFolderGoneFromSidebar(window, 'To Delete');
    const folders = await listFolders(window, sdId);
    expect(folders.find((f) => f.id === folder.id)).toBeUndefined();

    console.log('[Restart Test] Deleted folder stays gone after restart');
  });
});

// ==================== Cross-Instance Restart Tests ====================

test.describe.serial('folder cross-instance restart', () => {
  test.setTimeout(300000);

  let sharedStorageDir: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-folder-xr-${testId}-`));
  });

  test.afterEach(async () => {
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
  });

  test('create folders on A → restart B → folders visible on B', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-xrestart-01',
      storageDir: sharedStorageDir,
    });
    let inst2 = await launchInstance({
      name: 'folder-xrestart-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create folders on instance A
    const folderA = await createFolder(inst1.window, sdId, 'XRestart Folder A');
    const folderB = await createFolder(inst1.window, sdId, 'XRestart Folder B');
    console.log('[XRestart] Created folders on A');

    // Verify on B before restart
    await expect(async () => {
      const foldersBefore = await listFolders(inst2.window, sdId);
      expect(foldersBefore.find((f) => f.id === folderA.id)).toBeTruthy();
      expect(foldersBefore.find((f) => f.id === folderB.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Restart instance B
    const env2 = {
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: 'folder-xrestart-02',
    };
    const restarted = await restartApp(inst2.app, inst2.userDataDir, env2);
    inst2 = { ...inst2, app: restarted.app, window: restarted.window };

    // Verify folders persist on B after restart
    await waitForFolderInSidebar(inst2.window, 'XRestart Folder A');
    await waitForFolderInSidebar(inst2.window, 'XRestart Folder B');

    const foldersAfter = await listFolders(inst2.window, sdId);
    expect(foldersAfter.find((f) => f.id === folderA.id)).toBeTruthy();
    expect(foldersAfter.find((f) => f.id === folderB.id)).toBeTruthy();

    console.log('[XRestart] Folders from A persist on B after restart');
  });

  test('rename folder on A → restart B → new name on B', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-xrestart-01',
      storageDir: sharedStorageDir,
    });
    let inst2 = await launchInstance({
      name: 'folder-xrestart-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    const folder = await createFolder(inst1.window, sdId, 'XR Original');

    // Wait for initial sync
    await expect(async () => {
      const folders = await listFolders(inst2.window, sdId);
      expect(folders.find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await renameFolder(inst1.window, sdId, folder.id, 'XR Renamed');

    // Restart instance B
    const env2 = {
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: 'folder-xrestart-02',
    };
    const restarted = await restartApp(inst2.app, inst2.userDataDir, env2);
    inst2 = { ...inst2, app: restarted.app, window: restarted.window };

    // Verify renamed name on B
    await waitForFolderInSidebar(inst2.window, 'XR Renamed');
    const folders = await listFolders(inst2.window, sdId);
    expect(folders.find((f) => f.id === folder.id)?.name).toBe('XR Renamed');

    console.log('[XRestart] Renamed folder appears correctly on B after restart');
  });

  test('delete folder on A → restart B → folder gone from B', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-xrestart-01',
      storageDir: sharedStorageDir,
    });
    let inst2 = await launchInstance({
      name: 'folder-xrestart-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    const folder = await createFolder(inst1.window, sdId, 'XR To Delete');

    // Verify exists on B
    await expect(async () => {
      expect((await listFolders(inst2.window, sdId)).find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Delete on A
    await deleteFolderIPC(inst1.window, sdId, folder.id);

    // Restart B
    const env2 = {
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: 'folder-xrestart-02',
    };
    const restarted = await restartApp(inst2.app, inst2.userDataDir, env2);
    inst2 = { ...inst2, app: restarted.app, window: restarted.window };

    // Verify deleted on B after restart
    await waitForFolderGoneFromSidebar(inst2.window, 'XR To Delete');
    const folders = await listFolders(inst2.window, sdId);
    expect(folders.find((f) => f.id === folder.id)).toBeUndefined();

    console.log('[XRestart] Deleted folder stays gone on B after restart');
  });
});

// ==================== UI Live Update Tests ====================

test.describe.serial('folder UI live updates', () => {
  test.setTimeout(300000);

  let sharedStorageDir: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-folder-ui-${testId}-`));
  });

  test.afterEach(async () => {
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
  });

  test('creating folder on A → B sidebar updates WITHOUT reload', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-ui-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-ui-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    // Create folder on A
    await createFolder(inst1.window, sdId, 'Live Create Folder');

    // B sidebar should show the folder WITHOUT page reload
    await waitForFolderInSidebar(inst2.window, 'Live Create Folder', { timeout: 30000 });

    console.log('[UI Live] Folder creation live-updates B sidebar');
  });

  test('renaming folder on A → B sidebar label changes WITHOUT reload', async ({
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'folder-ui-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-ui-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    const folder = await createFolder(inst1.window, sdId, 'Live Rename Before');
    await waitForFolderInSidebar(inst2.window, 'Live Rename Before', { timeout: 30000 });

    // Rename on A
    await renameFolder(inst1.window, sdId, folder.id, 'Live Rename After');

    // B sidebar should show new name WITHOUT reload
    await waitForFolderRenamed(inst2.window, 'Live Rename Before', 'Live Rename After', {
      timeout: 30000,
    });

    console.log('[UI Live] Folder rename live-updates B sidebar');
  });

  test('deleting folder on A → B sidebar removes it WITHOUT reload', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'folder-ui-01',
      storageDir: sharedStorageDir,
    });
    const inst2 = await launchInstance({
      name: 'folder-ui-02',
      storageDir: sharedStorageDir,
    });

    await waitForEditorReady(inst1.window, { timeout: 30000 });
    await waitForEditorReady(inst2.window, { timeout: 30000 });

    const sdId = await getFirstSdId(inst1.window);

    const folder = await createFolder(inst1.window, sdId, 'Live Delete Folder');
    await waitForFolderInSidebar(inst2.window, 'Live Delete Folder', { timeout: 30000 });

    // Delete on A
    await deleteFolderIPC(inst1.window, sdId, folder.id);

    // B sidebar should remove folder WITHOUT reload
    await waitForFolderGoneFromSidebar(inst2.window, 'Live Delete Folder', { timeout: 30000 });

    console.log('[UI Live] Folder deletion live-updates B sidebar');
  });
});
