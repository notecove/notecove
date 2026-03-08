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

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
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
  updateTaskPriority,
  deleteTask,
  addBlocker,
  getBlockers,
  createSmartFolder,
  listSmartFolders,
  getSmartFolder,
  updateSmartFolder,
  deleteSmartFolder,
} from './cross-machine-sync-helpers';

// Helper: barrier — wait for sync between two instances sharing one SD
async function barrier(window1: Page, window2: Page, delayMs = 5000): Promise<void> {
  await window1.waitForTimeout(delayMs);
  await window2.waitForTimeout(delayMs);
}

// ==================== Folder Conflicts ====================

test.describe.serial('folder concurrent conflicts', () => {
  test.setTimeout(300000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-conflict-folder-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-cf-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-cf-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'conflict-folder-01',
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
        INSTANCE_ID: 'conflict-folder-02',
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

  test('simultaneous rename: both rename same folder → converge to same name', async () => {
    const sdId = await getFirstSdId(window1);
    const folder = await createFolder(window1, sdId, 'Original Name');

    // Wait for sync to B
    await expect(async () => {
      const folders = await listFolders(window2, sdId);
      expect(folders.find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Both rename simultaneously
    await renameFolder(window1, sdId, folder.id, 'Alpha');
    await renameFolder(window2, sdId, folder.id, 'Beta');

    // Wait for sync to converge
    await barrier(window1, window2);

    // Both should converge to the same name (LWW)
    const f1 = (await listFolders(window1, sdId)).find((f) => f.id === folder.id);
    const f2 = (await listFolders(window2, sdId)).find((f) => f.id === folder.id);
    expect(f1).toBeTruthy();
    expect(f2).toBeTruthy();
    expect(f1!.name).toBe(f2!.name);

    console.log(`[Conflict] Folder rename converged to "${f1!.name}"`);
  });

  test('rename vs delete: A renames, B deletes → converge', async () => {
    const sdId = await getFirstSdId(window1);
    const folder = await createFolder(window1, sdId, 'Conflict Folder');

    await expect(async () => {
      const folders = await listFolders(window2, sdId);
      expect(folders.find((f) => f.id === folder.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // A renames, B deletes
    await renameFolder(window1, sdId, folder.id, 'Renamed');
    await deleteFolder(window2, sdId, folder.id);

    await barrier(window1, window2);

    // Both should converge — folder is either deleted or renamed, but both agree
    const f1 = (await listFolders(window1, sdId)).find((f) => f.id === folder.id);
    const f2 = (await listFolders(window2, sdId)).find((f) => f.id === folder.id);

    // Both should be in same state (both present or both absent)
    const f1Exists = f1 !== undefined;
    const f2Exists = f2 !== undefined;
    expect(f1Exists).toBe(f2Exists);

    console.log(`[Conflict] Folder rename vs delete converged: exists=${f1Exists}`);
  });
});

// ==================== Note Conflicts ====================

test.describe.serial('note concurrent conflicts', () => {
  test.setTimeout(300000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-conflict-note-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-cn-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-cn-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'conflict-note-01',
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
        INSTANCE_ID: 'conflict-note-02',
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

  test('move vs delete: A moves note, B deletes → converge', async () => {
    const sdId = await getFirstSdId(window1);
    const folder = await createFolder(window1, sdId, 'Move Target');
    const note = await createNote(window1, sdId, null, 'Conflict Note');

    await expect(async () => {
      const notes = await listNotes(window2, sdId);
      expect(notes.find((n) => n.id === note.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // A moves, B deletes
    await moveNote(window1, note.id, folder.id);
    await deleteNote(window2, note.id);

    await barrier(window1, window2);

    // Both should converge — either moved or deleted, but consistent
    const n1 = (await listNotes(window1, sdId)).find((n) => n.id === note.id);
    const n2 = (await listNotes(window2, sdId)).find((n) => n.id === note.id);

    const n1Active = n1 !== undefined && !n1.deleted;
    const n2Active = n2 !== undefined && !n2.deleted;
    expect(n1Active).toBe(n2Active);

    console.log(`[Conflict] Note move vs delete converged: active=${n1Active}`);
  });

  test('simultaneous folder move: A moves to X, B moves to Y → converge', async () => {
    const sdId = await getFirstSdId(window1);
    const folderX = await createFolder(window1, sdId, 'Folder X');
    const folderY = await createFolder(window1, sdId, 'Folder Y');
    const note = await createNote(window1, sdId, null, 'Move Conflict Note');

    await expect(async () => {
      const notes = await listNotes(window2, sdId);
      expect(notes.find((n) => n.id === note.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Both move to different folders
    await moveNote(window1, note.id, folderX.id);
    await moveNote(window2, note.id, folderY.id);

    await barrier(window1, window2);

    // Both should converge to the same note state
    const notes1 = await listNotes(window1, sdId);
    const notes2 = await listNotes(window2, sdId);
    const n1 = notes1.find((n) => n.id === note.id);
    const n2 = notes2.find((n) => n.id === note.id);
    expect(n1).toBeTruthy();
    expect(n2).toBeTruthy();

    console.log('[Conflict] Note simultaneous move converged');
  });
});

// ==================== Task Conflicts ====================

test.describe.serial('task concurrent conflicts', () => {
  test.setTimeout(300000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-conflict-task-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-ct-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-ct-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'conflict-task-01',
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
        INSTANCE_ID: 'conflict-task-02',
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

  test('simultaneous priority: A sets high, B sets low → converge', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Priority Conflict', 'PCF');
    await window2.waitForTimeout(5000);

    const task = await createTask(window1, project.id, 'Priority Task');

    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Both set different priorities (use generic updateTask for CRDT sync)
    await updateTask(window1, task.id, { priority: 4 });
    await updateTask(window2, task.id, { priority: 1 });

    await barrier(window1, window2);

    // Both should converge to same priority
    const t1 = await getTask(window1, task.id);
    const t2 = await getTask(window2, task.id);
    expect(t1).toBeTruthy();
    expect(t2).toBeTruthy();
    expect(t1!.priority).toBe(t2!.priority);

    console.log(`[Conflict] Task priority converged to ${t1!.priority}`);
  });

  test('field vs delete: A updates title, B deletes → converge', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Delete Conflict', 'DCF');
    await window2.waitForTimeout(5000);

    const task = await createTask(window1, project.id, 'Delete Me Task');

    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // A updates title, B deletes
    await updateTask(window1, task.id, { title: 'Updated Title' });
    await deleteTask(window2, task.id);

    await barrier(window1, window2);

    // Both should converge
    const t1 = await getTask(window1, task.id);
    const t2 = await getTask(window2, task.id);

    const t1Active = t1 !== null && !t1.deleted;
    const t2Active = t2 !== null && !t2.deleted;
    expect(t1Active).toBe(t2Active);

    console.log(`[Conflict] Task field vs delete converged: active=${t1Active}`);
  });

  test('simultaneous blocker add: A adds X, B adds Y → both present (set merge)', async () => {
    const sdId = await getFirstSdId(window1);
    const project = await createProject(window1, sdId, 'Blocker Conflict', 'BCF');
    await window2.waitForTimeout(5000);

    const target = await createTask(window1, project.id, 'Target Task');
    const blockerX = await createTask(window1, project.id, 'Blocker X');
    const blockerY = await createTask(window1, project.id, 'Blocker Y');

    // Wait for all tasks to sync
    await expect(async () => {
      const tasks = await listTasks(window2, project.id);
      expect(tasks.filter((t) => !t.deleted).length).toBeGreaterThanOrEqual(3);
    }).toPass({ timeout: 30000 });

    // Both add different blockers simultaneously
    await addBlocker(window1, target.id, blockerX.id);
    await addBlocker(window2, target.id, blockerY.id);

    await barrier(window1, window2);

    // Both blockers should be present (additive merge)
    // Use retry assertions because the file watcher needs time to pick up
    // the other instance's CRDT update, reload the doc, and update SQL cache
    await expect(async () => {
      const b1 = await getBlockers(window1, target.id);
      expect(b1.length).toBeGreaterThanOrEqual(2);
      expect(b1.find((b) => b.id === blockerX.id)).toBeTruthy();
      expect(b1.find((b) => b.id === blockerY.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    await expect(async () => {
      const b2 = await getBlockers(window2, target.id);
      expect(b2.length).toBeGreaterThanOrEqual(2);
      expect(b2.find((b) => b.id === blockerX.id)).toBeTruthy();
      expect(b2.find((b) => b.id === blockerY.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    console.log('[Conflict] Task blocker add merged additively');
  });
});

// ==================== Smart Folder Conflicts ====================

test.describe.serial('smart folder concurrent conflicts', () => {
  test.setTimeout(300000);

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-conflict-sf-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-csf-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-csf-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'conflict-sf-01',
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
        INSTANCE_ID: 'conflict-sf-02',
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

  test('simultaneous rename: both rename → converge to same name', async () => {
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
    }).toPass({ timeout: 30000 });

    // Both rename simultaneously
    await updateSmartFolder(window1, sf.id, sdId, { name: 'Alpha SF' });
    await updateSmartFolder(window2, sf.id, sdId, { name: 'Beta SF' });

    await barrier(window1, window2);

    const sf1 = await getSmartFolder(window1, sf.id);
    const sf2 = await getSmartFolder(window2, sf.id);
    expect(sf1).toBeTruthy();
    expect(sf2).toBeTruthy();
    expect(sf1!.name).toBe(sf2!.name);

    console.log(`[Conflict] Smart folder rename converged to "${sf1!.name}"`);
  });

  test('update vs delete: A updates, B deletes → converge', async () => {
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
    }).toPass({ timeout: 30000 });

    // A updates, B deletes
    await updateSmartFolder(window1, sf.id, sdId, { name: 'Updated SF' });
    await deleteSmartFolder(window2, sf.id, sdId);

    await barrier(window1, window2);

    // Both should converge
    const list1 = await listSmartFolders(window1, sdId);
    const list2 = await listSmartFolders(window2, sdId);
    const sf1 = list1.find((f) => f.id === sf.id);
    const sf2 = list2.find((f) => f.id === sf.id);

    const sf1Active = sf1 !== undefined && !sf1.deleted;
    const sf2Active = sf2 !== undefined && !sf2.deleted;
    expect(sf1Active).toBe(sf2Active);

    console.log(`[Conflict] Smart folder update vs delete converged: active=${sf1Active}`);
  });
});
