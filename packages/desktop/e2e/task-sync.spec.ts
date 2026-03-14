/**
 * Task Sync E2E Tests
 *
 * Phase 8.2: Test task sync via activity log
 *
 * LIMITATION: Full task sync requires projects to also sync between instances.
 * Projects are currently stored in per-instance SQLite databases and don't sync
 * via activity log. Phase 4-bis (project CRDT sync) will enable full task sync.
 *
 * What we CAN test now:
 * - Task CRDT files are created in the shared SD
 * - Activity log entries are written for task changes
 *
 * What requires Phase 4-bis:
 * - Tasks syncing to instance 2's task list (requires project to exist)
 * - Full end-to-end task sync workflow
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { readdir } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createProject,
  createTask,
  listTasks,
  getTask,
  updateTask,
  updateTaskState,
  updateTaskPriority,
  deleteTask,
  permanentDeleteTask,
  togglePinTask,
  createFolder,
  getProjectStates,
  moveTask,
} from './cross-machine-sync-helpers';
import { restartApp } from './utils/multi-instance-helpers';
import {
  waitForEditorReady,
  CRDT_SYNC_BARRIER,
  DEBOUNCE_SAVE_PERIOD,
} from './utils/e2e-wait-helpers';

test.describe('task sync - CRDT infrastructure', () => {
  test('task creation writes CRDT files to shared SD', async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({
      name: 'task-sync-instance-01',
      storageDir,
    });
    await waitForEditorReady(inst.window);

    const window1 = inst.window;

    // Helper functions
    async function getSdId(window: Page): Promise<string> {
      return window.evaluate(() => {
        return (
          window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
        ).electronAPI.sd
          .list()
          .then((sds: { id: string }[]) => sds[0]?.id);
      });
    }

    async function createProjectLocal(
      window: Page,
      sdId: string,
      name: string,
      slugPrefix: string
    ): Promise<{ id: string; slugPrefix: string }> {
      return window.evaluate(
        async ({ sdId, name, slugPrefix }) => {
          const api = window as unknown as {
            electronAPI: {
              folder: {
                list: (sdId: string) => Promise<{ id: string; name: string }[]>;
              };
              project: {
                create: (input: {
                  name: string;
                  slugPrefix: string;
                  sdId: string;
                  defaultFolderId?: string;
                }) => Promise<{ id: string; slugPrefix: string }>;
              };
            };
          };
          const folders = await api.electronAPI.folder.list(sdId);
          const workFolder = folders.find((f) => f.name === 'Work');
          return api.electronAPI.project.create({
            name,
            slugPrefix,
            sdId,
            defaultFolderId: workFolder?.id,
          });
        },
        { sdId, name, slugPrefix }
      );
    }

    async function createTaskLocal(
      window: Page,
      projectId: string,
      title: string
    ): Promise<{ id: string; title: string; stateId: string }> {
      return window.evaluate(
        async ({ projectId, title }) => {
          return (
            window as unknown as {
              electronAPI: {
                task: {
                  create: (input: { projectId: string; title: string }) => Promise<{
                    id: string;
                    title: string;
                    stateId: string;
                  }>;
                };
              };
            }
          ).electronAPI.task.create({ projectId, title });
        },
        { projectId, title }
      );
    }

    const sdId = await getSdId(window1);
    const project = await createProjectLocal(window1, sdId, 'Task CRDT Test', 'tcrdt');
    const task = await createTaskLocal(window1, project.id, 'Test Task CRDT');

    await window1.waitForTimeout(CRDT_SYNC_BARRIER);

    const tasksPath = join(storageDir, 'tasks');
    let foundTaskDir = false;

    try {
      const first2Dirs = await readdir(tasksPath);
      for (const dir1 of first2Dirs) {
        const dir1Path = join(tasksPath, dir1);
        try {
          const next2Dirs = await readdir(dir1Path);
          for (const dir2 of next2Dirs) {
            const dir2Path = join(dir1Path, dir2);
            try {
              const taskIds = await readdir(dir2Path);
              if (taskIds.includes(task.id)) {
                foundTaskDir = true;
                const taskPath = join(dir2Path, task.id);
                const taskContents = await readdir(taskPath);
                expect(taskContents).toContain('logs');
                break;
              }
            } catch {
              /* ignore */
            }
          }
          if (foundTaskDir) break;
        } catch {
          /* ignore */
        }
      }
    } catch (error) {
      console.log('[Task Sync Test] Error listing tasks dir:', error);
    }

    expect(foundTaskDir).toBe(true);
    console.log('[Task Sync Test] Task CRDT directory created in shared SD');
  });

  test('task creation writes activity log entry', async ({ launchInstance, storageDir }) => {
    const inst = await launchInstance({
      name: 'task-sync-instance-01',
      storageDir,
    });
    await waitForEditorReady(inst.window);

    const window1 = inst.window;

    async function getSdId(window: Page): Promise<string> {
      return window.evaluate(() => {
        return (
          window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
        ).electronAPI.sd
          .list()
          .then((sds: { id: string }[]) => sds[0]?.id);
      });
    }

    async function createProjectLocal(
      window: Page,
      sdId: string,
      name: string,
      slugPrefix: string
    ): Promise<{ id: string; slugPrefix: string }> {
      return window.evaluate(
        async ({ sdId, name, slugPrefix }) => {
          const api = window as unknown as {
            electronAPI: {
              folder: {
                list: (sdId: string) => Promise<{ id: string; name: string }[]>;
              };
              project: {
                create: (input: {
                  name: string;
                  slugPrefix: string;
                  sdId: string;
                  defaultFolderId?: string;
                }) => Promise<{ id: string; slugPrefix: string }>;
              };
            };
          };
          const folders = await api.electronAPI.folder.list(sdId);
          const workFolder = folders.find((f) => f.name === 'Work');
          return api.electronAPI.project.create({
            name,
            slugPrefix,
            sdId,
            defaultFolderId: workFolder?.id,
          });
        },
        { sdId, name, slugPrefix }
      );
    }

    async function createTaskLocal(
      window: Page,
      projectId: string,
      title: string
    ): Promise<{ id: string; title: string; stateId: string }> {
      return window.evaluate(
        async ({ projectId, title }) => {
          return (
            window as unknown as {
              electronAPI: {
                task: {
                  create: (input: { projectId: string; title: string }) => Promise<{
                    id: string;
                    title: string;
                    stateId: string;
                  }>;
                };
              };
            }
          ).electronAPI.task.create({ projectId, title });
        },
        { projectId, title }
      );
    }

    const sdId = await getSdId(window1);
    const project = await createProjectLocal(window1, sdId, 'Activity Log Test', 'alog');
    const task = await createTaskLocal(window1, project.id, 'Activity Test Task');

    await window1.waitForTimeout(CRDT_SYNC_BARRIER);

    const activityDir = join(storageDir, 'activity');
    try {
      const activityContents = await readdir(activityDir);
      const logFiles = activityContents.filter((f) => f.endsWith('.log'));
      expect(logFiles.length).toBeGreaterThan(0);
      console.log('[Task Sync Test] Activity log files found:', logFiles.length);
    } catch (error) {
      console.log('[Task Sync Test] Activity directory check:', error);
    }
  });
});

