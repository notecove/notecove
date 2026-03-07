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

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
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

// ==================== Cross-Instance Per-Field Sync ====================

test.describe.serial('smart folder cross-instance sync', () => {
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
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-sf-sync-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-sf-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-sf-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'sf-sync-01',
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
        INSTANCE_ID: 'sf-sync-02',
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

  test('name: create smart folder on A → appears on B', async () => {
    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Test SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    // Wait for it to appear on B
    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      const found = list.find((f) => f.id === sf.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('Test SF');
    }).toPass({ timeout: 30000 });

    console.log('[SF Sync] create synced to B');
  });

  test('name: rename on A → B sees new name', async () => {
    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Old SF Name',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Rename on A
    await updateSmartFolder(window1, sf.id, sdId, { name: 'New SF Name' });

    // Verify on B
    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      const found = list.find((f) => f.id === sf.id);
      expect(found).toBeTruthy();
      expect(found!.name).toBe('New SF Name');
    }).toPass({ timeout: 30000 });

    console.log('[SF Sync] rename synced to B');
  });

  test('icon: change icon on A → B sees new icon', async () => {
    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Icon SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Change icon on A
    await updateSmartFolder(window1, sf.id, sdId, { icon: 'heart' });

    // Verify on B
    await expect(async () => {
      const item = await getSmartFolder(window2, sf.id);
      expect(item).toBeTruthy();
      expect(item!.icon).toBe('heart');
    }).toPass({ timeout: 30000 });

    console.log('[SF Sync] icon change synced to B');
  });

  test('filter: update filter on A → B query config changes', async () => {
    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Filter SF',
      'star',
      { tags: ['work'] },
      { field: 'modified', direction: 'desc' }
    );

    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Update filter on A
    await updateSmartFolder(window1, sf.id, sdId, { filter: { tags: ['personal'] } });

    // Verify on B via getSmartFolder (which returns filterJson)
    await expect(async () => {
      const item = await getSmartFolder(window2, sf.id);
      expect(item).toBeTruthy();
      const filter = JSON.parse(item!.filterJson);
      expect(filter.tags).toContain('personal');
    }).toPass({ timeout: 30000 });

    console.log('[SF Sync] filter update synced to B');
  });

  test('sort: update sort on A → B sort config changes', async () => {
    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Sort SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      expect(list.find((f) => f.id === sf.id)).toBeTruthy();
    }).toPass({ timeout: 30000 });

    // Update sort on A
    await updateSmartFolder(window1, sf.id, sdId, { sort: { field: 'created', direction: 'asc' } });

    // Verify on B
    await expect(async () => {
      const item = await getSmartFolder(window2, sf.id);
      expect(item).toBeTruthy();
      const sort = JSON.parse(item!.sortJson);
      expect(sort.field).toBe('created');
      expect(sort.direction).toBe('asc');
    }).toPass({ timeout: 30000 });

    console.log('[SF Sync] sort update synced to B');
  });

  test('deleted: delete on A → disappears from B', async () => {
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

    // Delete on A
    await deleteSmartFolder(window1, sf.id, sdId);

    // Verify gone from B
    await expect(async () => {
      const list = await listSmartFolders(window2, sdId);
      const found = list.find((f) => f.id === sf.id);
      expect(!found || found.deleted).toBe(true);
    }).toPass({ timeout: 30000 });

    console.log('[SF Sync] delete synced to B');
  });

  test('bug regression: tag-filtered smart folder returns results on profile B (cross-profile tag IDs)', async () => {
    // Reproduces the bug: smart folder created on profile A with a tag filter stores
    // profile-local tag IDs. Profile B generates DIFFERENT IDs for the same tag name.
    // With the old code, the smart folder query on profile B returns 0 results.
    // Fix: store tag names (includeTagNames) alongside IDs; query joins on tag name.

    const sdId = await getFirstSdId(window1);

    // Profile A: type a hashtag into the current note in the editor
    const editor1 = window1.locator('.ProseMirror');
    await editor1.click();
    await editor1.pressSequentially('#xprofiletag ', { delay: 50 });

    // Wait for tag to be indexed (watcher callback syncs note_tags)
    await window1.waitForTimeout(2000);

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
    // The handler's enrichFilterWithTagNames() will add includeTagNames: ['xprofiletag']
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
    const profileAResults = await window1.evaluate(
      async (sfId) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).electronAPI.smartFolder.query(sfId);
      },
      sf.id
    );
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

    // Verify profile B created a DIFFERENT tag ID — this is the root cause of the bug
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
    // Before fix: 0 results (stored ID is profile-A-only; doesn't exist in B's tags)
    // After fix:  ≥1 result (uses includeTagNames: ['xprofiletag'] → name-based JOIN)
    const profileBResults = await window2.evaluate(
      async (sfId) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (window as any).electronAPI.smartFolder.query(sfId);
      },
      sf.id
    );

    expect(profileBResults.length).toBeGreaterThanOrEqual(1);
    console.log(
      `[SF Cross-Profile] Profile B results: ${profileBResults.length} (expected ≥1, would be 0 without fix)`
    );
  });
});

