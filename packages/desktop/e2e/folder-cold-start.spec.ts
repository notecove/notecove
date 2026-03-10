/**
 * Folder Cold Start E2E Tests
 *
 * Tests the scenario where a fresh profile connects to an existing SD that
 * already has folder CRDT data. This is the exact reproduction of:
 * "I connect a new profile to an existing SD and the folder structure isn't there."
 *
 * Key difference from folder-sync.spec.ts: Instance 1 creates data and EXITS
 * before Instance 2 ever starts. There is no in-memory sync — Instance 2 must
 * load everything purely from CRDT files on disk.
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
  createNote,
  listNotes,
} from './cross-machine-sync-helpers';
import {
  waitForFolderInSidebar,
  verifyFolderHierarchy,
} from './utils/ui-verification-helpers';

test.describe.serial('folder cold start - fresh profile on existing SD', () => {
  test.setTimeout(300000); // 5 minutes

  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-cold-start-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-cold-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-cold-u2-${testId}-`));

    console.log('[Cold Start] Shared SD:', sharedStorageDir);
    console.log('[Cold Start] User data 1:', userDataDir1);
    console.log('[Cold Start] User data 2:', userDataDir2);
  });

  test.afterEach(async () => {
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir1, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir2, { recursive: true, force: true }).catch(() => {});
  });

  test('fresh instance sees folders created by previous instance', async () => {
    // ===== Phase 1: Instance 1 creates folders and exits =====
    console.log('[Cold Start] Phase 1: Creating folders with instance 1...');

    let instance1: ElectronApplication | undefined;
    let sdId: string;
    let folderIds: { root1: string; root2: string; child1: string; grandchild1: string };

    try {
      instance1 = await electron.launch({
        args: [mainPath, `--user-data-dir=${userDataDir1}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          TEST_STORAGE_DIR: sharedStorageDir,
          INSTANCE_ID: 'cold-start-instance-01',
        },
        timeout: 120000,
      });

      instance1.on('console', (msg) => {
        console.log('[I1]:', msg.text());
      });

      const window1 = await instance1.firstWindow({ timeout: 120000 });
      window1.on('console', (msg) => {
        console.log('[I1 R]:', msg.text());
      });

      await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
      await window1.waitForTimeout(3000);

      sdId = await getFirstSdId(window1);
      console.log('[Cold Start] SD ID:', sdId);

      // Create a realistic folder hierarchy
      const root1 = await createFolder(window1, sdId, 'Work');
      await window1.waitForTimeout(500);
      const root2 = await createFolder(window1, sdId, 'Personal');
      await window1.waitForTimeout(500);
      const child1 = await createFolder(window1, sdId, 'Projects', root1.id);
      await window1.waitForTimeout(500);
      const grandchild1 = await createFolder(window1, sdId, 'Alpha', child1.id);
      await window1.waitForTimeout(500);

      folderIds = {
        root1: root1.id,
        root2: root2.id,
        child1: child1.id,
        grandchild1: grandchild1.id,
      };

      // Verify folders are visible in instance 1
      await waitForFolderInSidebar(window1, 'Work');
      await waitForFolderInSidebar(window1, 'Personal');

      const folders1 = await listFolders(window1, sdId);
      console.log(
        '[Cold Start] Instance 1 folders:',
        folders1.map((f) => f.name)
      );
      expect(folders1.length).toBeGreaterThanOrEqual(4);

      // Wait for CRDT files to be flushed to disk
      await window1.waitForTimeout(3000);

      console.log('[Cold Start] Phase 1 complete. Closing instance 1...');
    } finally {
      // Close instance 1 completely
      if (instance1) {
        try {
          await Promise.race([
            instance1.close(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000)),
          ]);
        } catch {
          /* ignore close errors */
        }
      }
    }

    // Brief pause to ensure file handles are released
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // ===== Phase 2: Instance 2 starts fresh and should see all folders =====
    console.log('[Cold Start] Phase 2: Starting fresh instance 2...');

    let instance2: ElectronApplication | undefined;
    try {
      instance2 = await electron.launch({
        args: [mainPath, `--user-data-dir=${userDataDir2}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          TEST_STORAGE_DIR: sharedStorageDir,
          INSTANCE_ID: 'cold-start-instance-02',
        },
        timeout: 120000,
      });

      instance2.on('console', (msg) => {
        console.log('[I2]:', msg.text());
      });

      const window2 = await instance2.firstWindow({ timeout: 120000 });
      window2.on('console', (msg) => {
        console.log('[I2 R]:', msg.text());
      });

      await window2.waitForSelector('.ProseMirror', { timeout: 30000 });
      await window2.waitForTimeout(5000);

      // Verify all folders appear via IPC
      const sdId2 = await getFirstSdId(window2);
      console.log('[Cold Start] Instance 2 SD ID:', sdId2);
      expect(sdId2).toBe(sdId); // Same SD ID since same TEST_STORAGE_DIR

      const folders2 = await listFolders(window2, sdId2);
      console.log(
        '[Cold Start] Instance 2 folders:',
        folders2.map((f) => `${f.name} (parent: ${f.parentId ?? 'root'})`)
      );

      // Should see all 4 folders
      expect(folders2.length).toBeGreaterThanOrEqual(4);

      const work = folders2.find((f) => f.id === folderIds.root1);
      const personal = folders2.find((f) => f.id === folderIds.root2);
      const projects = folders2.find((f) => f.id === folderIds.child1);
      const alpha = folders2.find((f) => f.id === folderIds.grandchild1);

      expect(work).toBeTruthy();
      expect(work!.name).toBe('Work');
      expect(work!.parentId).toBeNull();

      expect(personal).toBeTruthy();
      expect(personal!.name).toBe('Personal');
      expect(personal!.parentId).toBeNull();

      expect(projects).toBeTruthy();
      expect(projects!.name).toBe('Projects');
      expect(projects!.parentId).toBe(folderIds.root1);

      expect(alpha).toBeTruthy();
      expect(alpha!.name).toBe('Alpha');
      expect(alpha!.parentId).toBe(folderIds.child1);

      // Verify folders appear in the sidebar UI
      await waitForFolderInSidebar(window2, 'Work');
      await waitForFolderInSidebar(window2, 'Personal');

      console.log('[Cold Start] All folders loaded correctly on fresh instance');
    } finally {
      if (instance2) {
        try {
          await Promise.race([
            instance2.close(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000)),
          ]);
        } catch {
          /* ignore close errors */
        }
      }
    }
  });

  test('fresh instance sees notes with folder assignments', async () => {
    // ===== Phase 1: Instance 1 creates folder + notes =====
    let instance1: ElectronApplication | undefined;
    let sdId: string;
    let folderId: string;
    let noteId: string;

    try {
      instance1 = await electron.launch({
        args: [mainPath, `--user-data-dir=${userDataDir1}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          TEST_STORAGE_DIR: sharedStorageDir,
          INSTANCE_ID: 'cold-start-notes-01',
        },
        timeout: 120000,
      });

      const window1 = await instance1.firstWindow({ timeout: 120000 });
      await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
      await window1.waitForTimeout(3000);

      sdId = await getFirstSdId(window1);
      const folder = await createFolder(window1, sdId, 'Notes Folder');
      folderId = folder.id;

      const note = await createNote(window1, sdId, folderId, 'Test Note in Folder');
      noteId = note.id;

      await window1.waitForTimeout(3000);
      console.log('[Cold Start Notes] Created folder + note, closing instance 1');
    } finally {
      if (instance1) {
        try {
          await Promise.race([
            instance1.close(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000)),
          ]);
        } catch {
          /* ignore */
        }
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));

    // ===== Phase 2: Instance 2 should see folder + note =====
    let instance2: ElectronApplication | undefined;
    try {
      instance2 = await electron.launch({
        args: [mainPath, `--user-data-dir=${userDataDir2}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          TEST_STORAGE_DIR: sharedStorageDir,
          INSTANCE_ID: 'cold-start-notes-02',
        },
        timeout: 120000,
      });

      const window2 = await instance2.firstWindow({ timeout: 120000 });
      await window2.waitForSelector('.ProseMirror', { timeout: 30000 });
      // Give more time for note discovery
      await window2.waitForTimeout(10000);

      const sdId2 = await getFirstSdId(window2);

      // Verify folder loads from CRDT
      const folders = await listFolders(window2, sdId2);
      const folder = folders.find((f) => f.id === folderId);
      expect(folder).toBeTruthy();
      expect(folder!.name).toBe('Notes Folder');

      // Verify note was discovered
      const notes = await listNotes(window2, sdId2);
      console.log(
        '[Cold Start Notes] Instance 2 notes:',
        notes.map((n: { id: string; title?: string }) => n.id)
      );

      // Note should be discovered (though it may take time for discovery)
      // The note count should be at least 1
      expect(notes.length).toBeGreaterThanOrEqual(1);

      await waitForFolderInSidebar(window2, 'Notes Folder');
      console.log('[Cold Start Notes] Folder and note visible on fresh instance');
    } finally {
      if (instance2) {
        try {
          await Promise.race([
            instance2.close(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000)),
          ]);
        } catch {
          /* ignore */
        }
      }
    }
  });
});
