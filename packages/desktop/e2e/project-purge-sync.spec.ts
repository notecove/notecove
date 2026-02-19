/**
 * E2E Tests: Project Purge Cross-Instance Sync
 *
 * Tests that purging a project on one instance causes the other instance
 * to discover the purged flag and clean up its local tasks and project.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask, listTasks } from './cross-machine-sync-helpers';

test.describe.serial('project purge cross-instance sync', () => {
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

    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-purge-sync-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-purge-ud1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-purge-ud2-${testId}-`));

    console.log('[Purge Sync Test] Test ID:', testId);
    console.log('[Purge Sync Test] Shared SD:', sharedStorageDir);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Launch both instances with shared storage
    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'purge-sync-instance-01',
      },
      timeout: 120000,
    });

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'purge-sync-instance-02',
      },
      timeout: 120000,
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

    console.log('[Purge Sync Test] Both instances ready');
  }, 240000);

  test.afterEach(async () => {
    console.log('[Purge Sync Test] Cleaning up...');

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
        console.error(`[Purge Sync Test] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sharedStorageDir, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[Purge Sync Test] Cleanup complete');
    } catch (error) {
      console.error('[Purge Sync Test] Cleanup failed:', error);
    }
  });

  // Helper: get project from a window
  async function getProject(
    window: Page,
    projectId: string
  ): Promise<{ id: string; name: string; deleted: boolean; purged: boolean } | null> {
    return window.evaluate(async (projectId) => {
      return (
        window as unknown as {
          electronAPI: {
            project: {
              get: (projectId: string) => Promise<{
                id: string;
                name: string;
                deleted: boolean;
                purged: boolean;
              } | null>;
            };
          };
        }
      ).electronAPI.project.get(projectId);
    }, projectId);
  }

  // Helper: archive (soft-delete) a project
  async function archiveProject(window: Page, projectId: string): Promise<void> {
    await window.evaluate(async (projectId) => {
      await (
        window as unknown as {
          electronAPI: { project: { delete: (id: string) => Promise<void> } };
        }
      ).electronAPI.project.delete(projectId);
    }, projectId);
  }

  // Helper: purge a project
  async function purgeProject(window: Page, projectId: string): Promise<number> {
    return window.evaluate(async (projectId) => {
      return (
        window as unknown as {
          electronAPI: { project: { purge: (id: string) => Promise<number> } };
        }
      ).electronAPI.project.purge(projectId);
    }, projectId);
  }

  test('purge on instance 1 removes tasks and project from instance 2', async () => {
    const sdId = await getFirstSdId(window1);
    console.log('[Purge Sync Test] SD ID:', sdId);

    // Step 1: Create project with tasks on instance 1
    const project = await createProject(window1, sdId, 'Purge Sync Test', 'PST');
    console.log('[Purge Sync Test] Project created on instance 1:', project.id);

    await window1.waitForTimeout(3000);

    await createTask(window1, project.id, 'Purge Task A');
    await createTask(window1, project.id, 'Purge Task B');
    await createTask(window1, project.id, 'Purge Task C');
    console.log('[Purge Sync Test] 3 tasks created on instance 1');

    // Step 2: Wait for project and tasks to sync to instance 2
    await window1.waitForTimeout(15000);
    await window2.waitForTimeout(15000);

    // Verify project and tasks exist on instance 2
    const project2 = await getProject(window2, project.id);
    expect(project2).toBeTruthy();
    expect(project2?.name).toBe('Purge Sync Test');
    console.log('[Purge Sync Test] Project synced to instance 2');

    const tasks2 = await listTasks(window2, project.id);
    expect(tasks2.length).toBe(3);
    console.log('[Purge Sync Test] Tasks synced to instance 2:', tasks2.length);

    // Step 3: Archive then purge on instance 1
    await archiveProject(window1, project.id);
    await window1.waitForTimeout(1000);

    const deletedCount = await purgeProject(window1, project.id);
    expect(deletedCount).toBe(3);
    console.log('[Purge Sync Test] Purged on instance 1, deleted', deletedCount, 'tasks');

    // Step 4: Wait for purge to sync to instance 2
    // The purge sets purged=true in the ProjectsDoc CRDT, which syncs via disk
    await window1.waitForTimeout(15000);
    await window2.waitForTimeout(15000);

    // Step 5: Verify project is gone from instance 2
    const projectAfterPurge = await getProject(window2, project.id);
    expect(projectAfterPurge).toBeNull();
    console.log('[Purge Sync Test] Project is null on instance 2 after purge sync');

    // Step 6: Verify tasks are gone from instance 2
    const tasksAfterPurge = await listTasks(window2, project.id);
    expect(tasksAfterPurge.length).toBe(0);
    console.log('[Purge Sync Test] Tasks are gone from instance 2 after purge sync');

    // Step 7: Verify slug is reusable on instance 2
    const newProject = await createProject(window2, sdId, 'Reused Slug Project', 'PST');
    expect(newProject.slugPrefix).toBe('PST');
    console.log('[Purge Sync Test] Slug reused on instance 2:', newProject.id);

    console.log('[Purge Sync Test] ✅ Cross-instance purge sync verified');
  });
});
