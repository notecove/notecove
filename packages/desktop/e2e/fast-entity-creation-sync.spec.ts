/**
 * Fast Entity Creation Sync E2E Tests
 *
 * Tests that folder, project, and smart folder creation sync quickly
 * between two instances sharing the same SD directory (no FileSyncSimulator).
 *
 * Complements fast-creation-sync.spec.ts (which covers notes and tasks).
 */

import { test, expect, type Page } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { waitForEditorReady, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';
import { getFirstSdId } from './utils/typed-api-helpers';

const FAST_SYNC_TIMEOUT = 15000;

async function listFolders(page: Page, sdId: string): Promise<{ id: string; name: string }[]> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.folder.list(params.sdId);
    },
    { sdId }
  );
}

async function createFolder(page: Page, sdId: string, name: string): Promise<string> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.folder.create(params.sdId, null, params.name);
    },
    { sdId, name }
  );
}

async function listProjectsForSd(
  page: Page,
  sdId: string
): Promise<{ id: string; name: string }[]> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.project.listBySd(params.sdId);
    },
    { sdId }
  );
}

async function createProject(page: Page, sdId: string, name: string): Promise<{ id: string }> {
  return page.evaluate(
    async (params) => {
      return window.electronAPI.project.create({
        sdId: params.sdId,
        name: params.name,
        slugPrefix: params.name.toUpperCase().slice(0, 4),
      });
    },
    { sdId, name }
  );
}

test.describe('fast entity creation sync - shared SD', () => {
  let sharedStorageDir: string;

  test.beforeEach(async () => {
    sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-entity-sync-'));
  });

  test.afterEach(async () => {
    try {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  test('folder created on instance 1 appears on instance 2 quickly', async ({ launchInstance }) => {
    const inst1 = await launchInstance({
      name: 'fast-folder-sync-01',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 15000 });

    const inst2 = await launchInstance({
      name: 'fast-folder-sync-02',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst2.window, { timeout: 15000 });

    const sdId = await getFirstSdId(inst1.window);

    const initialFolders = await listFolders(inst2.window, sdId);
    const initialCount = initialFolders.length;

    // Create a folder on instance 1
    const folderName = `SyncTest ${Date.now()}`;
    const folderId = await createFolder(inst1.window, sdId, folderName);
    expect(folderId).toBeTruthy();
    console.log(`[FastEntitySync] Created folder "${folderName}" on instance 1`);

    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Instance 2 should see the new folder quickly
    await expect
      .poll(
        async () => {
          const folders = await listFolders(inst2.window, sdId);
          return folders.length;
        },
        {
          message: `Instance 2 should see ${initialCount + 1} folders. Folder CRDT is a singleton — creation should sync via activity log.`,
          timeout: FAST_SYNC_TIMEOUT,
          intervals: [500, 1000, 1000, 1000],
        }
      )
      .toBe(initialCount + 1);

    // Verify name matches
    const folders2 = await listFolders(inst2.window, sdId);
    const synced = folders2.find((f) => f.name === folderName);
    expect(synced).toBeTruthy();

    console.log('[FastEntitySync] Folder creation sync test passed!');
  });

  test('project created on instance 1 appears on instance 2 quickly', async ({
    launchInstance,
  }) => {
    const inst1 = await launchInstance({
      name: 'fast-project-sync-01',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst1.window, { timeout: 15000 });

    const inst2 = await launchInstance({
      name: 'fast-project-sync-02',
      storageDir: sharedStorageDir,
    });
    await waitForEditorReady(inst2.window, { timeout: 15000 });

    const sdId = await getFirstSdId(inst1.window);

    const initialProjects = await listProjectsForSd(inst2.window, sdId);
    const initialCount = initialProjects.length;

    // Create a project on instance 1
    const projectName = `SyncProj${Date.now().toString().slice(-4)}`;
    const project = await createProject(inst1.window, sdId, projectName);
    expect(project.id).toBeTruthy();
    console.log(`[FastEntitySync] Created project "${projectName}" on instance 1`);

    await inst1.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Instance 2 should see the new project quickly
    await expect
      .poll(
        async () => {
          const projects = await listProjectsForSd(inst2.window, sdId);
          return projects.length;
        },
        {
          message: `Instance 2 should see ${initialCount + 1} projects. Project CRDT is a singleton — creation should sync via activity log.`,
          timeout: FAST_SYNC_TIMEOUT,
          intervals: [500, 1000, 1000, 1000],
        }
      )
      .toBe(initialCount + 1);

    console.log('[FastEntitySync] Project creation sync test passed!');
  });
});
