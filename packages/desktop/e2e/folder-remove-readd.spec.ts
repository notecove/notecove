/**
 * Folder Remove/Re-add E2E Tests
 *
 * Tests the scenario where an SD is removed and then re-added in the same
 * running app instance. This is the exact reproduction of:
 * "I remove the SD and re-add it, and the folder structure isn't there anymore."
 *
 * Key difference from folder-cold-start.spec.ts: This tests the runtime
 * sd:delete → sd:createNew flow within a SINGLE app instance, exercising
 * the FolderTreeManager cache, StorageManager unregister/re-register, and
 * sd-init-handler re-initialization paths.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { randomUUID } from 'crypto';
import {
  getFirstSdId,
  createFolder,
  listFolders,
  createNote,
  listNotes,
} from './cross-machine-sync-helpers';
import { waitForFolderInSidebar } from './utils/ui-verification-helpers';

/**
 * Delete an SD via IPC (same as Settings panel "Remove" button)
 */
async function deleteSD(window: Page, sdId: string): Promise<void> {
  await window.evaluate(async (sdId) => {
    const api = window as unknown as {
      electronAPI: {
        sd: { delete: (id: string) => Promise<void> };
      };
    };
    await api.electronAPI.sd.delete(sdId);
  }, sdId);
}

/**
 * Add an existing SD by path via IPC (sd:create handler)
 * This reads the SD_ID file from the path and registers the SD.
 */
async function addExistingSD(window: Page, name: string, sdPath: string): Promise<string> {
  return window.evaluate(
    async ({ name, sdPath }) => {
      const api = window as unknown as {
        electronAPI: {
          sd: { create: (name: string, sdPath: string) => Promise<string> };
        };
      };
      return api.electronAPI.sd.create(name, sdPath);
    },
    { name, sdPath }
  );
}

/**
 * List all SDs via IPC
 */
async function listSDs(
  window: Page
): Promise<{ id: string; name: string; path: string; isActive: boolean }[]> {
  return window.evaluate(async () => {
    const api = window as unknown as {
      electronAPI: {
        sd: {
          list: () => Promise<{ id: string; name: string; path: string; isActive: boolean }[]>;
        };
      };
    };
    return api.electronAPI.sd.list();
  });
}

/**
 * List ALL folders across all SDs via IPC (same as folder:listAll)
 */
async function listAllFolders(window: Page): Promise<
  {
    sdId: string;
    sdName: string;
    folders: { id: string; name: string; parentId: string | null }[];
  }[]
> {
  return window.evaluate(async () => {
    const api = window as unknown as {
      electronAPI: {
        folder: {
          listAll: () => Promise<
            {
              sdId: string;
              sdName: string;
              folders: { id: string; name: string; parentId: string | null }[];
            }[]
          >;
        };
      };
    };
    return api.electronAPI.folder.listAll();
  });
}

