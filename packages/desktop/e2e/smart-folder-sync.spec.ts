/**
 * Smart Folder Sync E2E Tests
 *
 * Tests smart folder sync across multiple desktop instances.
 * Smart folders use a singleton CRDT doc per SD at {SD}/virtual-folders/logs/.
 *
 * - Cross-instance CRUD per field (name, icon, filter, sort, deleted)
 * - Restart persistence
 * - UI live updates (sidebar reflects changes WITHOUT reload)
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createSmartFolder,
  listSmartFolders,
  getSmartFolder,
  updateSmartFolder,
  deleteSmartFolder,
} from './cross-machine-sync-helpers';
import { restartApp } from './utils/multi-instance-helpers';
import {
  waitForSmartFolderInSidebar,
  waitForSmartFolderGoneFromSidebar,
} from './utils/ui-verification-helpers';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

// ==================== Cross-Instance Per-Field Sync ====================

test.describe.serial('smart folder cross-instance sync', () => {
  test.setTimeout(300000);

  test('name: create smart folder on A → appears on B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const sf = await createSmartFolder(
        inst1.window,
        sdId,
        'Test SF',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      await expect(async () => {
        const list = await listSmartFolders(inst2.window, sdId);
        const found = list.find((f) => f.id === sf.id);
        expect(found).toBeTruthy();
        expect(found!.name).toBe('Test SF');
      }).toPass({ timeout: 30000 });

      console.log('[SF Sync] create synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('name: rename on A → B sees new name', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const sf = await createSmartFolder(
        inst1.window,
        sdId,
        'Old SF Name',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      await expect(async () => {
        const list = await listSmartFolders(inst2.window, sdId);
        expect(list.find((f) => f.id === sf.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateSmartFolder(inst1.window, sf.id, sdId, { name: 'New SF Name' });

      await expect(async () => {
        const list = await listSmartFolders(inst2.window, sdId);
        const found = list.find((f) => f.id === sf.id);
        expect(found).toBeTruthy();
        expect(found!.name).toBe('New SF Name');
      }).toPass({ timeout: 30000 });

      console.log('[SF Sync] rename synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('icon: change icon on A → B sees new icon', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const sf = await createSmartFolder(
        inst1.window,
        sdId,
        'Icon SF',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      await expect(async () => {
        const list = await listSmartFolders(inst2.window, sdId);
        expect(list.find((f) => f.id === sf.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateSmartFolder(inst1.window, sf.id, sdId, { icon: 'heart' });

      await expect(async () => {
        const item = await getSmartFolder(inst2.window, sf.id);
        expect(item).toBeTruthy();
        expect(item!.icon).toBe('heart');
      }).toPass({ timeout: 30000 });

      console.log('[SF Sync] icon change synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('filter: update filter on A → B query config changes', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const sf = await createSmartFolder(
        inst1.window,
        sdId,
        'Filter SF',
        'star',
        { tags: ['work'] },
        { field: 'modified', direction: 'desc' }
      );

      await expect(async () => {
        const list = await listSmartFolders(inst2.window, sdId);
        expect(list.find((f) => f.id === sf.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateSmartFolder(inst1.window, sf.id, sdId, { filter: { tags: ['personal'] } });

      await expect(async () => {
        const item = await getSmartFolder(inst2.window, sf.id);
        expect(item).toBeTruthy();
        const filter = JSON.parse(item!.filterJson);
        expect(filter.tags).toContain('personal');
      }).toPass({ timeout: 30000 });

      console.log('[SF Sync] filter update synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('sort: update sort on A → B sort config changes', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const sf = await createSmartFolder(
        inst1.window,
        sdId,
        'Sort SF',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      await expect(async () => {
        const list = await listSmartFolders(inst2.window, sdId);
        expect(list.find((f) => f.id === sf.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateSmartFolder(inst1.window, sf.id, sdId, {
        sort: { field: 'created', direction: 'asc' },
      });

      await expect(async () => {
        const item = await getSmartFolder(inst2.window, sf.id);
        expect(item).toBeTruthy();
        const sort = JSON.parse(item!.sortJson);
        expect(sort.field).toBe('created');
        expect(sort.direction).toBe('asc');
      }).toPass({ timeout: 30000 });

      console.log('[SF Sync] sort update synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('deleted: delete on A → disappears from B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const sf = await createSmartFolder(
        inst1.window,
        sdId,
        'Delete SF',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      await expect(async () => {
        const list = await listSmartFolders(inst2.window, sdId);
        expect(list.find((f) => f.id === sf.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await deleteSmartFolder(inst1.window, sf.id, sdId);

      await expect(async () => {
        const list = await listSmartFolders(inst2.window, sdId);
        const found = list.find((f) => f.id === sf.id);
        expect(!found || found.deleted).toBe(true);
      }).toPass({ timeout: 30000 });

      console.log('[SF Sync] delete synced to B');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('bug regression: tag-filtered smart folder returns results on profile B (cross-profile tag IDs)', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-sync-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-sync-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-sync-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);

      // Profile A: type a hashtag into the current note in the editor
      const editor1 = window1.locator('.ProseMirror');
      await editor1.click();
      await editor1.pressSequentially('#xprofiletag ', { delay: 50 });

      // Wait for debounce auto-save and tag indexing
      await window1.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      // Get the tag ID from profile A's DB
      const tagIdOnProfileA = await window1.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const tags = await (window as any).electronAPI.tag.getAll();
        const found = (tags as Array<{ id: string; name: string }>).find(
          (t) => t.name === 'xprofiletag'
        );
        return found?.id ?? null;
      });

      expect(tagIdOnProfileA).not.toBeNull();
      console.log(`[SF Cross-Profile] Profile A tag ID: ${tagIdOnProfileA}`);

      // Profile A: create smart folder with tag filter
      const sf = await createSmartFolder(
        window1,
        sdId,
        'Cross-Profile Tag Filter SF',
        'tag',
        {
          version: 1,
          itemTypes: ['note', 'task'],
          folderIds: null,
          includeSubfolders: true,
          tagFilter: {
            includeTagIds: [tagIdOnProfileA],
            excludeTagIds: null,
          },
          textSearch: null,
          createdAfter: null,
          createdBefore: null,
          modifiedAfter: null,
          modifiedBefore: null,
          combineMode: 'and',
        },
        { field: 'modified', direction: 'desc' }
      );

      // Verify profile A's smart folder finds the note
      const profileAResults = await window1.evaluate(async (sfId) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).electronAPI.smartFolder.query(sfId);
      }, sf.id);
      expect(profileAResults.length).toBeGreaterThanOrEqual(1);
      console.log(`[SF Cross-Profile] Profile A results: ${profileAResults.length}`);

      // Wait for smart folder CRDT to sync to profile B
      await expect(async () => {
        const list = await listSmartFolders(window2, sdId);
        expect(list.find((f) => f.id === sf.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Wait for note content to sync and tag to be indexed in profile B
      await expect(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const tags = await window2.evaluate(async () => (window as any).electronAPI.tag.getAll());
        const found = (tags as Array<{ id: string; name: string }>).find(
          (t) => t.name === 'xprofiletag'
        );
        expect(found).toBeTruthy();
      }).toPass({ timeout: 30000 });

      // Verify profile B created a DIFFERENT tag ID
      const tagIdOnProfileB = await window2.evaluate(async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const tags = await (window as any).electronAPI.tag.getAll();
        const found = (tags as Array<{ id: string; name: string }>).find(
          (t) => t.name === 'xprofiletag'
        );
        return found?.id ?? null;
      });

      expect(tagIdOnProfileB).not.toBe(tagIdOnProfileA);
      console.log(
        `[SF Cross-Profile] Confirmed: profile A (${tagIdOnProfileA}) and B (${tagIdOnProfileB}) have different tag IDs for same name`
      );

      // BUG REGRESSION: profile B must return results from the smart folder
      const profileBResults = await window2.evaluate(async (sfId) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).electronAPI.smartFolder.query(sfId);
      }, sf.id);

      expect(profileBResults.length).toBeGreaterThanOrEqual(1);
      console.log(
        `[SF Cross-Profile] Profile B results: ${profileBResults.length} (expected >=1, would be 0 without fix)`
      );
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});

// ==================== Restart Persistence ====================

test.describe.serial('smart folder restart persistence', () => {
  test.setTimeout(300000);

  test('create smart folder → restart → still in list', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-restart-'));
    try {
      let inst = await launchInstance({
        name: 'sf-restart-test',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst.window);
      const sf = await createSmartFolder(
        inst.window,
        sdId,
        'Persist SF',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      const launchEnv = () => ({
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'sf-restart-test',
      });

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv());

      const list = await listSmartFolders(restarted.window, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();

      console.log('[SF Restart] create persists after restart');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('create + update filter → restart → filter still applied', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-restart-'));
    try {
      let inst = await launchInstance({
        name: 'sf-restart-test',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst.window);
      const sf = await createSmartFolder(
        inst.window,
        sdId,
        'Filter Persist',
        'star',
        { tags: ['important'] },
        { field: 'modified', direction: 'desc' }
      );

      await updateSmartFolder(inst.window, sf.id, sdId, { filter: { tags: ['urgent'] } });

      const launchEnv = () => ({
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'sf-restart-test',
      });

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv());

      const item = await getSmartFolder(restarted.window, sf.id);
      expect(item).toBeTruthy();
      const filter = JSON.parse(item!.filterJson);
      expect(filter.tags).toContain('urgent');

      console.log('[SF Restart] filter persists after restart');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('delete smart folder → restart → not in list', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-restart-'));
    try {
      let inst = await launchInstance({
        name: 'sf-restart-test',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst.window);
      const sf = await createSmartFolder(
        inst.window,
        sdId,
        'Delete Persist SF',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      await deleteSmartFolder(inst.window, sf.id, sdId);

      const launchEnv = () => ({
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'sf-restart-test',
      });

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv());

      const list = await listSmartFolders(restarted.window, sdId);
      const found = list.find((f) => f.id === sf.id);
      expect(!found || found.deleted).toBe(true);

      console.log('[SF Restart] delete persists after restart');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});

// ==================== UI Live Updates ====================

test.describe.serial('smart folder UI live updates', () => {
  test.setTimeout(300000);

  test('create on A → B sidebar shows new smart folder WITHOUT reload', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-ui-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-ui-inst-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-ui-inst-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      await createSmartFolder(
        inst1.window,
        sdId,
        'UI Create SF',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      await waitForSmartFolderInSidebar(inst2.window, 'UI Create SF', { timeout: 30000 });

      console.log('[SF UI] create live-updates B sidebar');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('rename on A → B sidebar label changes WITHOUT reload', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-ui-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-ui-inst-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-ui-inst-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const sf = await createSmartFolder(
        inst1.window,
        sdId,
        'Rename Me SF',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      await waitForSmartFolderInSidebar(inst2.window, 'Rename Me SF', { timeout: 30000 });

      await updateSmartFolder(inst1.window, sf.id, sdId, { name: 'Renamed SF' });

      await waitForSmartFolderInSidebar(inst2.window, 'Renamed SF', { timeout: 30000 });

      console.log('[SF UI] rename live-updates B sidebar');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('delete on A → B sidebar removes it WITHOUT reload', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-sf-ui-'));
    try {
      const inst1 = await launchInstance({ name: 'sf-ui-inst-01', storageDir: sharedStorageDir });
      const inst2 = await launchInstance({ name: 'sf-ui-inst-02', storageDir: sharedStorageDir });
      await waitForEditorReady(inst1.window, { timeout: 30000 });
      await waitForEditorReady(inst2.window, { timeout: 30000 });

      const sdId = await getFirstSdId(inst1.window);
      const sf = await createSmartFolder(
        inst1.window,
        sdId,
        'Delete UI SF',
        'star',
        { tags: [] },
        { field: 'modified', direction: 'desc' }
      );

      await waitForSmartFolderInSidebar(inst2.window, 'Delete UI SF', { timeout: 30000 });

      await deleteSmartFolder(inst1.window, sf.id, sdId);

      await waitForSmartFolderGoneFromSidebar(inst2.window, 'Delete UI SF', { timeout: 30000 });

      console.log('[SF UI] delete live-updates B sidebar');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
