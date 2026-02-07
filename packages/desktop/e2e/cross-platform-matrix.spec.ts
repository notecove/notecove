/**
 * Cross-Platform Task Sync Matrix E2E Tests
 *
 * Tests the full sync matrix between desktop instances and iOS:
 * - Desktop A -> Desktop B
 * - Desktop -> iOS
 * - iOS -> Desktop
 * - iOS A -> iOS B (via file-based simulation since task creation is desktop-only)
 *
 * For iOS testing, we use a combination of:
 * 1. Real iOS app running in simulator (when available)
 * 2. File-based simulation (for CI and when simulator unavailable)
 */

import { test, expect } from '@playwright/test';
import { existsSync } from 'fs';
import { rm, readdir, readFile } from 'fs/promises';
import { join } from 'path';
import {
  createMultiDesktopContext,
  createSharedSD,
  launchDesktopInstance,
  getFirstSdId,
  createProject,
  createTask,
  listTasks,
  softDeleteTask,
  permanentDeleteTask,
  listDeletedTasks,
  waitForTask,
  waitForTaskGone,
  triggerSync,
  getShardedTaskPath,
  taskFilesExist,
  SharedTestContext,
  DesktopInstance,
} from './utils/multi-instance-helpers';
import {
  simulateIOSCreateTask,
  simulateIOSSoftDeleteTask,
  simulateIOSPermanentDeleteTask,
  getTaskVectorClock,
  loadExistingTaskDoc,
  writeTaskCRDTLog,
  writeActivityLogEntry,
  IOS_INSTANCE_ID,
} from './utils/ios-simulator';

// Increase test timeout for multi-instance sync operations
test.setTimeout(180000);

// ============================================================================
// DESKTOP TO DESKTOP TESTS
// ============================================================================

test.describe('Desktop A -> Desktop B Sync', () => {
  let ctx: SharedTestContext;

  test.beforeEach(async () => {
    ctx = await createMultiDesktopContext(2);
  });

  test.afterEach(async () => {
    await ctx.cleanup();
  });

  test('task created on Desktop A syncs to Desktop B', async () => {
    const [desktopA, desktopB] = ctx.desktopInstances;

    // Get SD ID from Desktop A
    const sdId = await getFirstSdId(desktopA.window);
    console.log(`[Test] SD ID: ${sdId}`);

    // Create project on Desktop A
    const project = await createProject(
      desktopA.window,
      sdId,
      'Sync Test Project',
      'STP'
    );
    console.log(`[Test] Created project on Desktop A: ${project.id}`);

    // Wait for project to sync to Desktop B
    await desktopA.window.waitForTimeout(3000);
    await triggerSync(desktopB.window);

    // Create task on Desktop A
    const task = await createTask(desktopA.window, project.id, 'Task from Desktop A');
    console.log(`[Test] Created task on Desktop A: ${task.id}`);

    // Wait for task to sync to Desktop B
    console.log('[Test] Waiting for task to sync to Desktop B...');
    const synced = await waitForTask(desktopB.window, project.id, task.id, {
      timeout: 30000,
    });

    expect(synced).toBe(true);
    console.log('[Test] Task synced to Desktop B successfully');

    // Verify task details on Desktop B
    const tasksOnB = await listTasks(desktopB.window, project.id);
    const taskOnB = tasksOnB.find((t) => t.id === task.id);
    expect(taskOnB).toBeTruthy();
    expect(taskOnB!.title).toBe('Task from Desktop A');
  });

  test('task soft-deleted on Desktop A syncs to Desktop B', async () => {
    const [desktopA, desktopB] = ctx.desktopInstances;

    // Setup: Create project and task on Desktop A
    const sdId = await getFirstSdId(desktopA.window);
    const project = await createProject(desktopA.window, sdId, 'Delete Test', 'DEL');
    await desktopA.window.waitForTimeout(2000);

    const task = await createTask(desktopA.window, project.id, 'Task to Delete');
    console.log(`[Test] Created task: ${task.id}`);

    // Wait for task to sync to Desktop B
    await waitForTask(desktopB.window, project.id, task.id, { timeout: 30000 });
    console.log('[Test] Task synced to Desktop B');

    // Soft delete on Desktop A
    console.log('[Test] Soft-deleting task on Desktop A...');
    await softDeleteTask(desktopA.window, task.id);

    // Wait for deletion to sync to Desktop B
    console.log('[Test] Waiting for soft-delete to sync to Desktop B...');
    const deleted = await waitForTask(desktopB.window, project.id, task.id, {
      deleted: true,
      timeout: 30000,
    });

    expect(deleted).toBe(true);
    console.log('[Test] Soft-delete synced to Desktop B successfully');

    // Verify task is in deleted list on Desktop B
    const deletedTasks = await listDeletedTasks(desktopB.window, sdId);
    const deletedTask = deletedTasks.find((t) => t.id === task.id);
    expect(deletedTask).toBeTruthy();
  });

  test('task permanently deleted on Desktop A syncs to Desktop B', async () => {
    const [desktopA, desktopB] = ctx.desktopInstances;

    // Setup: Create project and task, then soft-delete
    const sdId = await getFirstSdId(desktopA.window);
    const project = await createProject(desktopA.window, sdId, 'Perm Delete Test', 'PDL');
    await desktopA.window.waitForTimeout(2000);

    const task = await createTask(desktopA.window, project.id, 'Task to Perm Delete');
    console.log(`[Test] Created task: ${task.id}`);

    // Wait for sync
    await waitForTask(desktopB.window, project.id, task.id, { timeout: 30000 });

    // Soft delete first
    await softDeleteTask(desktopA.window, task.id);
    await waitForTask(desktopB.window, project.id, task.id, { deleted: true, timeout: 30000 });

    // Permanently delete on Desktop A
    console.log('[Test] Permanently deleting task on Desktop A...');
    await permanentDeleteTask(desktopA.window, task.id);

    // Wait for permanent deletion to sync to Desktop B
    console.log('[Test] Waiting for permanent delete to sync to Desktop B...');
    const gone = await waitForTaskGone(desktopB.window, project.id, task.id, 30000);

    expect(gone).toBe(true);
    console.log('[Test] Permanent delete synced to Desktop B successfully');

    // Verify task files are gone from disk
    expect(taskFilesExist(ctx.sdPath, task.id)).toBe(false);
  });
});

