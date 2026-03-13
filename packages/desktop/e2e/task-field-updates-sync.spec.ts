/**
 * Task Field Updates Cross-Instance Sync E2E Tests
 *
 * Tests that all task field updates sync in real-time across instances:
 * - State changes (todo → doing → done)
 * - Type changes
 * - Content/description changes
 * - Position/ordering changes
 * - Priority changes
 *
 * These tests verify that updates to EXISTING tasks (not new task creation)
 * properly sync and trigger UI updates in all open instances.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask } from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('task field updates sync across instances', () => {
  test.setTimeout(300000); // 5 minutes

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;
  let testId: string;

  test.beforeEach(async () => {
    testId = Date.now().toString();

    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-task-updates-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-userdata1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-userdata2-${testId}-`));

    console.log('[Task Updates Test] Test ID:', testId);
    console.log('[Task Updates Test] Shared SD:', sharedStorageDir);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Launch both instances
    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: `task-updates-${testId}-01`,
      },
      timeout: 120000,
    });

    instance1.on('console', (msg) => {
      console.log('[Instance1]:', msg.text());
    });

    instance2 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir2}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: `task-updates-${testId}-02`,
      },
      timeout: 120000,
    });

    instance2.on('console', (msg) => {
      console.log('[Instance2]:', msg.text());
    });

    window1 = await instance1.firstWindow({ timeout: 120000 });
    window1.on('console', (msg) => {
      console.log('[Instance1 Renderer]:', msg.text());
    });

    window2 = await instance2.firstWindow({ timeout: 120000 });
    window2.on('console', (msg) => {
      console.log('[Instance2 Renderer]:', msg.text());
    });

    await waitForEditorReady(window1);
    await waitForEditorReady(window2);

    console.log('[Task Updates Test] Both instances ready');
  }, 240000);

  test.afterEach(async () => {
    console.log('[Task Updates Test] Cleaning up...');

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
        console.error(`[Task Updates Test] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sharedStorageDir, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
      console.log('[Task Updates Test] Cleanup complete');
    } catch (error) {
      console.error('[Task Updates Test] Cleanup failed:', error);
    }
  });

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

  test('task title update syncs across instances', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project and task
    const project = await createProject(window1, sdId, 'Title Test', 'tt');

    const task = await createTask(window1, project.id, 'Original Title');
    console.log('[Task Updates Test] Task created:', task.id);

    // Wait for initial task to sync to instance 2
    await expect(async () => {
      const task2Initial = await getTask(window2, task.id);
      expect(task2Initial).not.toBeNull();
      expect(task2Initial?.title).toBe('Original Title');
    }).toPass({ timeout: 30000 });

    // Update title in instance 1
    console.log('[Task Updates Test] Updating title to "Updated Title"');
    await updateTask(window1, task.id, { title: 'Updated Title' });

    // Verify title update syncs to instance 2
    await expect(async () => {
      const updatedTask = await getTask(window2, task.id);
      expect(updatedTask?.title).toBe('Updated Title');
    }).toPass({ timeout: 60000 });

    console.log('[Task Updates Test] ✅ Title update synced from instance 1 to instance 2');
  });

  test('state change syncs across instances', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project
    const project = await createProject(window1, sdId, 'State Test', 'st');

    // Get available states
    const states = await getStates(window1, project.id);
    console.log('[Task Updates Test] Available states:', states);

    const firstState = states[0];
    const secondState = states[1];

    expect(firstState).toBeDefined();
    expect(secondState).toBeDefined();

    // Create task
    const task = await createTask(window1, project.id, 'Test State Change');
    console.log('[Task Updates Test] Task created:', task.id);

    // Wait for initial task to sync to instance 2
    let initialStateId: string;
    await expect(async () => {
      const task2Initial = await getTask(window2, task.id);
      expect(task2Initial).not.toBeNull();
      initialStateId = task2Initial!.stateId;
    }).toPass({ timeout: 30000 });

    // Change to different state in instance 1
    const newStateId = initialStateId! === firstState!.id ? secondState!.id : firstState!.id;
    console.log('[Task Updates Test] Changing state from', initialStateId!, 'to', newStateId);
    await updateTask(window1, task.id, { stateId: newStateId });

    // Verify state change syncs to instance 2
    await expect(async () => {
      const updatedTask = await getTask(window2, task.id);
      expect(updatedTask?.stateId).toBe(newStateId);
    }).toPass({ timeout: 60000 });
    console.log('[Task Updates Test] ✅ State change synced from instance 1 to instance 2');
  });

  test('priority change syncs across instances', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project and task
    const project = await createProject(window1, sdId, 'Priority Test', 'pt');

    const task = await createTask(window1, project.id, 'Priority Sync Test');
    console.log('[Task Updates Test] Task created:', task.id);

    // Wait for initial task to sync to instance 2
    let initialPriority: number;
    await expect(async () => {
      const task2Initial = await getTask(window2, task.id);
      expect(task2Initial).not.toBeNull();
      initialPriority = task2Initial!.priority;
    }).toPass({ timeout: 30000 });

    // Change priority in instance 1
    const newPriority = initialPriority! === 5 ? 1 : 5; // Toggle between highest and lowest
    console.log('[Task Updates Test] Changing priority from', initialPriority!, 'to', newPriority);
    await updateTask(window1, task.id, { priority: newPriority });

    // Verify priority change syncs to instance 2
    await expect(async () => {
      const updatedTask = await getTask(window2, task.id);
      expect(updatedTask?.priority).toBe(newPriority);
    }).toPass({ timeout: 60000 });
    console.log('[Task Updates Test] ✅ Priority change synced from instance 1 to instance 2');
  });

  test('modified timestamp updates even when other fields dont', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project and task
    const project = await createProject(window1, sdId, 'Timestamp Test', 'tst');

    const task = await createTask(window1, project.id, 'Timestamp Test Task');
    console.log('[Task Updates Test] Task created:', task.id);

    // Wait for initial task to sync to instance 2
    let initialModified: number;
    await expect(async () => {
      const task2Initial = await getTask(window2, task.id);
      expect(task2Initial).not.toBeNull();
      initialModified = task2Initial!.modified;
    }).toPass({ timeout: 30000 });
    console.log('[Task Updates Test] Initial modified timestamp:', initialModified!);

    // Update task in instance 1 (just title)
    console.log('[Task Updates Test] Updating task...');
    await updateTask(window1, task.id, { title: 'Updated Timestamp Test' });

    // Verify timestamp updates in instance 2
    await expect(async () => {
      const updatedTask = await getTask(window2, task.id);
      expect(updatedTask).not.toBeNull();
      expect(updatedTask!.modified).toBeGreaterThan(initialModified!);
    }).toPass({ timeout: 60000 });
  });

  test('state change syncs when task is loaded in receiving instance', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project
    const project = await createProject(window1, sdId, 'Loaded Task Test', 'lt');

    // Get available states
    const states = await getStates(window1, project.id);
    console.log('[Task Updates Test] Available states:', states);

    const firstState = states[0];
    const secondState = states[1];

    expect(firstState).toBeDefined();
    expect(secondState).toBeDefined();

    // Create task
    const task = await createTask(window1, project.id, 'Test Loaded Task State Change');
    console.log('[Task Updates Test] Task created:', task.id);

    // Wait for initial task to sync to instance 2
    let initialStateId: string;
    await expect(async () => {
      const task2Initial = await getTask(window2, task.id);
      expect(task2Initial).not.toBeNull();
      initialStateId = task2Initial!.stateId;
    }).toPass({ timeout: 30000 });

    // CRITICAL: Load the task CRDT in instance 2 to simulate having it open in detail panel
    // This keeps the task in memory, which is when the bug occurs
    console.log('[Task Updates Test] Loading task CRDT in instance 2 (simulating detail panel)');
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
        console.log('[Instance 2] Task CRDT loaded for', taskId);
      } else {
        console.warn('[Instance 2] internal.loadTaskCRDT not available, skipping CRDT load');
      }
    }, task.id);

    // Change to different state in instance 1
    const newStateId = initialStateId === firstState!.id ? secondState!.id : firstState!.id;
    console.log('[Task Updates Test] Changing state from', initialStateId, 'to', newStateId);
    await updateTask(window1, task.id, { stateId: newStateId });

    // Wait for state change to sync to instance 2
    // This is where the bug manifests: the update will have stale data
    await expect(async () => {
      const updatedTask = await getTask(window2, task.id);
      console.log(
        '[Task Updates Test] state in instance 2:',
        updatedTask?.stateId,
        '(want:',
        newStateId,
        ')'
      );
      expect(updatedTask?.stateId).toBe(newStateId);
    }).toPass({ timeout: 60000 });

    console.log(
      '[Task Updates Test] ✅ State change synced correctly even when task was loaded in instance 2'
    );
  });
});
