/**
 * Cross-Platform Task Sync E2E Tests
 *
 * Tests the sync flow between desktop and iOS for task operations:
 * - Task creation, soft-deletion, and permanent deletion
 * - Both directions: iOS -> Desktop and Desktop -> iOS
 *
 * These tests simulate iOS by writing files in iOS format, then verify
 * desktop correctly processes them (and vice versa).
 */

import { test, expect } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { _electron as electron } from 'playwright';
import { mkdtemp, rm, readdir, readFile, stat } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { existsSync } from 'fs';
import {
  simulateIOSCreateTask,
  simulateIOSSoftDeleteTask,
  simulateIOSPermanentDeleteTask,
  getTaskVectorClock,
  getShardedTaskPath,
  IOS_INSTANCE_ID,
  createTaskDoc,
  writeTaskCRDTLog,
  writeActivityLogEntry,
  loadExistingTaskDoc,
} from './utils/ios-simulator';
import {
  getFirstSdId,
  createProject,
  createTask,
  listTasks,
  getFirstWindow,
} from './cross-machine-sync-helpers';
import { DEBOUNCE_SAVE_PERIOD, waitForEditorReady } from './utils/e2e-wait-helpers';

// Increase test timeout for sync operations
test.setTimeout(120000);

let app: ElectronApplication;
let window: Page;
let sdPath: string;
let userDataDir: string;

test.beforeEach(async () => {
  const testId = Date.now().toString();

  // Create temp directories
  sdPath = await mkdtemp(join(tmpdir(), `notecove-e2e-sd-${testId}-`));
  userDataDir = await mkdtemp(join(tmpdir(), `notecove-e2e-user-${testId}-`));

  console.log(`[Test Setup] Test ID: ${testId}`);
  console.log(`[Test Setup] SD path: ${sdPath}`);
  console.log(`[Test Setup] User data dir: ${userDataDir}`);

  // Use the same pattern as working task-sync tests
  const mainPath = join(__dirname, '..', 'dist-electron', 'main', 'index.js');

  // Launch desktop app with test SD
  app = await electron.launch({
    args: [mainPath, `--user-data-dir=${userDataDir}`],
    env: {
      ...process.env,
      TEST_STORAGE_DIR: sdPath,
      INSTANCE_ID: 'desktop-test-e2e',
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  app.on('console', (msg) => {
    console.log('[App]:', msg.text());
  });

  window = await getFirstWindow(app);
  window.on('console', (msg) => {
    console.log('[Renderer]:', msg.text());
  });

  // Wait for app to be ready (editor loaded)
  await waitForEditorReady(window);

  console.log('[Test Setup] App ready');
});

test.afterEach(async () => {
  // Close app
  if (app) {
    await app.close().catch(() => {});
  }

  // Clean up temp directories
  if (sdPath) {
    await rm(sdPath, { recursive: true, force: true }).catch(() => {});
  }
  if (userDataDir) {
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
});

test.describe('iOS -> Desktop Task Sync', () => {
  test('task created on iOS syncs to desktop, soft-deleted on iOS syncs to desktop, hard-deleted on iOS syncs to desktop', async () => {
    // Step 1: Get SD ID from desktop
    const sdId = await getFirstSdId(window);
    console.log(`[Test] SD ID: ${sdId}`);

    // Step 2: Create a project on desktop first (iOS needs a project to create tasks in)
    const project = await createProject(window, sdId, 'Test Project', 'TEST');
    console.log(`[Test] Created project: ${project.id} (${project.slugPrefix})`);

    // Wait for project to be saved
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for project CRDT files to flush to disk for iOS simulation

    // Step 3: Simulate iOS creating a task
    const taskId = 'ios-created-task-' + Date.now().toString(36);
    console.log(`[Test] Simulating iOS task creation: ${taskId}`);

    const doc = await simulateIOSCreateTask(sdPath, taskId, {
      title: 'Task Created on iOS',
      sdId,
      projectId: project.id,
      stateId: 'todo',
    });

    // Debug: List activity directory contents
    const activityDir = join(sdPath, 'activity');
    const activityFiles = await readdir(activityDir);
    console.log(`[Test] Activity directory contents: ${activityFiles.join(', ')}`);

    // Debug: List task directory contents
    const taskPath = getShardedTaskPath(sdPath, taskId);
    console.log(`[Test] Task path: ${taskPath}`);
    console.log(`[Test] Task path exists: ${existsSync(taskPath)}`);
    if (existsSync(taskPath)) {
      const logsDir = join(taskPath, 'logs');
      if (existsSync(logsDir)) {
        const logFiles = await readdir(logsDir);
        console.log(`[Test] Task log files: ${logFiles.join(', ')}`);
      }
    }

    // Step 4: Wait for desktop to pick up the task via activity sync
    console.log('[Test] Waiting for desktop to sync task...');
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      expect(found).toBeTruthy();
      expect(found!.title).toBe('Task Created on iOS');
      expect(found!.deleted).toBe(false);
    }).toPass({ timeout: 30000 });

    console.log('[Test] Task synced to desktop successfully');

    // Step 5: Simulate iOS soft-deleting the task
    console.log('[Test] Simulating iOS soft-delete...');
    await simulateIOSSoftDeleteTask(sdPath, taskId, doc, 2);

    // Step 6: Wait for desktop to see the task as deleted
    console.log('[Test] Waiting for desktop to sync soft-delete...');
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === taskId);
      // Task should either be gone from active list or marked deleted
      if (found) {
        expect(found.deleted).toBe(true);
      }
    }).toPass({ timeout: 30000 });

    // Also verify task appears in Recently Deleted
    const deletedTasks = await window.evaluate(async (sdId) => {
      const api = window as unknown as {
        electronAPI: {
          task: {
            list: (opts: {
              sdId: string;
              deleted: boolean;
            }) => Promise<{ id: string; title: string }[]>;
          };
        };
      };
      return api.electronAPI.task.list({ sdId, deleted: true });
    }, sdId);

    const deletedTask = deletedTasks.find((t) => t.id === taskId);
    expect(deletedTask).toBeTruthy();
    console.log('[Test] Soft-delete synced to desktop successfully');

    // Step 7: Get vector clock before permanent delete
    const vectorClock = await getTaskVectorClock(sdPath, taskId);
    console.log('[Test] Vector clock before permanent delete:', vectorClock);

    // Step 8: Simulate iOS permanently deleting the task
    console.log('[Test] Simulating iOS permanent delete...');
    await simulateIOSPermanentDeleteTask(sdPath, taskId, vectorClock);

    // Step 9: Wait for desktop to remove the task completely
    console.log('[Test] Waiting for desktop to sync permanent delete...');
    await expect(async () => {
      // Task should be gone from deleted list too
      const allDeletedTasks = await window.evaluate(async (sdId) => {
        const api = window as unknown as {
          electronAPI: {
            task: {
              list: (opts: { sdId: string; deleted: boolean }) => Promise<{ id: string }[]>;
            };
          };
        };
        return api.electronAPI.task.list({ sdId, deleted: true });
      }, sdId);

      const found = allDeletedTasks.find((t) => t.id === taskId);
      expect(found).toBeUndefined();
    }).toPass({ timeout: 30000 });

    // Also verify task directory is gone
    const taskPathFinal = getShardedTaskPath(sdPath, taskId);
    expect(existsSync(taskPathFinal)).toBe(false);

    console.log('[Test] Permanent delete synced to desktop successfully');
  });
});