// ==================== Restart Persistence ====================

test.describe.serial('smart folder restart persistence', () => {
  test.setTimeout(300000);

  let app: ElectronApplication;
  let win: Page;
  let sharedStorageDir: string;
  let userDataDir: string;
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  const launchEnv = () => ({
    NODE_ENV: 'test',
    TEST_STORAGE_DIR: sharedStorageDir,
    INSTANCE_ID: 'sf-restart-test',
  });

  test.beforeEach(async () => {
    const testId = Date.now().toString();
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-sf-restart-${testId}-`));
    userDataDir = await mkdtemp(join(tmpdir(), `notecove-sfr-user-${testId}-`));

    app = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir}`],
      env: { ...process.env, ...launchEnv() },
      timeout: 120000,
    });
    app.on('console', (msg) => console.log('[App]:', msg.text()));
    win = await app.firstWindow({ timeout: 120000 });
    win.on('console', (msg) => console.log('[R]:', msg.text()));
    await win.waitForSelector('.ProseMirror', { timeout: 30000 });
    await win.waitForTimeout(2000);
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

  test('create smart folder → restart → still in list', async () => {
    const sdId = await getFirstSdId(win);
    const sf = await createSmartFolder(
      win,
      sdId,
      'Persist SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );
    await win.waitForTimeout(2000);

    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    win = restarted.window;

    const list = await listSmartFolders(win, sdId);
    expect(list.find((f) => f.id === sf.id)).toBeTruthy();

    console.log('[SF Restart] create persists after restart');
  });

  test('create + update filter → restart → filter still applied', async () => {
    const sdId = await getFirstSdId(win);
    const sf = await createSmartFolder(
      win,
      sdId,
      'Filter Persist',
      'star',
      { tags: ['important'] },
      { field: 'modified', direction: 'desc' }
    );
    await win.waitForTimeout(1000);

    await updateSmartFolder(win, sf.id, sdId, { filter: { tags: ['urgent'] } });
    await win.waitForTimeout(2000);

    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    win = restarted.window;

    const item = await getSmartFolder(win, sf.id);
    expect(item).toBeTruthy();
    const filter = JSON.parse(item!.filterJson);
    expect(filter.tags).toContain('urgent');

    console.log('[SF Restart] filter persists after restart');
  });

  test('delete smart folder → restart → not in list', async () => {
    const sdId = await getFirstSdId(win);
    const sf = await createSmartFolder(
      win,
      sdId,
      'Delete Persist SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );
    await win.waitForTimeout(1000);

    await deleteSmartFolder(win, sf.id, sdId);
    await win.waitForTimeout(2000);

    const restarted = await restartApp(app, userDataDir, launchEnv());
    app = restarted.app;
    win = restarted.window;

    const list = await listSmartFolders(win, sdId);
    const found = list.find((f) => f.id === sf.id);
    expect(!found || found.deleted).toBe(true);

    console.log('[SF Restart] delete persists after restart');
  });
});

// ==================== UI Live Updates ====================

test.describe.serial('smart folder UI live updates', () => {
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
    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-sf-ui-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-sfui-u1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-sfui-u2-${testId}-`));

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'sf-ui-inst-01',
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
        INSTANCE_ID: 'sf-ui-inst-02',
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

  test('create on A → B sidebar shows new smart folder WITHOUT reload', async () => {
    const sdId = await getFirstSdId(window1);
    await createSmartFolder(
      window1,
      sdId,
      'UI Create SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    // B sidebar should update live
    await waitForSmartFolderInSidebar(window2, 'UI Create SF', { timeout: 30000 });

    console.log('[SF UI] create live-updates B sidebar');
  });

  test('rename on A → B sidebar label changes WITHOUT reload', async () => {
    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Rename Me SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    await waitForSmartFolderInSidebar(window2, 'Rename Me SF', { timeout: 30000 });

    // Rename on A
    await updateSmartFolder(window1, sf.id, sdId, { name: 'Renamed SF' });

    // B sidebar label should update
    await waitForSmartFolderInSidebar(window2, 'Renamed SF', { timeout: 30000 });

    console.log('[SF UI] rename live-updates B sidebar');
  });

  test('delete on A → B sidebar removes it WITHOUT reload', async () => {
    const sdId = await getFirstSdId(window1);
    const sf = await createSmartFolder(
      window1,
      sdId,
      'Delete UI SF',
      'star',
      { tags: [] },
      { field: 'modified', direction: 'desc' }
    );

    await waitForSmartFolderInSidebar(window2, 'Delete UI SF', { timeout: 30000 });

    // Delete on A
    await deleteSmartFolder(window1, sf.id, sdId);

    // B sidebar should remove it
    await waitForSmartFolderGoneFromSidebar(window2, 'Delete UI SF', { timeout: 30000 });

    console.log('[SF UI] delete live-updates B sidebar');
  });
});