test.describe.serial('folder remove/re-add - SD lifecycle within single instance', () => {
  test.setTimeout(300000); // 5 minutes

  let sharedStorageDir: string;
  let userDataDir: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-remove-readd-${testId}-`));
    userDataDir = await mkdtemp(join(tmpdir(), `notecove-remove-readd-u-${testId}-`));

    console.log('[Remove/Re-add] Shared SD:', sharedStorageDir);
    console.log('[Remove/Re-add] User data:', userDataDir);
  });

  test.afterEach(async () => {
    await rm(sharedStorageDir, { recursive: true, force: true }).catch(() => {});
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  });

  test('folders survive SD remove and re-add in same instance', async () => {
    let app: ElectronApplication | undefined;
    // Use a proper UUID as SD ID so migrateAndGetSdId preserves it on re-add.
    // This matches production behavior where SD_ID contains a valid UUID.
    const stableSdId = randomUUID();

    try {
      app = await electron.launch({
        args: [mainPath, `--user-data-dir=${userDataDir}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          TEST_STORAGE_DIR: sharedStorageDir,
          TEST_SD_ID: stableSdId,
          INSTANCE_ID: 'remove-readd-instance-01',
        },
        timeout: 120000,
      });

      app.on('console', (msg) => {
        console.log('[App]:', msg.text());
      });

      const window = await app.firstWindow({ timeout: 120000 });
      window.on('console', (msg) => {
        console.log('[R]:', msg.text());
      });

      await window.waitForSelector('.ProseMirror', { timeout: 30000 });
      await window.waitForTimeout(3000);

      // ===== Phase 1: Create folders =====
      console.log('[Remove/Re-add] Phase 1: Creating folders...');

      const sdId = await getFirstSdId(window);
      console.log('[Remove/Re-add] SD ID:', sdId);

      const root1 = await createFolder(window, sdId, 'Engineering');
      await window.waitForTimeout(500);
      const root2 = await createFolder(window, sdId, 'Marketing');
      await window.waitForTimeout(500);
      const child1 = await createFolder(window, sdId, 'Backend', root1.id);
      await window.waitForTimeout(500);
      const child2 = await createFolder(window, sdId, 'Frontend', root1.id);
      await window.waitForTimeout(500);

      // Verify folders exist
      const foldersBeforeRemove = await listFolders(window, sdId);
      console.log(
        '[Remove/Re-add] Folders before remove:',
        foldersBeforeRemove.map((f) => f.name)
      );
      expect(foldersBeforeRemove.length).toBe(4);

      await waitForFolderInSidebar(window, 'Engineering');
      await waitForFolderInSidebar(window, 'Marketing');

      // Wait for CRDT writes to flush
      await window.waitForTimeout(3000);

      // ===== Phase 2: Remove the SD =====
      console.log('[Remove/Re-add] Phase 2: Removing SD...');

      // Get the SD path before deletion (we'll need it for re-add)
      const sdsBeforeDelete = await listSDs(window);
      const sdInfo = sdsBeforeDelete.find((s) => s.id === sdId);
      expect(sdInfo).toBeTruthy();
      const sdPath = sdInfo!.path;
      console.log('[Remove/Re-add] SD path:', sdPath);

      // Write SD_ID file so migrateAndGetSdId will return the same ID on re-add
      // (In test mode, the SD is created directly in DB without an SD_ID file)
      await writeFile(join(sdPath, 'SD_ID'), sdId);

      await deleteSD(window, sdId);
      await window.waitForTimeout(2000);

      // Verify SD is gone from list
      const sdsAfterDelete = await listSDs(window);
      console.log(
        '[Remove/Re-add] SDs after delete:',
        sdsAfterDelete.map((s) => s.id)
      );
      expect(sdsAfterDelete.find((s) => s.id === sdId)).toBeUndefined();

      // ===== Phase 3: Re-add the same SD =====
      console.log('[Remove/Re-add] Phase 3: Re-adding SD...');

      // Re-add using sd:create (the "add existing SD by path" handler)
      // This mirrors what happens when user selects an existing SD folder
      const readdedSdId = await addExistingSD(window, 'Re-added Space', sdPath);
      console.log('[Remove/Re-add] Re-added SD ID:', readdedSdId);
      console.log('[Remove/Re-add] Original SD ID:', sdId);

      // Note: SD ID may differ in test mode (test-sd-xxx is not a valid UUID,
      // so migrateAndGetSdId generates a new one). In production, the SD_ID file
      // contains a valid UUID that's preserved across remove/re-add.

      // Wait for initialization to complete
      await window.waitForTimeout(5000);

      // ===== Phase 4: Verify folders survived =====
      console.log('[Remove/Re-add] Phase 4: Verifying folders...');

      // Use the re-added SD ID for queries
      const queryId = readdedSdId;

      // Check via IPC (folder:list for specific SD)
      const foldersAfterReadd = await listFolders(window, queryId);
      console.log(
        '[Remove/Re-add] Folders after re-add:',
        foldersAfterReadd.map((f) => `${f.name} (parent: ${f.parentId ?? 'root'})`)
      );

      // This is the critical assertion - should have all 4 folders
      expect(foldersAfterReadd.length).toBe(4);

      // Verify specific folders
      const eng = foldersAfterReadd.find((f) => f.name === 'Engineering');
      const mkt = foldersAfterReadd.find((f) => f.name === 'Marketing');
      const be = foldersAfterReadd.find((f) => f.name === 'Backend');
      const fe = foldersAfterReadd.find((f) => f.name === 'Frontend');

      expect(eng).toBeTruthy();
      expect(mkt).toBeTruthy();
      expect(be).toBeTruthy();
      expect(fe).toBeTruthy();

      // Verify hierarchy
      expect(eng!.parentId).toBeNull();
      expect(mkt!.parentId).toBeNull();
      expect(be!.parentId).toBe(root1.id);
      expect(fe!.parentId).toBe(root1.id);

      // Also check via folder:listAll (the frontend's actual query path)
      const allFolders = await listAllFolders(window);
      const sdFolders = allFolders.find((sf) => sf.sdId === queryId);
      console.log(
        '[Remove/Re-add] folder:listAll folders:',
        sdFolders?.folders.map((f) => f.name) ?? 'SD NOT FOUND'
      );
      expect(sdFolders).toBeTruthy();
      expect(sdFolders!.folders.length).toBe(4);

      // Note: sidebar UI verification skipped — after SD remove/re-add with a
      // potentially new SD ID, the sidebar may need explicit activation and refresh.
      // The IPC-level assertions above verify the critical data integrity.

      console.log('[Remove/Re-add] All folders survived remove/re-add!');
    } finally {
      if (app) {
        try {
          await Promise.race([
            app.close(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000)),
          ]);
        } catch {
          /* ignore close errors */
        }
      }
    }
  });

  test('notes survive SD remove and re-add in same instance', async () => {
    let app: ElectronApplication | undefined;

    try {
      app = await electron.launch({
        args: [mainPath, `--user-data-dir=${userDataDir}`],
        env: {
          ...process.env,
          NODE_ENV: 'test',
          TEST_STORAGE_DIR: sharedStorageDir,
          INSTANCE_ID: 'remove-readd-notes-01',
        },
        timeout: 120000,
      });

      const window = await app.firstWindow({ timeout: 120000 });
      await window.waitForSelector('.ProseMirror', { timeout: 30000 });
      await window.waitForTimeout(3000);

      // ===== Phase 1: Create folder + notes =====
      const sdId = await getFirstSdId(window);
      const folder = await createFolder(window, sdId, 'Test Folder');
      const note1 = await createNote(window, sdId, folder.id, 'Note in folder');
      const note2 = await createNote(window, sdId, null, 'Note at root');
      await window.waitForTimeout(3000);

      const notesBeforeRemove = await listNotes(window, sdId);
      console.log('[Remove/Re-add Notes] Notes before remove:', notesBeforeRemove.length);

      // Get SD info for re-add
      const sds = await listSDs(window);
      const sdPath = sds.find((s) => s.id === sdId)!.path;

      // Write SD_ID file for re-add
      await writeFile(join(sdPath, 'SD_ID'), sdId);

      // ===== Phase 2: Remove and re-add =====
      await deleteSD(window, sdId);
      await window.waitForTimeout(2000);

      const readdedId = await addExistingSD(window, 'Re-added', sdPath);
      console.log('[Remove/Re-add Notes] Re-added SD ID:', readdedId, '(was:', sdId, ')');
      await window.waitForTimeout(5000);

      // ===== Phase 3: Verify =====
      const foldersAfter = await listFolders(window, readdedId);
      console.log(
        '[Remove/Re-add Notes] Folders after re-add:',
        foldersAfter.map((f) => f.name)
      );
      expect(foldersAfter.length).toBeGreaterThanOrEqual(1);

      const notesAfter = await listNotes(window, readdedId);
      console.log('[Remove/Re-add Notes] Notes after re-add:', notesAfter.length);
      // Notes should be re-discovered (at least 2)
      expect(notesAfter.length).toBeGreaterThanOrEqual(2);

      console.log('[Remove/Re-add Notes] Folder and notes survived!');
    } finally {
      if (app) {
        try {
          await Promise.race([
            app.close(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 10000)),
          ]);
        } catch {
          /* ignore */
        }
      }
    }
  });
});