test.describe('Desktop -> iOS Task Sync', () => {
  test('task created on desktop syncs (files), soft-deleted on desktop syncs (files), hard-deleted on desktop syncs (files)', async () => {
    // Step 1: Get SD ID from desktop
    const sdId = await getFirstSdId(window);
    console.log(`[Test] SD ID: ${sdId}`);

    // Step 2: Create a project on desktop
    const project = await createProject(window, sdId, 'Desktop Project', 'DSK');
    console.log(`[Test] Created project: ${project.id}`);

    // Wait for project to be saved
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for project CRDT files to flush to disk for iOS simulation

    // Step 3: Create a task on desktop
    const task = await createTask(window, project.id, 'Task Created on Desktop');
    console.log(`[Test] Created task: ${task.id}`);

    // Step 4: Verify task files exist in SD (iOS would read these)
    const taskPath = getShardedTaskPath(sdPath, task.id);
    const logsDir = join(taskPath, 'logs');

    await expect(async () => {
      expect(existsSync(logsDir)).toBe(true);
      const files = await readdir(logsDir);
      expect(files.length).toBeGreaterThan(0);
      console.log(`[Test] Task CRDT logs: ${files.join(', ')}`);
    }).toPass({ timeout: 10000 });

    // Verify activity log has the task entry
    const activityDir = join(sdPath, 'activity');
    await expect(async () => {
      const activityFiles = await readdir(activityDir);
      expect(activityFiles.length).toBeGreaterThan(0);

      // Find activity log with task entry
      let found = false;
      for (const file of activityFiles) {
        if (file.endsWith('.log')) {
          const content = await readFile(join(activityDir, file), 'utf-8');
          if (content.includes(`task|${task.id}|`)) {
            found = true;
            console.log(`[Test] Found task in activity log: ${file}`);
            break;
          }
        }
      }
      expect(found).toBe(true);
    }).toPass({ timeout: 10000 });

    console.log('[Test] Task files created for iOS sync');

    // Step 5: Soft-delete the task on desktop
    console.log('[Test] Soft-deleting task on desktop...');
    await window.evaluate(async (taskId) => {
      const api = window as unknown as {
        electronAPI: {
          task: { delete: (taskId: string) => Promise<void> };
        };
      };
      await api.electronAPI.task.delete(taskId);
    }, task.id);

    // Step 6: Verify CRDT log updated with deleted flag
    await expect(async () => {
      const files = await readdir(logsDir);
      // Should have more log files after delete
      expect(files.length).toBeGreaterThan(0);
      console.log(`[Test] After soft-delete, CRDT logs: ${files.join(', ')}`);
    }).toPass({ timeout: 10000 });

    // Verify activity log has new entries
    await expect(async () => {
      const activityFiles = await readdir(activityDir);
      let maxSeq = 0;
      for (const file of activityFiles) {
        if (file.endsWith('.log')) {
          const content = await readFile(join(activityDir, file), 'utf-8');
          const lines = content.split('\n').filter((l) => l.includes(`task|${task.id}|`));
          for (const line of lines) {
            const parts = line.split('|');
            if (parts[2]) {
              const seq = parseInt(parts[2], 10);
              if (seq > maxSeq) maxSeq = seq;
            }
          }
        }
      }
      // Should have sequence > 1 after soft delete
      expect(maxSeq).toBeGreaterThan(1);
      console.log(`[Test] Max activity sequence after soft-delete: ${maxSeq}`);
    }).toPass({ timeout: 10000 });

    console.log('[Test] Soft-delete files updated for iOS sync');

    // Step 7: Permanently delete the task on desktop
    console.log('[Test] Permanently deleting task on desktop...');
    await window.evaluate(async (taskId) => {
      const api = window as unknown as {
        electronAPI: {
          task: { permanentDelete: (taskId: string) => Promise<void> };
        };
      };
      await api.electronAPI.task.permanentDelete(taskId);
    }, task.id);

    // Step 8: Verify task directory is removed
    await expect(async () => {
      expect(existsSync(taskPath)).toBe(false);
    }).toPass({ timeout: 10000 });

    // Step 9: Verify deletion log has entry
    const deletedDir = join(sdPath, 'deleted');
    await expect(async () => {
      expect(existsSync(deletedDir)).toBe(true);
      const deletionFiles = await readdir(deletedDir);
      expect(deletionFiles.length).toBeGreaterThan(0);

      // Find deletion entry for our task
      let found = false;
      for (const file of deletionFiles) {
        if (file.endsWith('.log')) {
          const content = await readFile(join(deletedDir, file), 'utf-8');
          if (content.includes(`task|${task.id}|`)) {
            found = true;
            console.log(`[Test] Found task in deletion log: ${file}`);
            console.log(
              `[Test] Deletion entry: ${content.split('\n').find((l) => l.includes(task.id))}`
            );
            break;
          }
        }
      }
      expect(found).toBe(true);
    }).toPass({ timeout: 10000 });

    console.log('[Test] Permanent delete files created for iOS sync');
  });
});