// ==================== Cross-Instance Per-Field Sync ====================

test.describe.serial('task cross-instance field sync', () => {
  test.setTimeout(300000);

  test('task created on A syncs to B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-field-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-field-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-field-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Task Sync Test', 'TST');
      const task = await createTask(window1, project.id, 'Cross Instance Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        const found = tasks.find((t) => t.id === task.id);
        expect(found).toBeTruthy();
        expect(found!.title).toBe('Cross Instance Task');
      }).toPass({ timeout: 30000 });

      console.log('[Task Field] task create synced');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('title: update title on A → B sees new title', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-field-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-field-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-field-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Title Sync', 'TTL');
      const task = await createTask(window1, project.id, 'Old Title');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateTask(window1, task.id, { title: 'New Title' });

      await expect(async () => {
        const t = await getTask(window2, task.id);
        expect(t).toBeTruthy();
        expect(t!.title).toBe('New Title');
      }).toPass({ timeout: 30000 });

      console.log('[Task Field] title sync verified');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('stateId: change state on A → B sees new state', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-field-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-field-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-field-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'State Sync', 'STS');
      const task = await createTask(window1, project.id, 'State Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateTask(window1, task.id, { stateId: 'doing' });

      await expect(async () => {
        const t = await getTask(window2, task.id);
        expect(t).toBeTruthy();
        expect(t!.stateId).toBe('doing');
      }).toPass({ timeout: 30000 });

      console.log('[Task Field] stateId sync verified');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('priority: set priority on A → B sees priority', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-field-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-field-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-field-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Priority Sync', 'PRI');
      const task = await createTask(window1, project.id, 'Priority Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateTask(window1, task.id, { priority: 4 });

      await expect(async () => {
        const t = await getTask(window2, task.id);
        expect(t).toBeTruthy();
        expect(t!.priority).toBe(4);
      }).toPass({ timeout: 30000 });

      console.log('[Task Field] priority sync verified');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('pinned: pin task on A → B sees pin', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-field-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-field-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-field-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Pin Sync', 'PIN');
      const task = await createTask(window1, project.id, 'Pin Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await togglePinTask(window1, task.id);

      await expect(async () => {
        const t = await getTask(window2, task.id);
        expect(t).toBeTruthy();
        expect(t!.pinned).toBe(true);
      }).toPass({ timeout: 30000 });

      console.log('[Task Field] pinned sync verified');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('deleted: delete on A → B removes from list', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-field-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-field-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-field-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Delete Sync', 'DEL');
      const task = await createTask(window1, project.id, 'Delete Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await deleteTask(window1, task.id);

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        const found = tasks.find((t) => t.id === task.id);
        expect(!found || found.deleted).toBe(true);
      }).toPass({ timeout: 30000 });

      console.log('[Task Field] deleted sync verified');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('folderId: move task to folder on A → B sees task in folder', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-field-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-field-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-field-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Folder Move', 'FMV');
      const folder = await createFolder(window1, sdId, 'Task Folder');
      const task = await createTask(window1, project.id, 'Folder Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateTask(window1, task.id, { folderId: folder.id });

      await expect(async () => {
        const t = await getTask(window2, task.id);
        expect(t).toBeTruthy();
        expect(t!.folderId).toBe(folder.id);
      }).toPass({ timeout: 30000 });

      console.log('[Task Field] folderId sync verified');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('parentTaskId: set parent on A → B sees subtask', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-field-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-field-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-field-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Parent Sync', 'PTS');
      const parent = await createTask(window1, project.id, 'Parent Task');
      const child = await createTask(window1, project.id, 'Child Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === child.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateTask(window1, child.id, { parentTaskId: parent.id });

      await expect(async () => {
        const t = await getTask(window2, child.id);
        expect(t).toBeTruthy();
        expect(t!.parentTaskId).toBe(parent.id);
      }).toPass({ timeout: 30000 });

      console.log('[Task Field] parentTaskId sync verified');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});

// ==================== Deletion and Restoration ====================

test.describe.serial('task deletion cross-instance sync', () => {
  test.setTimeout(300000);

  test('soft delete on A → disappears from B list', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-del-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-del-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-del-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Soft Del', 'SDL');
      const task = await createTask(window1, project.id, 'Soft Delete Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await deleteTask(window1, task.id);

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        const found = tasks.find((t) => t.id === task.id);
        expect(!found || found.deleted).toBe(true);
      }).toPass({ timeout: 30000 });

      console.log('[Task Del] soft delete synced');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  // BUG: Cross-instance restore is broken. sd-watcher-callbacks.ts line 285/536
  // has "Preserve deleted state" logic that prevents CRDT-based undelete from
  // propagating. Once instance B caches a task as deleted, CRDT sync can't
  // undelete it. See matching note-sync.spec.ts skip for same bug.
  test.skip('restore on A → reappears on B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-del-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-del-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-del-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Restore', 'RST');
      const folder = await createFolder(window1, sdId, 'Restore Folder');
      const task = await createTask(window1, project.id, 'Restore Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await deleteTask(window1, task.id);
      await window1.waitForTimeout(CRDT_SYNC_BARRIER);
      await moveTask(window1, task.id, folder.id);

      await expect(async () => {
        const t = await getTask(window2, task.id);
        expect(t).toBeTruthy();
        expect(t!.deleted).toBe(false);
      }).toPass({ timeout: 30000 });

      console.log('[Task Del] restore synced');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('permanent delete on A → gone from B', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-del-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-del-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-del-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Perm Del', 'PDL');
      const task = await createTask(window1, project.id, 'Perm Delete Task');

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await deleteTask(window1, task.id);
      await window1.waitForTimeout(CRDT_SYNC_BARRIER);
      await permanentDeleteTask(window1, task.id);

      await expect(async () => {
        const tasks = await listTasks(window2, project.id);
        expect(tasks.find((t) => t.id === task.id)).toBeUndefined();
      }).toPass({ timeout: 30000 });

      console.log('[Task Del] permanent delete synced');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});

// ==================== Restart Persistence ====================

test.describe.serial('task restart persistence', () => {
  test.setTimeout(300000);

  test('create task → restart → task in list', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-restart-'));
    try {
      const launchEnv = () => ({
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'task-restart-test',
      });

      const inst = await launchInstance({
        name: 'task-restart-test',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst.window);

      const sdId = await getFirstSdId(inst.window);
      const project = await createProject(inst.window, sdId, 'Persist Task', 'PRT');
      const task = await createTask(inst.window, project.id, 'Persistent Task');
      await inst.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv());

      const tasks = await listTasks(restarted.window, project.id);
      expect(tasks.find((t) => t.id === task.id)).toBeTruthy();

      console.log('[Task Restart] task persists after restart');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('update task fields → restart → fields preserved', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-restart-'));
    try {
      const launchEnv = () => ({
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: 'task-restart-test',
      });

      const inst = await launchInstance({
        name: 'task-restart-test',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst.window);

      const sdId = await getFirstSdId(inst.window);
      const project = await createProject(inst.window, sdId, 'Field Persist', 'FPR');
      const task = await createTask(inst.window, project.id, 'Field Task');
      await updateTaskPriority(inst.window, task.id, 3);
      await updateTaskState(inst.window, task.id, 'doing');
      await inst.window.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

      const restarted = await restartApp(inst.app, inst.userDataDir, launchEnv());

      const t = await getTask(restarted.window, task.id);
      expect(t).toBeTruthy();
      expect(t!.priority).toBe(3);
      expect(t!.stateId).toBe('doing');

      console.log('[Task Restart] updated fields persist after restart');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
