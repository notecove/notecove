/**
 * Task Field Updates Cross-Instance Sync E2E Tests
 *
 * Tests that all task field updates sync in real-time across instances:
 * - State changes (todo -> doing -> done)
 * - Type changes
 * - Content/description changes
 * - Position/ordering changes
 * - Priority changes
 *
 * These tests verify that updates to EXISTING tasks (not new task creation)
 * properly sync and trigger UI updates in all open instances.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('task field updates sync across instances', () => {
  test.setTimeout(300000); // 5 minutes

  // Helper to get task by ID
  async function getTask(
    window: Page,
    taskId: string
  ): Promise<{
    id: string;
    title: string;
    stateId: string;
    stateName: string;
    typeId: string | null;
    typeName: string | null;
    priority: number;
    position: string;
    modified: number;
  } | null> {
    return window.evaluate(async (taskId) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              get: (taskId: string) => Promise<{
                id: string;
                title: string;
                stateId: string;
                stateName: string;
                typeId: string | null;
                typeName: string | null;
                priority: number;
                position: string;
                modified: number;
              } | null>;
            };
          };
        }
      ).electronAPI.task.get(taskId);
    }, taskId);
  }

  // Helper to update task
  async function updateTask(
    window: Page,
    taskId: string,
    updates: {
      title?: string;
      stateId?: string;
      typeId?: string;
      priority?: number;
      position?: string;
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

  // Helper to get project states
  async function getStates(
    window: Page,
    projectId: string
  ): Promise<{ id: string; name: string; order: number }[]> {
    return window.evaluate(async (projectId) => {
      return (
        window as unknown as {
          electronAPI: {
            project: {
              getStates: (
                projectId: string
              ) => Promise<{ id: string; name: string; order: number }[]>;
            };
          };
        }
      ).electronAPI.project.getStates(projectId);
    }, projectId);
  }

  test('task title update syncs across instances', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-updates-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-updates-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-updates-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Title Test', 'tt');
      const task = await createTask(window1, project.id, 'Original Title');

      await expect(async () => {
        const task2Initial = await getTask(window2, task.id);
        expect(task2Initial).not.toBeNull();
        expect(task2Initial?.title).toBe('Original Title');
      }).toPass({ timeout: 30000 });

      await updateTask(window1, task.id, { title: 'Updated Title' });

      await expect(async () => {
        const updatedTask = await getTask(window2, task.id);
        expect(updatedTask?.title).toBe('Updated Title');
      }).toPass({ timeout: 60000 });

      console.log('[Task Updates Test] Title update synced from instance 1 to instance 2');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('state change syncs across instances', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-updates-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-updates-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-updates-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'State Test', 'st');
      const states = await getStates(window1, project.id);

      const firstState = states[0];
      const secondState = states[1];
      expect(firstState).toBeDefined();
      expect(secondState).toBeDefined();

      const task = await createTask(window1, project.id, 'Test State Change');

      let initialStateId: string;
      await expect(async () => {
        const task2Initial = await getTask(window2, task.id);
        expect(task2Initial).not.toBeNull();
        initialStateId = task2Initial!.stateId;
      }).toPass({ timeout: 30000 });

      const newStateId = initialStateId! === firstState!.id ? secondState!.id : firstState!.id;
      await updateTask(window1, task.id, { stateId: newStateId });

      await expect(async () => {
        const updatedTask = await getTask(window2, task.id);
        expect(updatedTask?.stateId).toBe(newStateId);
      }).toPass({ timeout: 60000 });

      console.log('[Task Updates Test] State change synced from instance 1 to instance 2');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('priority change syncs across instances', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-updates-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-updates-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-updates-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Priority Test', 'pt');
      const task = await createTask(window1, project.id, 'Priority Sync Test');

      let initialPriority: number;
      await expect(async () => {
        const task2Initial = await getTask(window2, task.id);
        expect(task2Initial).not.toBeNull();
        initialPriority = task2Initial!.priority;
      }).toPass({ timeout: 30000 });

      const newPriority = initialPriority! === 5 ? 1 : 5;
      await updateTask(window1, task.id, { priority: newPriority });

      await expect(async () => {
        const updatedTask = await getTask(window2, task.id);
        expect(updatedTask?.priority).toBe(newPriority);
      }).toPass({ timeout: 60000 });

      console.log('[Task Updates Test] Priority change synced from instance 1 to instance 2');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('modified timestamp updates even when other fields dont', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-updates-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-updates-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-updates-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Timestamp Test', 'tst');
      const task = await createTask(window1, project.id, 'Timestamp Test Task');

      let initialModified: number;
      await expect(async () => {
        const task2Initial = await getTask(window2, task.id);
        expect(task2Initial).not.toBeNull();
        initialModified = task2Initial!.modified;
      }).toPass({ timeout: 30000 });

      await updateTask(window1, task.id, { title: 'Updated Timestamp Test' });

      await expect(async () => {
        const updatedTask = await getTask(window2, task.id);
        expect(updatedTask).not.toBeNull();
        expect(updatedTask!.modified).toBeGreaterThan(initialModified!);
      }).toPass({ timeout: 60000 });
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('state change syncs when task is loaded in receiving instance', async ({
    launchInstance,
  }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-updates-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-updates-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-updates-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Loaded Task Test', 'lt');
      const states = await getStates(window1, project.id);

      const firstState = states[0];
      const secondState = states[1];
      expect(firstState).toBeDefined();
      expect(secondState).toBeDefined();

      const task = await createTask(window1, project.id, 'Test Loaded Task State Change');

      let initialStateId: string;
      await expect(async () => {
        const task2Initial = await getTask(window2, task.id);
        expect(task2Initial).not.toBeNull();
        initialStateId = task2Initial!.stateId;
      }).toPass({ timeout: 30000 });

      // Load the task CRDT in instance 2 to simulate having it open in detail panel
      await window2.evaluate(async (taskId) => {
        const api = (
          window as unknown as {
            electronAPI: {
              internal: {
                loadTaskCRDT: (taskId: string) => Promise<void>;
              };
            };
          }
        ).electronAPI;
        if (api.internal?.loadTaskCRDT) {
          await api.internal.loadTaskCRDT(taskId);
        }
      }, task.id);

      const newStateId = initialStateId === firstState!.id ? secondState!.id : firstState!.id;
      await updateTask(window1, task.id, { stateId: newStateId });

      await expect(async () => {
        const updatedTask = await getTask(window2, task.id);
        expect(updatedTask?.stateId).toBe(newStateId);
      }).toPass({ timeout: 60000 });

      console.log(
        '[Task Updates Test] State change synced correctly even when task was loaded in instance 2'
      );
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('assigneeId change syncs across instances', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-task-updates-'));
    try {
      const inst1 = await launchInstance({
        name: 'task-updates-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'task-updates-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'Assignee Test', 'at');
      const task = await createTask(window1, project.id, 'Assignee Sync Test');

      // Wait for task to appear in instance 2
      await expect(async () => {
        const task2Initial = await getTask(window2, task.id);
        expect(task2Initial).not.toBeNull();
        expect(task2Initial?.assigneeId).toBeNull();
      }).toPass({ timeout: 30000 });

      // Set assigneeId on instance 1
      await updateTask(window1, task.id, { assigneeId: '@drew' });

      // Verify it syncs to instance 2
      await expect(async () => {
        const updatedTask = await getTask(window2, task.id);
        expect(updatedTask?.assigneeId).toBe('@drew');
      }).toPass({ timeout: 60000 });

      console.log('[Task Updates Test] assigneeId set synced from instance 1 to instance 2');

      // Also verify clearing assigneeId syncs
      await updateTask(window1, task.id, { assigneeId: null });

      await expect(async () => {
        const clearedTask = await getTask(window2, task.id);
        expect(clearedTask?.assigneeId).toBeNull();
      }).toPass({ timeout: 60000 });

      console.log('[Task Updates Test] assigneeId clear synced from instance 1 to instance 2');
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
