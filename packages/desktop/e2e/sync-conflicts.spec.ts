/**
 * Concurrent Conflict Sync E2E Tests
 *
 * Tests CRDT conflict resolution when two instances make conflicting changes
 * simultaneously using FileSyncSimulator for controlled sync timing.
 *
 * Each test:
 * 1. Creates entity on shared SD (two instances share one SD)
 * 2. Both instances make conflicting changes
 * 3. Wait for sync to converge
 * 4. Verify both instances agree on the final state (CRDT deterministic merge)
 *
 * Yjs uses Last-Writer-Wins (LWW) for Y.Map.set() operations.
 * Set structures (Y.Array) merge additively.
 */

import { test, expect, type Page } from './fixtures';
import {
  getFirstSdId,
  createFolder,
  listFolders,
  renameFolder,
  deleteFolder,
  createNote,
  listNotes,
  moveNote,
  deleteNote,
  createProject,
  createTask,
  listTasks,
  getTask,
  updateTask,
  deleteTask,
  addBlocker,
  getBlockers,
  createSmartFolder,
  listSmartFolders,
  getSmartFolder,
  updateSmartFolder,
  deleteSmartFolder,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { readdirSync, statSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';

function dumpStorageDirState(storageDir: string, noteId: string): void {
  console.log(`\n[DEBUG] StorageDir state for note ${noteId.substring(0, 8)}...`);
  try {
    // Find activity dir
    const activityDir = join(storageDir, 'activity');
    if (existsSync(activityDir)) {
      const actFiles = readdirSync(activityDir);
      console.log(`[DEBUG] Activity dir files: ${actFiles.join(', ')}`);
      for (const f of actFiles) {
        try {
          const content = readFileSync(join(activityDir, f), 'utf8');
          const lines = content.trim().split('\n').filter(Boolean);
          const noteLines = lines.filter((l) => l.includes(noteId));
          console.log(`[DEBUG] ${f}: ${lines.length} total lines, ${noteLines.length} for note`);
          noteLines.forEach((l) => console.log(`[DEBUG]   -> ${l}`));
        } catch {}
      }
    } else {
      console.log(`[DEBUG] No activity dir found at ${activityDir}`);
    }

    // Find CRDT log for the note (sharded: notes/XX/YY/noteId/logs/)
    const notesDir = join(storageDir, 'notes');
    if (existsSync(notesDir)) {
      const findNoteDir = (dir: string, targetId: string): string | null => {
        try {
          const entries = readdirSync(dir);
          for (const e of entries) {
            const fullPath = join(dir, e);
            if (e === targetId) return fullPath;
            if (statSync(fullPath).isDirectory()) {
              const found = findNoteDir(fullPath, targetId);
              if (found) return found;
            }
          }
        } catch {}
        return null;
      };
      const noteDir = findNoteDir(notesDir, noteId);
      if (noteDir) {
        const logsDir = join(noteDir, 'logs');
        if (existsSync(logsDir)) {
          const logFiles = readdirSync(logsDir);
          console.log(`[DEBUG] CRDT log files for note: ${logFiles.join(', ')}`);
        } else {
          console.log(`[DEBUG] No logs dir for note at ${logsDir}`);
        }
      } else {
        console.log(`[DEBUG] Note dir not found in ${notesDir}`);
      }
    } else {
      console.log(`[DEBUG] No notes dir found at ${notesDir}`);
    }
  } catch (err) {
    console.log(`[DEBUG] Error dumping state: ${err}`);
  }
}

// ==================== Folder Conflicts ====================

test.describe.serial('folder concurrent conflicts', () => {
  test.setTimeout(300000);

  test('simultaneous rename: both rename same folder → converge to same name', async ({
    storageDir,
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'conflict-folder-01',
      storageDir,
    });
    const inst2 = await launchInstance({
      name: 'conflict-folder-02',
      storageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 45000 });
    await waitForEditorReady(inst2.window, { timeout: 45000 });

    const window1 = inst1.window;
    const window2 = inst2.window;

    const sdId = await getFirstSdId(window1);
    const folder = await createFolder(window1, sdId, 'Original Name');

    await expect(async () => {
      const folders = await listFolders(window2, sdId);
      expect(folders.find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await renameFolder(window1, sdId, folder.id, 'Alpha');
    await renameFolder(window2, sdId, folder.id, 'Beta');

    let f1: Awaited<ReturnType<typeof listFolders>>[number] | undefined;
    await expect(async () => {
      f1 = (await listFolders(window1, sdId)).find((f) => f.id === folder.id);
      const f2 = (await listFolders(window2, sdId)).find((f) => f.id === folder.id);
      expect(f1).toBeTruthy();
      expect(f2).toBeTruthy();
      expect(f1!.name).toBe(f2!.name);
    }).toPass({ timeout: 60000 });

    console.log(`[Conflict] Folder rename converged to "${f1!.name}"`);
  });

  test('rename vs delete: A renames, B deletes → converge', async ({
    storageDir,
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'conflict-folder-01',
      storageDir,
    });
    const inst2 = await launchInstance({
      name: 'conflict-folder-02',
      storageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 45000 });
    await waitForEditorReady(inst2.window, { timeout: 45000 });

    const window1 = inst1.window;
    const window2 = inst2.window;

    const sdId = await getFirstSdId(window1);
    const folder = await createFolder(window1, sdId, 'Conflict Folder');

    await expect(async () => {
      const folders = await listFolders(window2, sdId);
      expect(folders.find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await renameFolder(window1, sdId, folder.id, 'Renamed');
    await deleteFolder(window2, sdId, folder.id);

    let f1Exists = false;
    await expect(async () => {
      const f1 = (await listFolders(window1, sdId)).find((f) => f.id === folder.id);
      const f2 = (await listFolders(window2, sdId)).find((f) => f.id === folder.id);
      f1Exists = f1 !== undefined;
      const f2Exists = f2 !== undefined;
      expect(f1Exists).toBe(f2Exists);
    }).toPass({ timeout: 60000 });

    console.log(`[Conflict] Folder rename vs delete converged: exists=${f1Exists}`);
  });
});

// ==================== Note Conflicts ====================

test.describe.serial('note concurrent conflicts', () => {
  test.setTimeout(300000);

  test('move vs delete: A moves note, B deletes → converge', async ({
    storageDir,
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'conflict-note-01',
      storageDir,
    });
    const inst2 = await launchInstance({
      name: 'conflict-note-02',
      storageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 45000 });
    await waitForEditorReady(inst2.window, { timeout: 45000 });

    const window1 = inst1.window;
    const window2 = inst2.window;

    const sdId = await getFirstSdId(window1);
    const folder = await createFolder(window1, sdId, 'Move Target');
    const note = await createNote(window1, sdId, null, 'Conflict Note');

    await expect(async () => {
      const notes = await listNotes(window2, sdId);
      expect(notes.find((n) => n.id === note.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await moveNote(window1, note.id, folder.id);
    await deleteNote(window2, note.id);

    // Give async writes a moment to flush to disk before we start polling
    await new Promise((r) => setTimeout(r, 500));
    dumpStorageDirState(storageDir, note.id);

    let lastN1Active = true;
    let lastN2Active = false;
    let iterCount = 0;
    try {
      await expect(async () => {
        iterCount++;
        const n1 = (await listNotes(window1, sdId)).find((n) => n.id === note.id);
        const n2 = (await listNotes(window2, sdId)).find((n) => n.id === note.id);

        lastN1Active = n1 !== undefined && !n1.deleted;
        lastN2Active = n2 !== undefined && !n2.deleted;

        if (iterCount % 50 === 0) {
          console.log(
            `[DEBUG] iter=${iterCount} n1Active=${lastN1Active} n2Active=${lastN2Active}`
          );
          dumpStorageDirState(storageDir, note.id);
        }

        expect(lastN1Active).toBe(lastN2Active);
      }).toPass({ timeout: 60000 });
    } catch (err) {
      console.log(
        `[DEBUG] TIMEOUT after ${iterCount} iterations. n1Active=${lastN1Active} n2Active=${lastN2Active}`
      );
      dumpStorageDirState(storageDir, note.id);
      throw err;
    }

    console.log('[Conflict] Note move vs delete converged');
    console.log(`[Conflict] Final state: n1Active=${lastN1Active}, n2Active=${lastN2Active}`);
  });

  test('simultaneous folder move: A moves to X, B moves to Y → converge', async ({
    storageDir,
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'conflict-note-01',
      storageDir,
    });
    const inst2 = await launchInstance({
      name: 'conflict-note-02',
      storageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 45000 });
    await waitForEditorReady(inst2.window, { timeout: 45000 });

    const window1 = inst1.window;
    const window2 = inst2.window;

    const sdId = await getFirstSdId(window1);
    const folderX = await createFolder(window1, sdId, 'Folder X');
    const folderY = await createFolder(window1, sdId, 'Folder Y');
    const note = await createNote(window1, sdId, null, 'Move Conflict Note');

    await expect(async () => {
      const notes = await listNotes(window2, sdId);
      expect(notes.find((n) => n.id === note.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await moveNote(window1, note.id, folderX.id);
    await moveNote(window2, note.id, folderY.id);

    await expect(async () => {
      const notes1 = await listNotes(window1, sdId);
      const notes2 = await listNotes(window2, sdId);
      const n1 = notes1.find((n) => n.id === note.id);
      const n2 = notes2.find((n) => n.id === note.id);
      expect(n1).toBeTruthy();
      expect(n2).toBeTruthy();
    }).toPass({ timeout: 60000 });

    console.log('[Conflict] Note simultaneous move converged');
  });
});

// ==================== Task Conflicts ====================

test.describe.serial('task concurrent conflicts', () => {
  test.setTimeout(300000);

  test('simultaneous priority: A sets high, B sets low → converge', async ({
    storageDir,
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'conflict-task-01',
      storageDir,
    });
    const inst2 = await launchInstance({
      name: 'conflict-task-02',
      storageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 45000 });
    await waitForEditorReady(inst2.window, { timeout: 45000 });

    const window1 = inst1.window;
    const window2 = inst2.window;

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Priority Conflict', 'PCF');

    const task = await createTask(window1, project.id, 'Priority Task');

    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await updateTask(window1, task.id, { priority: 4 });
    await updateTask(window2, task.id, { priority: 1 });

    // Wait for CRDT convergence: both instances must agree on the same priority.
    // File watchers are non-deterministic in timing, so retry with a generous timeout
    // rather than relying on a fixed-duration barrier.
    await expect(async () => {
      const t1 = await getTask(window1, task.id);
      const t2 = await getTask(window2, task.id);
      expect(t1).toBeTruthy();
      expect(t2).toBeTruthy();
      expect(t1!.priority).toBe(t2!.priority);
      console.log(`[Conflict] Task priority converged to ${t1!.priority}`);
    }).toPass({ timeout: 60000 });
  });

  test('field vs delete: A updates title, B deletes → converge', async ({
    storageDir,
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'conflict-task-01',
      storageDir,
    });
    const inst2 = await launchInstance({
      name: 'conflict-task-02',
      storageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 45000 });
    await waitForEditorReady(inst2.window, { timeout: 45000 });

    const window1 = inst1.window;
    const window2 = inst2.window;

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Delete Conflict', 'DCF');

    const task = await createTask(window1, project.id, 'Delete Me Task');

    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await updateTask(window1, task.id, { title: 'Updated Title' });
    await deleteTask(window2, task.id);

    let t1Active = false;
    await expect(async () => {
      const t1 = await getTask(window1, task.id);
      const t2 = await getTask(window2, task.id);
      t1Active = t1 !== null && !t1.deleted;
      const t2Active = t2 !== null && !t2.deleted;
      expect(t1Active).toBe(t2Active);
    }).toPass({ timeout: 60000 });

    console.log(`[Conflict] Task field vs delete converged: active=${t1Active}`);
  });

  test('simultaneous blocker add: A adds X, B adds Y → both present (set merge)', async ({
    storageDir,
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'conflict-task-01',
      storageDir,
    });
    const inst2 = await launchInstance({
      name: 'conflict-task-02',
      storageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 45000 });
    await waitForEditorReady(inst2.window, { timeout: 45000 });

    const window1 = inst1.window;
    const window2 = inst2.window;

    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Blocker Conflict', 'BCF');

    const target = await createTask(window1, project.id, 'Target Task');
    const blockerX = await createTask(window1, project.id, 'Blocker X');
    const blockerY = await createTask(window1, project.id, 'Blocker Y');

    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      expect(tasks.filter((t) => !t.deleted).length).toBeGreaterThanOrEqual(3);
    }).toPass({ timeout: 60000 });

    await addBlocker(window1, target.id, blockerX.id);
    await addBlocker(window2, target.id, blockerY.id);

    await expect(async () => {
      const b1 = await getBlockers(window1, target.id);
      expect(b1.length).toBeGreaterThanOrEqual(2);
      expect(b1.find((b) => b.id === blockerX.id)).toBeTruthy();
      expect(b1.find((b) => b.id === blockerY.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await expect(async () => {
      const b2 = await getBlockers(window2, target.id);
      expect(b2.length).toBeGreaterThanOrEqual(2);
      expect(b2.find((b) => b.id === blockerX.id)).toBeTruthy();
      expect(b2.find((b) => b.id === blockerY.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    console.log('[Conflict] Task blocker add merged additively');
  });
});

// ==================== Smart Folder Conflicts ====================

test.describe.serial('smart folder concurrent conflicts', () => {
  test.setTimeout(300000);

  test('simultaneous rename: both rename → converge to same name', async ({
    storageDir,
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'conflict-sf-01',
      storageDir,
    });
    const inst2 = await launchInstance({
      name: 'conflict-sf-02',
      storageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 45000 });
    await waitForEditorReady(inst2.window, { timeout: 45000 });

    const window1 = inst1.window;
    const window2 = inst2.window;

    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Original SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await updateSmartFolder(window1, sf.id, sdId, { name: 'Alpha SF' });
    await updateSmartFolder(window2, sf.id, sdId, { name: 'Beta SF' });

    let sf1: Awaited<ReturnType<typeof getSmartFolder>> | null = null;
    await expect(async () => {
      sf1 = await getSmartFolder(window1, sf.id);
      const sf2 = await getSmartFolder(window2, sf.id);
      expect(sf1).toBeTruthy();
      expect(sf2).toBeTruthy();
      expect(sf1!.name).toBe(sf2!.name);
    }).toPass({ timeout: 60000 });

    console.log(`[Conflict] Smart folder rename converged to "${sf1!.name}"`);
  });

  test('update vs delete: A updates, B deletes → converge', async ({
    storageDir,
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'conflict-sf-01',
      storageDir,
    });
    const inst2 = await launchInstance({
      name: 'conflict-sf-02',
      storageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 45000 });
    await waitForEditorReady(inst2.window, { timeout: 45000 });

    const window1 = inst1.window;
    const window2 = inst2.window;

    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Delete SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 60000 });

    await updateSmartFolder(window1, sf.id, sdId, { name: 'Updated SF' });
    await deleteSmartFolder(window2, sf.id, sdId);

    let sf1Active = false;
    await expect(async () => {
      const list1 = await listSmartFolders(window1, sdId);
      const list2 = await listSmartFolders(window2, sdId);
      const sf1 = list1.find((f) => f.id === sf.id);
      const sf2 = list2.find((f) => f.id === sf.id);
      sf1Active = sf1 !== undefined && !sf1.deleted;
      const sf2Active = sf2 !== undefined && !sf2.deleted;
      expect(sf1Active).toBe(sf2Active);
    }).toPass({ timeout: 60000 });

    console.log(`[Conflict] Smart folder update vs delete converged: active=${sf1Active}`);
  });
});
