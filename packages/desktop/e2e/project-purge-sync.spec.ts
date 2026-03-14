/**
 * E2E Tests: Project Purge Cross-Instance Sync
 *
 * Tests that purging a project on one instance causes the other instance
 * to discover the purged flag and clean up its local tasks and project.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask, listTasks } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('project purge cross-instance sync', () => {
  test.setTimeout(300000); // 5 minutes for cross-instance tests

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

  test('purge on instance 1 removes tasks and project from instance 2', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-purge-sync-'));
    try {
      const inst1 = await launchInstance({
        name: 'purge-sync-instance-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'purge-sync-instance-02',
        storageDir: sharedStorageDir,
      });

      const window1 = inst1.window;
      const window2 = inst2.window;

      await waitForEditorReady(window1, { timeout: 30000 });
      await waitForEditorReady(window2, { timeout: 30000 });

      console.log('[Purge Sync Test] Both instances ready');

      const sdId = await getFirstSdId(window1);
      console.log('[Purge Sync Test] SD ID:', sdId);

      // Step 1: Create project with tasks on instance 1
      const project = await createProject(window1, sdId, 'Purge Sync Test', 'PST');
      console.log('[Purge Sync Test] Project created on instance 1:', project.id);

      await createTask(window1, project.id, 'Purge Task A');
      await createTask(window1, project.id, 'Purge Task B');
      await createTask(window1, project.id, 'Purge Task C');
      console.log('[Purge Sync Test] 3 tasks created on instance 1');

      // Step 2: Wait for project and tasks to sync to instance 2
      await expect(async () => {
        const project2 = await getProject(window2, project.id);
        expect(project2).toBeTruthy();
        expect(project2?.name).toBe('Purge Sync Test');
      }).toPass({ timeout: 60000 });
      console.log('[Purge Sync Test] Project synced to instance 2');

      await expect(async () => {
        const tasks2 = await listTasks(window2, project.id);
        expect(tasks2.length).toBe(3);
      }).toPass({ timeout: 60000 });
      console.log('[Purge Sync Test] Tasks synced to instance 2');

      // Step 3: Archive then purge on instance 1
      await archiveProject(window1, project.id);

      const deletedCount = await purgeProject(window1, project.id);
      expect(deletedCount).toBe(3);
      console.log('[Purge Sync Test] Purged on instance 1, deleted', deletedCount, 'tasks');

      // Step 4-5: Wait for purge to sync to instance 2 and verify project is gone
      await expect(async () => {
        const projectAfterPurge = await getProject(window2, project.id);
        expect(projectAfterPurge).toBeNull();
      }).toPass({ timeout: 60000 });
      console.log('[Purge Sync Test] Project is null on instance 2 after purge sync');

      // Step 6: Verify tasks are gone from instance 2
      await expect(async () => {
        const tasksAfterPurge = await listTasks(window2, project.id);
        expect(tasksAfterPurge.length).toBe(0);
      }).toPass({ timeout: 60000 });
      console.log('[Purge Sync Test] Tasks are gone from instance 2 after purge sync');

      // Step 7: Verify slug is reusable on instance 2
      const newProject = await createProject(window2, sdId, 'Reused Slug Project', 'PST');
      expect(newProject.slugPrefix).toBe('PST');
      console.log('[Purge Sync Test] Slug reused on instance 2:', newProject.id);

      console.log('[Purge Sync Test] Cross-instance purge sync verified');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
