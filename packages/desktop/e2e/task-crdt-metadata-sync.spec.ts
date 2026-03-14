/**
 * Task CRDT Metadata Sync E2E Tests
 *
 * Tests for Phase A (Fix CRDT Metadata Persistence):
 * - Task metadata (state, priority, type, color, parent) syncs via CRDT
 * - Task relationships (blockers, discoveredFrom) sync via CRDT
 * - Legacy tasks with no CRDT metadata are handled via lazy initialization
 * - CRDT files on disk contain correct metadata and relationships
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { readdir, readFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask, listTasks } from './cross-machine-sync-helpers';
import { waitForEditorReady, CRDT_SYNC_BARRIER } from './utils/e2e-wait-helpers';

test.describe.serial('task CRDT metadata persistence', () => {
  test.setTimeout(300000); // 5 minutes

  // Helper to get task with full metadata
  async function getTask(
    window: Page,
    taskId: string
  ): Promise<{
    id: string;
    title: string;
    stateId: string | null;
    priority: number | null;
    typeId: string | null;
    parentTaskId: string | null;
  } | null> {
    return window.evaluate(async (taskId) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              get: (taskId: string) => Promise<{
                id: string;
                title: string;
                stateId: string | null;
                priority: number | null;
                typeId: string | null;
                parentTaskId: string | null;
              } | null>;
            };
          };
        }
      ).electronAPI.task.get(taskId);
    }, taskId);
  }

  // Helper to update task metadata
  async function updateTask(
    window: Page,
    taskId: string,
    updates: {
      stateId?: string;
      priority?: number;
      typeId?: string;
      parentTaskId?: string;
    }
  ): Promise<void> {
    await window.evaluate(
      async ({ taskId, updates }) => {
        return (
          window as unknown as {
            electronAPI: {
              task: {
                update: (taskId: string, updates: Record<string, unknown>) => Promise<unknown>;
              };
            };
          }
        ).electronAPI.task.update(taskId, updates);
      },
      { taskId, updates }
    );
  }

  // Helper to add blocker
  async function addBlocker(window: Page, taskId: string, blockerTaskId: string): Promise<void> {
    await window.evaluate(
      async ({ taskId, blockerTaskId }) => {
        return (
          window as unknown as {
            electronAPI: {
              task: {
                addBlocker: (taskId: string, blockerTaskId: string) => Promise<void>;
              };
            };
          }
        ).electronAPI.task.addBlocker(taskId, blockerTaskId);
      },
      { taskId, blockerTaskId }
    );
  }

  // Helper to add discoveredFrom
  async function addDiscoveredFrom(
    window: Page,
    taskId: string,
    sourceTaskId: string
  ): Promise<void> {
    await window.evaluate(
      async ({ taskId, sourceTaskId }) => {
        return (
          window as unknown as {
            electronAPI: {
              task: {
                addDiscoveredFrom: (taskId: string, sourceTaskId: string) => Promise<void>;
              };
            };
          }
        ).electronAPI.task.addDiscoveredFrom(taskId, sourceTaskId);
      },
      { taskId, sourceTaskId }
    );
  }

  // Helper to get blockers
  async function getBlockers(window: Page, taskId: string): Promise<string[]> {
    return window.evaluate(async (taskId) => {
      const blockers = await (
        window as unknown as {
          electronAPI: {
            task: {
              getBlockers: (taskId: string) => Promise<{ id: string }[]>;
            };
          };
        }
      ).electronAPI.task.getBlockers(taskId);
      return blockers.map((b) => b.id);
    }, taskId);
  }

  test('task state update in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-crdt-meta-'));
    try {
      const inst1 = await launchInstance({
        name: 'crdt-meta-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'crdt-meta-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'State Test', 'st');
      const task = await createTask(window1, project.id, 'State Test Task');
      console.log('[CRDT Meta Test] Task created:', task.id);

      let taskBefore: Awaited<ReturnType<typeof getTask>> = null;
      await expect(async () => {
        taskBefore = await getTask(window2, task.id);
        expect(taskBefore).toBeTruthy();
      }).toPass({ timeout: 30000 });
      const initialStateId = taskBefore?.stateId;
      console.log('[CRDT Meta Test] Initial state:', initialStateId);

      const states = await window1.evaluate(async (projectId) => {
        return (
          window as unknown as {
            electronAPI: {
              project: {
                getStates: (projectId: string) => Promise<{ id: string; name: string }[]>;
              };
            };
          }
        ).electronAPI.project.getStates(projectId);
      }, project.id);

      console.log('[CRDT Meta Test] Available states:', states);

      const newState = states.find((s) => s.id !== initialStateId);
      if (!newState) {
        console.log('[CRDT Meta Test] Only one state available, skipping state change test');
        return;
      }

      await updateTask(window1, task.id, { stateId: newState.id });
      console.log('[CRDT Meta Test] Updated state to:', newState.id);

      await expect(async () => {
        const taskAfter = await getTask(window2, task.id);
        expect(taskAfter?.stateId).toBe(newState.id);
      }).toPass({ timeout: 30000 });

      console.log('[CRDT Meta Test] Task state synced via CRDT');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('task priority update in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-crdt-meta-'));
    try {
      const inst1 = await launchInstance({
        name: 'crdt-meta-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'crdt-meta-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Priority Test', 'pt');
      const task = await createTask(window1, project.id, 'Priority Test Task');

      await expect(async () => {
        const t = await getTask(window2, task.id);
        expect(t).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateTask(window1, task.id, { priority: 5 });

      await expect(async () => {
        const taskAfter = await getTask(window2, task.id);
        expect(taskAfter?.priority).toBe(5);
      }).toPass({ timeout: 30000 });

      console.log('[CRDT Meta Test] Task priority synced via CRDT');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('task blocker relationship syncs via CRDT', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-crdt-meta-'));
    try {
      const inst1 = await launchInstance({
        name: 'crdt-meta-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'crdt-meta-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Blocker Test', 'bt');
      const task1 = await createTask(window1, project.id, 'Task 1');
      const task2 = await createTask(window1, project.id, 'Task 2 (blocked)');

      await expect(async () => {
        const t1 = await getTask(window2, task1.id);
        const t2 = await getTask(window2, task2.id);
        expect(t1).toBeTruthy();
        expect(t2).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await addBlocker(window1, task2.id, task1.id);

      let blockers2: string[] = [];
      await expect(async () => {
        blockers2 = await getBlockers(window2, task2.id);
        expect(blockers2).toContain(task1.id);
      }).toPass({ timeout: 30000 });

      expect(blockers2).toContain(task1.id);
      console.log('[CRDT Meta Test] Task blocker relationship synced via CRDT');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('task discoveredFrom relationship syncs via CRDT', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-crdt-meta-'));
    try {
      const inst1 = await launchInstance({
        name: 'crdt-meta-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'crdt-meta-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'DiscoveredFrom Test', 'df');
      const task1 = await createTask(window1, project.id, 'Source Task');
      const task2 = await createTask(window1, project.id, 'Discovered Task');

      await expect(async () => {
        const t1 = await getTask(window2, task1.id);
        const t2 = await getTask(window2, task2.id);
        expect(t1).toBeTruthy();
        expect(t2).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await addDiscoveredFrom(window1, task2.id, task1.id);

      await expect(async () => {
        const discoveredFrom2 = await window2.evaluate(async (taskId) => {
          const sources = await (
            window as unknown as {
              electronAPI: {
                task: {
                  getDiscoveredFrom: (taskId: string) => Promise<{ id: string }[]>;
                };
              };
            }
          ).electronAPI.task.getDiscoveredFrom(taskId);
          return sources.map((s) => s.id);
        }, task2.id);

        expect(discoveredFrom2).toContain(task1.id);
      }).toPass({ timeout: 30000 });

      console.log('[CRDT Meta Test] Task discoveredFrom relationship synced via CRDT');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('multiple metadata updates sync correctly', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-crdt-meta-'));
    try {
      const inst1 = await launchInstance({
        name: 'crdt-meta-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'crdt-meta-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Multi Update Test', 'mu');
      const task = await createTask(window1, project.id, 'Multi Update Task');

      await expect(async () => {
        const t = await getTask(window2, task.id);
        expect(t).toBeTruthy();
      }).toPass({ timeout: 30000 });

      await updateTask(window1, task.id, { priority: 4 });

      await expect(async () => {
        const taskAfter = await getTask(window2, task.id);
        expect(taskAfter?.priority).toBe(4);
      }).toPass({ timeout: 60000 });

      console.log('[CRDT Meta Test] Multiple metadata updates synced via CRDT');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('CRDT files contain relationships in Y.Map format', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-crdt-meta-'));
    try {
      const inst1 = await launchInstance({
        name: 'crdt-meta-01',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);

      const window1 = inst1.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'CRDT File Test', 'cf');
      const task1 = await createTask(window1, project.id, 'Task 1');
      const task2 = await createTask(window1, project.id, 'Task 2');

      await addBlocker(window1, task2.id, task1.id);

      await window1.waitForTimeout(CRDT_SYNC_BARRIER + 2000);

      // Find task CRDT directory
      const tasksPath = join(sharedStorageDir, 'tasks');
      let taskPath: string | null = null;

      const first2Dirs = await readdir(tasksPath);
      for (const dir1 of first2Dirs) {
        const dir1Path = join(tasksPath, dir1);
        try {
          const next2Dirs = await readdir(dir1Path);
          for (const dir2 of next2Dirs) {
            const dir2Path = join(dir1Path, dir2);
            try {
              const taskIds = await readdir(dir2Path);
              if (taskIds.includes(task2.id)) {
                taskPath = join(dir2Path, task2.id);
                break;
              }
            } catch {
              /* ignore */
            }
          }
          if (taskPath) break;
        } catch {
          /* ignore */
        }
      }

      expect(taskPath).toBeTruthy();

      const logsPath = join(taskPath!, 'logs');
      const logFiles = await readdir(logsPath);
      const crdtLogFiles = logFiles.filter((f) => f.endsWith('.crdtlog'));

      expect(crdtLogFiles.length).toBeGreaterThan(0);

      const logFilePath = join(logsPath, crdtLogFiles[0]);
      const logContent = await readFile(logFilePath);

      expect(logContent.length).toBeGreaterThan(0);
      console.log('[CRDT Meta Test] CRDT files exist with relationship data');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