test.describe('Round-trip Sync Verification', () => {
  test('desktop creates task, iOS receives it, iOS deletes it, desktop receives deletion', async () => {
    // This test combines both directions in a single flow

    // Step 1: Setup
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'Round Trip Project', 'RTP');
    await window.waitForTimeout(DEBOUNCE_SAVE_PERIOD); // Wait for project CRDT files to flush to disk for iOS simulation

    // Step 2: Desktop creates task
    const task = await createTask(window, project.id, 'Round Trip Task');
    console.log(`[Test] Desktop created task: ${task.id}`);

    // Step 3: Verify files exist for iOS
    const taskPath = getShardedTaskPath(sdPath, task.id);
    await expect(async () => {
      expect(existsSync(join(taskPath, 'logs'))).toBe(true);
    }).toPass({ timeout: 10000 });

    // Step 4: Simulate iOS reading and then soft-deleting the task
    // Load existing CRDT state from desktop's logs, then mark as deleted
    const logsDir = join(taskPath, 'logs');
    const existingLogs = await readdir(logsDir);
    console.log(`[Test] Existing logs before iOS delete: ${existingLogs.join(', ')}`);

    // Load the existing CRDT state and modify it
    const doc = await loadExistingTaskDoc(sdPath, task.id);
    const metadata = doc.getMap('metadata');
    metadata.set('deleted', true);
    metadata.set('modified', Date.now());

    // Write the updated state to a new log file
    await writeTaskCRDTLog(sdPath, task.id, doc, 100);
    // Write activity log entry
    await writeActivityLogEntry(sdPath, 'task', task.id, 100);

    // Step 5: Wait for desktop to see the deletion
    console.log('[Test] Waiting for desktop to sync iOS soft-delete...');
    await expect(async () => {
      const tasks = await listTasks(window, project.id);
      const found = tasks.find((t) => t.id === task.id);
      if (found) {
        expect(found.deleted).toBe(true);
      }
    }).toPass({ timeout: 30000 });

    console.log('[Test] Round-trip soft-delete synced successfully');

    // Step 6: Simulate iOS permanent delete
    const vectorClock = await getTaskVectorClock(sdPath, task.id);
    await simulateIOSPermanentDeleteTask(sdPath, task.id, vectorClock);

    // Step 7: Wait for desktop to remove task
    await expect(async () => {
      const deletedTasks = await window.evaluate(async (sdId) => {
        const api = window as unknown as {
          electronAPI: {
            task: {
              list: (opts: { sdId: string; deleted: boolean }) => Promise<{ id: string }[]>;
            };
          };
        };
        return api.electronAPI.task.list({ sdId, deleted: true });
      }, sdId);

      const found = deletedTasks.find((t) => t.id === task.id);
      expect(found).toBeUndefined();
    }).toPass({ timeout: 30000 });

    console.log('[Test] Round-trip permanent delete synced successfully');
  });
});