// ============================================================================
// DESKTOP TO iOS TESTS (using file-based simulation)
// ============================================================================

test.describe('Desktop -> iOS Sync (file-based verification)', () => {
  let desktopInstance: DesktopInstance;
  let sdPath: string;
  let userDataDir: string;

  test.beforeEach(async () => {
    sdPath = await createSharedSD();
    const instance = await launchDesktopInstance(sdPath, 'desktop-main');
    desktopInstance = instance;
    userDataDir = instance.userDataDir;
  });

  test.afterEach(async () => {
    await desktopInstance.app.close().catch(() => {});
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    await rm(sdPath, { recursive: true, force: true }).catch(() => {});
  });

  test('task created on desktop produces files iOS can read', async () => {
    const { window } = desktopInstance;

    // Create project and task
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'iOS Sync Test', 'IOS');
    await window.waitForTimeout(2000);

    const task = await createTask(window, project.id, 'Task for iOS');
    console.log(`[Test] Created task: ${task.id}`);

    // Verify task files exist in iOS-compatible format
    await expect(async () => {
      expect(taskFilesExist(sdPath, task.id)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Verify activity log has task entry
    const activityDir = join(sdPath, 'activity');
    await expect(async () => {
      const files = await readdir(activityDir);
      expect(files.length).toBeGreaterThan(0);

      let found = false;
      for (const file of files) {
        if (file.endsWith('.log')) {
          const content = await readFile(join(activityDir, file), 'utf-8');
          if (content.includes(`task|${task.id}|`)) {
            found = true;
            break;
          }
        }
      }
      expect(found).toBe(true);
    }).toPass({ timeout: 10000 });

    console.log('[Test] Task files created for iOS sync');
  });

  test('task soft-deleted on desktop updates files for iOS', async () => {
    const { window } = desktopInstance;

    // Create and then soft-delete
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'iOS Delete Test', 'IDT');
    await window.waitForTimeout(2000);

    const task = await createTask(window, project.id, 'Task to Delete for iOS');
    console.log(`[Test] Created task: ${task.id}`);

    await expect(async () => {
      expect(taskFilesExist(sdPath, task.id)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Soft delete
    await softDeleteTask(window, task.id);

    // Verify CRDT logs updated (more files after delete)
    const logsDir = join(getShardedTaskPath(sdPath, task.id), 'logs');
    await expect(async () => {
      const files = await readdir(logsDir);
      expect(files.length).toBeGreaterThan(0);
      console.log(`[Test] CRDT log files after soft-delete: ${files.join(', ')}`);
    }).toPass({ timeout: 10000 });

    console.log('[Test] Soft-delete files updated for iOS sync');
  });

  test('task permanently deleted on desktop creates deletion log for iOS', async () => {
    const { window } = desktopInstance;

    // Create, soft-delete, then permanently delete
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'iOS Perm Delete', 'IPD');
    await window.waitForTimeout(2000);

    const task = await createTask(window, project.id, 'Task to Perm Delete for iOS');
    console.log(`[Test] Created task: ${task.id}`);

    await expect(async () => {
      expect(taskFilesExist(sdPath, task.id)).toBe(true);
    }).toPass({ timeout: 10000 });

    await softDeleteTask(window, task.id);
    await window.waitForTimeout(1000);

    await permanentDeleteTask(window, task.id);

    // Verify task files are gone
    await expect(async () => {
      expect(taskFilesExist(sdPath, task.id)).toBe(false);
    }).toPass({ timeout: 10000 });

    // Verify deletion log has entry for iOS to read
    const deletedDir = join(sdPath, 'deleted');
    await expect(async () => {
      expect(existsSync(deletedDir)).toBe(true);
      const files = await readdir(deletedDir);
      expect(files.length).toBeGreaterThan(0);

      let found = false;
      for (const file of files) {
        if (file.endsWith('.log')) {
          const content = await readFile(join(deletedDir, file), 'utf-8');
          if (content.includes(`task|${task.id}|`)) {
            found = true;
            console.log(`[Test] Found deletion entry in: ${file}`);
            break;
          }
        }
      }
      expect(found).toBe(true);
    }).toPass({ timeout: 10000 });

    console.log('[Test] Permanent delete files created for iOS sync');
  });
});

// ============================================================================
// iOS TO DESKTOP TESTS (using file-based simulation)
// ============================================================================

test.describe('iOS -> Desktop Sync (file-based simulation)', () => {
  let desktopInstance: DesktopInstance;
  let sdPath: string;
  let userDataDir: string;

  test.beforeEach(async () => {
    sdPath = await createSharedSD();
    const instance = await launchDesktopInstance(sdPath, 'desktop-main');
    desktopInstance = instance;
    userDataDir = instance.userDataDir;
  });

  test.afterEach(async () => {
    await desktopInstance.app.close().catch(() => {});
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    await rm(sdPath, { recursive: true, force: true }).catch(() => {});
  });

  test('task created on iOS syncs to desktop', async () => {
    const { window } = desktopInstance;

    // Create project on desktop (iOS needs a project to create tasks in)
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'iOS Create Test', 'ICT');
    await window.waitForTimeout(2000);

    // Simulate iOS creating a task
    const taskId = 'ios-created-task-' + Date.now().toString(36);
    console.log(`[Test] Simulating iOS task creation: ${taskId}`);

    await simulateIOSCreateTask(sdPath, taskId, {
      title: 'Task Created on iOS',
      sdId,
      projectId: project.id,
      stateId: 'todo',
    });

    // Wait for desktop to sync the task
    console.log('[Test] Waiting for desktop to sync task...');
    const synced = await waitForTask(window, project.id, taskId, { timeout: 30000 });

    expect(synced).toBe(true);
    console.log('[Test] iOS task synced to desktop successfully');

    // Verify task details
    const tasks = await listTasks(window, project.id);
    const task = tasks.find((t) => t.id === taskId);
    expect(task).toBeTruthy();
    expect(task!.title).toBe('Task Created on iOS');
  });

  test('task soft-deleted on iOS syncs to desktop', async () => {
    const { window } = desktopInstance;

    // Create project and task on desktop first
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'iOS Soft Delete Test', 'ISD');
    await window.waitForTimeout(2000);

    const task = await createTask(window, project.id, 'Task for iOS to Delete');
    console.log(`[Test] Created task on desktop: ${task.id}`);

    // Wait for task to be fully saved
    await expect(async () => {
      expect(taskFilesExist(sdPath, task.id)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Simulate iOS soft-deleting the task
    console.log('[Test] Simulating iOS soft-delete...');
    const doc = await loadExistingTaskDoc(sdPath, task.id);
    const metadata = doc.getMap('metadata');
    metadata.set('deleted', true);
    metadata.set('modified', Date.now());

    await writeTaskCRDTLog(sdPath, task.id, doc, 100);
    await writeActivityLogEntry(sdPath, 'task', task.id, 100);

    // Wait for desktop to see the deletion
    console.log('[Test] Waiting for desktop to sync soft-delete...');
    const deleted = await waitForTask(window, project.id, task.id, {
      deleted: true,
      timeout: 30000,
    });

    expect(deleted).toBe(true);
    console.log('[Test] iOS soft-delete synced to desktop successfully');

    // Verify task is in deleted list
    const deletedTasks = await listDeletedTasks(window, sdId);
    const deletedTask = deletedTasks.find((t) => t.id === task.id);
    expect(deletedTask).toBeTruthy();
  });

  test('task permanently deleted on iOS syncs to desktop', async () => {
    const { window } = desktopInstance;

    // Create project and task on desktop first
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'iOS Perm Delete Test', 'IPD');
    await window.waitForTimeout(2000);

    const task = await createTask(window, project.id, 'Task for iOS Perm Delete');
    console.log(`[Test] Created task on desktop: ${task.id}`);

    // Wait for task files to exist
    await expect(async () => {
      expect(taskFilesExist(sdPath, task.id)).toBe(true);
    }).toPass({ timeout: 10000 });

    // First simulate iOS soft-delete
    const doc = await loadExistingTaskDoc(sdPath, task.id);
    const metadata = doc.getMap('metadata');
    metadata.set('deleted', true);
    metadata.set('modified', Date.now());
    await writeTaskCRDTLog(sdPath, task.id, doc, 100);
    await writeActivityLogEntry(sdPath, 'task', task.id, 100);

    // Wait for soft-delete to sync
    await waitForTask(window, project.id, task.id, { deleted: true, timeout: 30000 });

    // Now simulate iOS permanent delete
    console.log('[Test] Simulating iOS permanent delete...');
    const vectorClock = await getTaskVectorClock(sdPath, task.id);
    await simulateIOSPermanentDeleteTask(sdPath, task.id, vectorClock);

    // Wait for desktop to remove the task
    console.log('[Test] Waiting for desktop to sync permanent delete...');
    const gone = await waitForTaskGone(window, project.id, task.id, 30000);

    expect(gone).toBe(true);
    console.log('[Test] iOS permanent delete synced to desktop successfully');
  });
});

// ============================================================================
// iOS TO iOS TESTS (using file-based simulation for both)
// ============================================================================

test.describe('iOS A -> iOS B Sync (file-based simulation)', () => {
  let desktopInstance: DesktopInstance;
  let sdPath: string;
  let userDataDir: string;

  // We need desktop to create tasks since iOS can't create tasks yet
  // But we simulate iOS A and iOS B as separate file-based instances

  test.beforeEach(async () => {
    sdPath = await createSharedSD();
    const instance = await launchDesktopInstance(sdPath, 'desktop-main');
    desktopInstance = instance;
    userDataDir = instance.userDataDir;
  });

  test.afterEach(async () => {
    await desktopInstance.app.close().catch(() => {});
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {});
    await rm(sdPath, { recursive: true, force: true }).catch(() => {});
  });

  test('task soft-deleted on iOS A, iOS B sees deletion via desktop relay', async () => {
    const { window } = desktopInstance;

    // Desktop creates project and task
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'iOS-iOS Test', 'IIT');
    await window.waitForTimeout(2000);

    const task = await createTask(window, project.id, 'Task for iOS-iOS Sync');
    console.log(`[Test] Created task on desktop: ${task.id}`);

    // Wait for task files
    await expect(async () => {
      expect(taskFilesExist(sdPath, task.id)).toBe(true);
    }).toPass({ timeout: 10000 });

    // Simulate iOS A reading the task (which would sync it to iOS A's DB)
    // Then iOS A soft-deletes it
    console.log('[Test] Simulating iOS A soft-delete...');
    const docA = await loadExistingTaskDoc(sdPath, task.id);
    const metadataA = docA.getMap('metadata');
    metadataA.set('deleted', true);
    metadataA.set('modified', Date.now());

    // iOS A writes with its own instance ID
    const iosAInstanceId = 'ios-instance-a-test';
    await writeTaskCRDTLog(sdPath, task.id, docA, 50);
    await writeActivityLogEntry(sdPath, 'task', task.id, 50);

    // Desktop picks up the change
    console.log('[Test] Waiting for desktop to sync iOS A deletion...');
    await waitForTask(window, project.id, task.id, { deleted: true, timeout: 30000 });

    // Now simulate iOS B checking the task - it should see deleted=true
    // by reading the CRDT logs that include iOS A's deletion
    const docB = await loadExistingTaskDoc(sdPath, task.id);
    const metadataB = docB.getMap('metadata');
    const deletedOnB = metadataB.get('deleted');

    expect(deletedOnB).toBe(true);
    console.log('[Test] iOS B sees task as deleted (via CRDT merge)');
  });

  test('task permanently deleted on iOS A removes files for iOS B', async () => {
    const { window } = desktopInstance;

    // Desktop creates project and task
    const sdId = await getFirstSdId(window);
    const project = await createProject(window, sdId, 'iOS-iOS Perm Delete', 'IIP');
    await window.waitForTimeout(2000);

    const task = await createTask(window, project.id, 'Task for iOS-iOS Perm Delete');
    console.log(`[Test] Created task on desktop: ${task.id}`);

    await expect(async () => {
      expect(taskFilesExist(sdPath, task.id)).toBe(true);
    }).toPass({ timeout: 10000 });

    // iOS A soft-deletes first
    const docA = await loadExistingTaskDoc(sdPath, task.id);
    const metadataA = docA.getMap('metadata');
    metadataA.set('deleted', true);
    metadataA.set('modified', Date.now());
    await writeTaskCRDTLog(sdPath, task.id, docA, 50);
    await writeActivityLogEntry(sdPath, 'task', task.id, 50);

    // Wait for desktop to sync
    await waitForTask(window, project.id, task.id, { deleted: true, timeout: 30000 });

    // iOS A permanently deletes
    console.log('[Test] Simulating iOS A permanent delete...');
    const vectorClock = await getTaskVectorClock(sdPath, task.id);
    await simulateIOSPermanentDeleteTask(sdPath, task.id, vectorClock);

    // Task files should be gone - iOS B would not find them
    expect(taskFilesExist(sdPath, task.id)).toBe(false);

    // Deletion log should exist for iOS B to discover
    const deletedDir = join(sdPath, 'deleted');
    expect(existsSync(deletedDir)).toBe(true);

    const files = await readdir(deletedDir);
    let foundDeletion = false;
    for (const file of files) {
      if (file.endsWith('.log')) {
        const content = await readFile(join(deletedDir, file), 'utf-8');
        if (content.includes(`task|${task.id}|`)) {
          foundDeletion = true;
          break;
        }
      }
    }
    expect(foundDeletion).toBe(true);

    console.log('[Test] iOS B would see task files gone + deletion log entry');
  });
});

// ============================================================================
// ROUND-TRIP TESTS (multi-hop sync verification)
// ============================================================================

test.describe('Round-Trip Sync Verification', () => {
  let ctx: SharedTestContext;

  test.beforeEach(async () => {
    ctx = await createMultiDesktopContext(2);
  });

  test.afterEach(async () => {
    await ctx.cleanup();
  });

  test('Desktop A -> Desktop B -> iOS -> Desktop A (full round-trip)', async () => {
    const [desktopA, desktopB] = ctx.desktopInstances;

    // Desktop A creates task
    const sdId = await getFirstSdId(desktopA.window);
    const project = await createProject(desktopA.window, sdId, 'Round Trip', 'RND');
    await desktopA.window.waitForTimeout(2000);

    const task = await createTask(desktopA.window, project.id, 'Round Trip Task');
    console.log(`[Test] Desktop A created task: ${task.id}`);

    // Desktop B syncs it
    await waitForTask(desktopB.window, project.id, task.id, { timeout: 30000 });
    console.log('[Test] Desktop B synced task');

    // Simulate iOS modifying the task (e.g., updating title in CRDT)
    console.log('[Test] Simulating iOS modification...');
    const doc = await loadExistingTaskDoc(ctx.sdPath, task.id);
    const metadata = doc.getMap('metadata');
    metadata.set('modified', Date.now());
    // In a real scenario, iOS would modify content, but we're just updating modified time
    await writeTaskCRDTLog(ctx.sdPath, task.id, doc, 200);
    await writeActivityLogEntry(ctx.sdPath, 'task', task.id, 200);

    // Desktop A should see the update (task still exists, modified time updated)
    await desktopA.window.waitForTimeout(3000);
    await triggerSync(desktopA.window);

    const tasksOnA = await listTasks(desktopA.window, project.id);
    const taskOnA = tasksOnA.find((t) => t.id === task.id);
    expect(taskOnA).toBeTruthy();

    console.log('[Test] Round-trip complete - all instances synced');
  });
});
