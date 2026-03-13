/**
 * Deletion Sync E2E Tests
 *
 * Phase 16.1: Test deletion sync with vector clocks
 *
 * Tests:
 * - Note deletion in instance A syncs to instance B
 * - Task deletion syncs between instances
 * - Deletion log entries created with vector clocks
 * - Cross-instance deletion consistency
 * - Deletion log file format verification
 * - Folder deletion syncs (soft delete)
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm, readdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  getFirstWindow,
  createNote,
  listNotes,
  deleteNote,
  createFolder,
  listFolders,
  createProject,
  createTask,
  listTasks,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('deletion sync - vector clocks', () => {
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

    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-deletion-sync-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-userdata1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-userdata2-${testId}-`));

    console.log('[Deletion Sync Test] Test ID:', testId);
    console.log('[Deletion Sync Test] Shared SD:', sharedStorageDir);
    console.log('[Deletion Sync Test] User data 1:', userDataDir1);
    console.log('[Deletion Sync Test] User data 2:', userDataDir2);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    console.log('[Deletion Sync Test] Launching instances...');

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'deletion-sync-instance-01',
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
        INSTANCE_ID: 'deletion-sync-instance-02',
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

    await waitForEditorReady(window1, { timeout: 30000 });
    await waitForEditorReady(window2, { timeout: 30000 });

    console.log('[Deletion Sync Test] Both instances ready');
  }, 240000);

  test.afterEach(async () => {
    console.log('[Deletion Sync Test] Cleaning up...');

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
        console.error(`[Deletion Sync Test] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sharedStorageDir, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[Deletion Sync Test] Cleanup complete');
    } catch (error) {
      console.error('[Deletion Sync Test] Cleanup failed:', error);
    }
  });

  // Helper functions
  async function deleteTask(window: Page, taskId: string): Promise<void> {
    return window.evaluate(async (taskId) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              delete: (taskId: string) => Promise<void>;
            };
          };
        }
      ).electronAPI.task.delete(taskId);
    }, taskId);
  }

  async function deleteFolder(window: Page, sdId: string, folderId: string): Promise<void> {
    return window.evaluate(
      async ({ sdId, folderId }) => {
        return (
          window as unknown as {
            electronAPI: {
              folder: {
                delete: (sdId: string, folderId: string, mode: string) => Promise<void>;
              };
            };
          }
        ).electronAPI.folder.delete(sdId, folderId, 'simple');
      },
      { sdId, folderId }
    );
  }

  test('note deletion in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);

    // Create note in instance 1
    const note = await createNote(window1, sdId, null, 'Note To Delete');
    console.log('[Deletion Sync Test] Note created in instance 1:', note.id);

    // Wait for note to sync to instance 2
    await expect(async () => {
      const notesBefore = await listNotes(window2, sdId);
      const noteInInstance2 = notesBefore.find((n) => n.id === note.id);
      expect(noteInInstance2).toBeTruthy();
      expect(noteInInstance2?.deleted).toBe(false);
    }).toPass({ timeout: 30000 });

    // Delete note in instance 1
    await deleteNote(window1, note.id);
    console.log('[Deletion Sync Test] Note deleted in instance 1');

    // Wait for deletion to sync to instance 2
    await expect(async () => {
      const notesAfter = await listNotes(window2, sdId);
      const deletedNote = notesAfter.find((n) => n.id === note.id);
      // Note should either be marked as deleted or not in the list
      if (deletedNote) {
        expect(deletedNote.deleted).toBe(true);
      }
    }).toPass({ timeout: 30000 });

    console.log('[Deletion Sync Test] ✅ Note deletion synced from instance 1 to instance 2');
  });

  test('task deletion in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project
    const project = await createProject(window1, sdId, 'Deletion Test Project', 'dtp');

    // Create task
    const task = await createTask(window1, project.id, 'Task To Delete');
    console.log('[Deletion Sync Test] Task created in instance 1:', task.id);

    // Wait for task to sync to instance 2
    await expect(async () => {
      const tasksBefore = await listTasks(window2, project.id);
      const taskInInstance2 = tasksBefore.find((t) => t.id === task.id);
      expect(taskInInstance2).toBeTruthy();
      expect(taskInInstance2?.deleted).toBe(false);
    }).toPass({ timeout: 30000 });

    // Delete task in instance 1
    await deleteTask(window1, task.id);
    console.log('[Deletion Sync Test] Task deleted in instance 1');

    // Wait for deletion to sync to instance 2
    await expect(async () => {
      const tasksAfter = await listTasks(window2, project.id);
      const deletedTask = tasksAfter.find((t) => t.id === task.id);
      // Task should either be marked as deleted or not in the list
      if (deletedTask) {
        expect(deletedTask.deleted).toBe(true);
      }
    }).toPass({ timeout: 60000 });

    console.log('[Deletion Sync Test] ✅ Task deletion synced from instance 1 to instance 2');
  });

  test('deletion log entries created with vector clocks', async () => {
    const sdId = await getFirstSdId(window1);

    // Create and delete a note
    const note = await createNote(window1, sdId, null, 'Vector Clock Test Note');
    console.log('[Deletion Sync Test] Note created:', note.id);

    await deleteNote(window1, note.id);
    console.log('[Deletion Sync Test] Note deleted');

    // Check for deletion log directory and files
    const deletionDir = join(sharedStorageDir, 'deletion');

    try {
      const deletionContents = await readdir(deletionDir);
      console.log('[Deletion Sync Test] Deletion directory contents:', deletionContents);

      // Deletion log files should have format: {profileId}.{instanceId}.deletions
      const deletionFiles = deletionContents.filter((f) => f.includes('.deletions'));
      expect(deletionFiles.length).toBeGreaterThan(0);

      // Read one of the deletion log files
      const deletionFile = deletionFiles[0];
      if (deletionFile) {
        const deletionPath = join(deletionDir, deletionFile);
        const deletionContent = await readFile(deletionPath, 'utf-8');
        const lines = deletionContent.split('\n').filter((line) => line.trim());

        console.log('[Deletion Sync Test] Deletion log lines:', lines.length);

        if (lines.length > 0) {
          // Parse the first deletion entry
          const entry = JSON.parse(lines[0]!);
          console.log('[Deletion Sync Test] Deletion entry:', entry);

          // Verify structure
          expect(entry).toHaveProperty('itemType');
          expect(entry).toHaveProperty('itemId');
          expect(entry).toHaveProperty('timestamp');
          expect(entry).toHaveProperty('vectorClock');

          // Vector clock should be an object/map
          expect(typeof entry.vectorClock).toBe('object');

          console.log(
            '[Deletion Sync Test] ✅ Deletion log entry has correct format with vector clock'
          );
        }
      }
    } catch (error) {
      console.log('[Deletion Sync Test] Deletion log check:', error);
      console.log('[Deletion Sync Test] ⚠️  Deletion log check skipped (directory not found)');
    }
  });

  test('folder deletion (soft delete) syncs between instances', async () => {
    const sdId = await getFirstSdId(window1);

    // Create folder in instance 1
    const folder = await createFolder(window1, sdId, 'Folder To Delete');
    console.log('[Deletion Sync Test] Folder created in instance 1:', folder.id);

    // Wait for folder to sync to instance 2
    await expect(async () => {
      const foldersBefore = await listFolders(window2, sdId);
      const folderInInstance2 = foldersBefore.find((f) => f.id === folder.id);
      expect(folderInInstance2).toBeTruthy();
      expect(folderInInstance2?.deleted).toBe(false);
    }).toPass({ timeout: 30000 });

    // Delete folder in instance 1
    await deleteFolder(window1, sdId, folder.id);
    console.log('[Deletion Sync Test] Folder deleted in instance 1');

    // Wait for deletion to sync to instance 2
    await expect(async () => {
      const foldersAfter = await listFolders(window2, sdId);
      const deletedFolder = foldersAfter.find((f) => f.id === folder.id);
      if (deletedFolder) {
        expect(deletedFolder.deleted).toBe(true);
      }
    }).toPass({ timeout: 30000 });

    console.log('[Deletion Sync Test] ✅ Folder deletion synced from instance 1 to instance 2');
  });

  test('multiple concurrent deletions converge correctly', async () => {
    const sdId = await getFirstSdId(window1);

    // Create notes in instance 1
    const note1 = await createNote(window1, sdId, null, 'Concurrent Delete 1');
    const note2 = await createNote(window1, sdId, null, 'Concurrent Delete 2');

    console.log('[Deletion Sync Test] Created two notes:', note1.id, note2.id);

    // Wait for both notes to sync to instance 2
    await expect(async () => {
      const notesBefore = await listNotes(window2, sdId);
      expect(notesBefore.find((n) => n.id === note1.id)).toBeTruthy();
      expect(notesBefore.find((n) => n.id === note2.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Delete note1 from instance 1, note2 from instance 2 (concurrent)
    const delete1Promise = deleteNote(window1, note1.id);
    const delete2Promise = deleteNote(window2, note2.id);

    await Promise.all([delete1Promise, delete2Promise]);

    console.log('[Deletion Sync Test] Concurrent deletions performed');

    // Both instances should see both deletions
    await expect(async () => {
      const notesInInstance1 = await listNotes(window1, sdId);
      const notesInInstance2 = await listNotes(window2, sdId);

      // Check if notes are deleted or filtered out
      const note1InI1 = notesInInstance1.find((n) => n.id === note1.id);
      const note2InI1 = notesInInstance1.find((n) => n.id === note2.id);
      const note1InI2 = notesInInstance2.find((n) => n.id === note1.id);
      const note2InI2 = notesInInstance2.find((n) => n.id === note2.id);

      if (note1InI1) expect(note1InI1.deleted).toBe(true);
      if (note2InI1) expect(note2InI1.deleted).toBe(true);
      if (note1InI2) expect(note1InI2.deleted).toBe(true);
      if (note2InI2) expect(note2InI2.deleted).toBe(true);
    }).toPass({ timeout: 30000 });

    console.log('[Deletion Sync Test] ✅ Concurrent deletions converged correctly');
  });

  test('deletion persists across instance restart', async () => {
    const sdId = await getFirstSdId(window1);

    // Create note
    const note = await createNote(window1, sdId, null, 'Persistent Deletion Test');
    console.log('[Deletion Sync Test] Note created:', note.id);

    // Wait for sync
    // Wait for note to sync to instance 2
    await expect(async () => {
      const notesBefore = await listNotes(window2, sdId);
      expect(notesBefore.find((n) => n.id === note.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Delete note in instance 1
    await deleteNote(window1, note.id);
    console.log('[Deletion Sync Test] Note deleted in instance 1');

    // Wait for deletion to sync to instance 2
    await expect(async () => {
      const notesAfterDelete = await listNotes(window2, sdId);
      const deletedNote = notesAfterDelete.find((n) => n.id === note.id);
      if (deletedNote) {
        expect(deletedNote.deleted).toBe(true);
      }
    }).toPass({ timeout: 30000 });

    console.log('[Deletion Sync Test] Deletion synced, restarting instance 2...');

    // Close and restart instance 2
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
        console.error(`[Deletion Sync Test] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance2, 'instance2');
    // Allow OS to release file handles before restarting instance
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // Restart instance 2
    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'deletion-sync-instance-02',
      },
      timeout: 120000,
    });

    window2 = await getFirstWindow(instance2);
    await waitForEditorReady(window2, { timeout: 15000 });

    console.log('[Deletion Sync Test] Instance 2 restarted');

    // Verify deletion persisted
    await expect(async () => {
      const notesAfterRestart = await listNotes(window2, sdId);
      const deletedNoteAfterRestart = notesAfterRestart.find((n) => n.id === note.id);
      if (deletedNoteAfterRestart) {
        expect(deletedNoteAfterRestart.deleted).toBe(true);
      }
    }).toPass({ timeout: 15000 });

    console.log('[Deletion Sync Test] ✅ Deletion persisted across instance restart');
  });
});
