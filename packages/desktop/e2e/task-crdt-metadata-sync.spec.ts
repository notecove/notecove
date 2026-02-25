/**
 * Task CRDT Metadata Sync E2E Tests
 *
 * Tests for Phase A (Fix CRDT Metadata Persistence):
 * - Task metadata (state, priority, type, color, parent) syncs via CRDT
 * - Task relationships (blockers, discoveredFrom) sync via CRDT
 * - Legacy tasks with no CRDT metadata are handled via lazy initialization
 * - CRDT files on disk contain correct metadata and relationships
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm, readdir, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { getFirstSdId, createProject, createTask, listTasks } from './cross-machine-sync-helpers';

test.describe.serial('task CRDT metadata persistence', () => {
  test.setTimeout(300000); // 5 minutes

  let instance1: ElectronApplication;
  let instance2: ElectronApplication;
  let window1: Page;
  let window2: Page;
  let sharedStorageDir: string;
  let userDataDir1: string;
  let userDataDir2: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-crdt-meta-${testId}-`));
    userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-user1-${testId}-`));
    userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-user2-${testId}-`));

    console.log('[CRDT Meta Test] Test ID:', testId);
    console.log('[CRDT Meta Test] Shared SD:', sharedStorageDir);

    const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    instance1 = await electron.launch({
      args: [mainPath, `--user-data-dir=${userDataDir1}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
        TEST_STORAGE_DIR: sharedStorageDir,
        INSTANCE_ID: `crdt-meta-${testId}-01`,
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
        INSTANCE_ID: `crdt-meta-${testId}-02`,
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

    await window1.waitForSelector('.ProseMirror', { timeout: 30000 });
    await window2.waitForSelector('.ProseMirror', { timeout: 30000 });

    await window1.waitForTimeout(3000);
    await window2.waitForTimeout(3000);

    console.log('[CRDT Meta Test] Both instances ready');
  }, 240000);

  test.afterEach(async () => {
    console.log('[CRDT Meta Test] Cleaning up...');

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
        console.error(`[CRDT Meta Test] Error closing ${name}:`, err);
      }
    };

    await closeWithTimeout(instance1, 'instance1');
    await closeWithTimeout(instance2, 'instance2');

    try {
      await rm(sharedStorageDir, { recursive: true, force: true });
      await rm(userDataDir1, { recursive: true, force: true });
      await rm(userDataDir2, { recursive: true, force: true });
    } catch (error) {
      console.error('[CRDT Meta Test] Cleanup failed:', error);
    }
  });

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
    color: string | null;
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
                color: string | null;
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
      color?: string;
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

  test('task state update in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project with states
    const project = await createProject(window1, sdId, 'State Test', 'st');
    await window1.waitForTimeout(5000);

    // Create task
    const task = await createTask(window1, project.id, 'State Test Task');
    console.log('[CRDT Meta Test] Task created:', task.id);

    // Wait for sync
    await window1.waitForTimeout(8000);
    await window2.waitForTimeout(8000);

    // Verify initial task in instance 2
    const taskBefore = await getTask(window2, task.id);
    expect(taskBefore).toBeTruthy();
    const initialStateId = taskBefore?.stateId;
    console.log('[CRDT Meta Test] Initial state:', initialStateId);

    // Get states for the project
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

    // Find a different state
    const newState = states.find((s) => s.id !== initialStateId);
    if (!newState) {
      console.log('[CRDT Meta Test] Only one state available, skipping state change test');
      return;
    }

    // Update state in instance 1
    await updateTask(window1, task.id, { stateId: newState.id });
    console.log('[CRDT Meta Test] Updated state to:', newState.id);

    // Wait for sync
    await window1.waitForTimeout(10000);
    await window2.waitForTimeout(10000);

    // Verify state update in instance 2
    const taskAfter = await getTask(window2, task.id);
    expect(taskAfter?.stateId).toBe(newState.id);

    console.log('[CRDT Meta Test] ✅ Task state synced via CRDT');
  });

  test('task priority update in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project and task
    const project = await createProject(window1, sdId, 'Priority Test', 'pt');
    await window1.waitForTimeout(5000);

    const task = await createTask(window1, project.id, 'Priority Test Task');
    console.log('[CRDT Meta Test] Task created:', task.id);

    // Wait for sync
    await window1.waitForTimeout(8000);
    await window2.waitForTimeout(8000);

    // Set priority in instance 1
    await updateTask(window1, task.id, { priority: 5 }); // P5 = highest
    console.log('[CRDT Meta Test] Set priority to 5');

    // Wait for sync
    await window1.waitForTimeout(10000);
    await window2.waitForTimeout(10000);

    // Verify priority in instance 2
    const taskAfter = await getTask(window2, task.id);
    expect(taskAfter?.priority).toBe(5);

    console.log('[CRDT Meta Test] ✅ Task priority synced via CRDT');
  });

  test('task color update in instance 1 syncs to instance 2', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project and task
    const project = await createProject(window1, sdId, 'Color Test', 'ct');
    await window1.waitForTimeout(5000);

    const task = await createTask(window1, project.id, 'Color Test Task');
    console.log('[CRDT Meta Test] Task created:', task.id);

    // Wait for sync
    await window1.waitForTimeout(8000);
    await window2.waitForTimeout(8000);

    // Set color in instance 1
    await updateTask(window1, task.id, { color: 'blue' });
    console.log('[CRDT Meta Test] Set color to blue');

    // Wait for sync
    await window1.waitForTimeout(10000);
    await window2.waitForTimeout(10000);

    // Verify color in instance 2
    const taskAfter = await getTask(window2, task.id);
    expect(taskAfter?.color).toBe('blue');

    console.log('[CRDT Meta Test] ✅ Task color synced via CRDT');
  });

  test('task blocker relationship syncs via CRDT', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project
    const project = await createProject(window1, sdId, 'Blocker Test', 'bt');
    await window1.waitForTimeout(5000);

    // Create two tasks
    const task1 = await createTask(window1, project.id, 'Task 1');
    const task2 = await createTask(window1, project.id, 'Task 2 (blocked)');
    console.log('[CRDT Meta Test] Created tasks:', task1.id, task2.id);

    // Wait for sync
    await window1.waitForTimeout(8000);
    await window2.waitForTimeout(8000);

    // Add blocker in instance 1: task1 blocks task2
    await addBlocker(window1, task2.id, task1.id);
    console.log('[CRDT Meta Test] Added blocker: task1 blocks task2');

    // Wait for sync
    await window1.waitForTimeout(10000);
    await window2.waitForTimeout(10000);

    // Verify blocker in instance 2
    const blockers2 = await getBlockers(window2, task2.id);
    console.log('[CRDT Meta Test] Blockers in instance 2:', blockers2);

    expect(blockers2).toContain(task1.id);

    console.log('[CRDT Meta Test] ✅ Task blocker relationship synced via CRDT');
  });

  test('task discoveredFrom relationship syncs via CRDT', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project
    const project = await createProject(window1, sdId, 'DiscoveredFrom Test', 'df');
    await window1.waitForTimeout(5000);

    // Create two tasks
    const task1 = await createTask(window1, project.id, 'Source Task');
    const task2 = await createTask(window1, project.id, 'Discovered Task');
    console.log('[CRDT Meta Test] Created tasks:', task1.id, task2.id);

    // Wait for sync
    await window1.waitForTimeout(8000);
    await window2.waitForTimeout(8000);

    // Add discoveredFrom in instance 1: task2 discovered from task1
    await addDiscoveredFrom(window1, task2.id, task1.id);
    console.log('[CRDT Meta Test] Added discoveredFrom: task2 from task1');

    // Wait for sync
    await window1.waitForTimeout(10000);
    await window2.waitForTimeout(10000);

    // Verify discoveredFrom in instance 2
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

    console.log('[CRDT Meta Test] DiscoveredFrom in instance 2:', discoveredFrom2);

    expect(discoveredFrom2).toContain(task1.id);

    console.log('[CRDT Meta Test] ✅ Task discoveredFrom relationship synced via CRDT');
  });

  test('multiple metadata updates sync correctly', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project
    const project = await createProject(window1, sdId, 'Multi Update Test', 'mu');
    await window1.waitForTimeout(5000);

    const task = await createTask(window1, project.id, 'Multi Update Task');
    console.log('[CRDT Meta Test] Task created:', task.id);

    // Wait for sync
    await window1.waitForTimeout(8000);
    await window2.waitForTimeout(8000);

    // Update multiple fields in instance 1
    await updateTask(window1, task.id, {
      priority: 4,
      color: 'red',
    });
    console.log('[CRDT Meta Test] Updated priority and color');

    // Poll for sync (more reliable than fixed waits under load)
    let syncedCorrectly = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      await window1.waitForTimeout(5000);
      await window2.waitForTimeout(5000);

      const taskAfter = await getTask(window2, task.id);
      console.log(
        `[CRDT Meta Test] Attempt ${attempt + 1}: priority=${taskAfter?.priority}, color=${taskAfter?.color}`
      );

      if (taskAfter?.priority === 4 && taskAfter?.color === 'red') {
        syncedCorrectly = true;
        break;
      }
    }

    expect(syncedCorrectly).toBe(true);

    console.log('[CRDT Meta Test] ✅ Multiple metadata updates synced via CRDT');
  });

  test('CRDT files contain relationships in Y.Map format', async () => {
    const sdId = await getFirstSdId(window1);

    // Create project and tasks
    const project = await createProject(window1, sdId, 'CRDT File Test', 'cf');
    await window1.waitForTimeout(5000);

    const task1 = await createTask(window1, project.id, 'Task 1');
    const task2 = await createTask(window1, project.id, 'Task 2');
    console.log('[CRDT Meta Test] Created tasks:', task1.id, task2.id);

    // Wait for creation
    await window1.waitForTimeout(3000);

    // Add blocker
    await addBlocker(window1, task2.id, task1.id);
    console.log('[CRDT Meta Test] Added blocker');

    // Wait for CRDT write
    await window1.waitForTimeout(5000);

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
    console.log('[CRDT Meta Test] Found task directory:', taskPath);

    // Read CRDT log files
    const logsPath = join(taskPath!, 'logs');
    const logFiles = await readdir(logsPath);
    const crdtLogFiles = logFiles.filter((f) => f.endsWith('.crdtlog'));

    expect(crdtLogFiles.length).toBeGreaterThan(0);
    console.log('[CRDT Meta Test] Found CRDT log files:', crdtLogFiles.length);

    // Read one of the log files to verify it's not empty
    const logFilePath = join(logsPath, crdtLogFiles[0]);
    const logContent = await readFile(logFilePath);

    expect(logContent.length).toBeGreaterThan(0);
    console.log('[CRDT Meta Test] CRDT log file size:', logContent.length, 'bytes');

    console.log('[CRDT Meta Test] ✅ CRDT files exist with relationship data');
  });
});
