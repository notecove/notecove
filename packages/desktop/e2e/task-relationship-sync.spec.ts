/**
 * Task Relationship Cross-Instance Sync E2E Tests
 *
 * Tests that blocker, discovered-from, and parent task changes sync
 * between two desktop instances sharing the same SD directory.
 *
 * Measures actual latency to identify sync bottlenecks.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import {
  getFirstSdId,
  createProject,
  createTask,
  listTasks,
  addBlocker,
  getBlockers,
  removeBlocker,
  addDiscoveredFrom,
  getDiscoveredFrom,
  removeDiscoveredFrom,
  updateTask,
  getTask,
  getParentTask,
} from './cross-machine-sync-helpers';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.describe.serial('task relationship cross-instance sync', () => {
  test.setTimeout(300000); // 5 minutes

  test('blocker added in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-rel-sync-'));
    try {
      const inst1 = await launchInstance({
        name: 'rel-sync-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'rel-sync-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'RelSync Test', 'RST');
      const taskA = await createTask(window1, project.id, 'Task A - Target');
      const taskB = await createTask(window1, project.id, 'Task B - Blocker');

      await expect
        .poll(
          async () => {
            const tasks = await listTasks(window2, project.id);
            return tasks.filter((t) => !t.deleted).length;
          },
          { timeout: 30000, intervals: [500] }
        )
        .toBeGreaterThanOrEqual(2);

      console.log(`[RelSync] Adding blocker: task ${taskB.id} blocks task ${taskA.id}`);
      const addStart = Date.now();

      await addBlocker(window1, taskA.id, taskB.id);

      const blockers1 = await getBlockers(window1, taskA.id);
      expect(blockers1.length).toBe(1);
      expect(blockers1[0]!.id).toBe(taskB.id);

      let syncedAt: number | null = null;
      await expect
        .poll(
          async () => {
            const blockers = await getBlockers(window2, taskA.id);
            if (blockers.length > 0 && !syncedAt) {
              syncedAt = Date.now();
              console.log(`[RelSync] Instance 2 received blocker after ${syncedAt - addStart}ms`);
            }
            return blockers.length;
          },
          { timeout: 15000, intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000] }
        )
        .toBe(1);

      const blockers2 = await getBlockers(window2, taskA.id);
      expect(blockers2[0]!.id).toBe(taskB.id);
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('discovered-from added in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-rel-sync-'));
    try {
      const inst1 = await launchInstance({
        name: 'rel-sync-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'rel-sync-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'RelSync DF Test', 'RDF');
      const taskA = await createTask(window1, project.id, 'Task A - Target');
      const taskC = await createTask(window1, project.id, 'Task C - Source');

      await expect
        .poll(
          async () => {
            const tasks = await listTasks(window2, project.id);
            return tasks.filter((t) => !t.deleted).length;
          },
          { timeout: 30000, intervals: [500] }
        )
        .toBeGreaterThanOrEqual(2);

      const addStart = Date.now();
      await addDiscoveredFrom(window1, taskA.id, taskC.id);

      const df1 = await getDiscoveredFrom(window1, taskA.id);
      expect(df1.length).toBe(1);
      expect(df1[0]!.id).toBe(taskC.id);

      let syncedAt: number | null = null;
      await expect
        .poll(
          async () => {
            const df = await getDiscoveredFrom(window2, taskA.id);
            if (df.length > 0 && !syncedAt) {
              syncedAt = Date.now();
              console.log(
                `[RelSync] Instance 2 received discovered-from after ${syncedAt - addStart}ms`
              );
            }
            return df.length;
          },
          { timeout: 15000, intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000] }
        )
        .toBe(1);
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('parent task set in instance 1 syncs to instance 2', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-rel-sync-'));
    try {
      const inst1 = await launchInstance({
        name: 'rel-sync-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'rel-sync-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'RelSync Parent Test', 'RPT');
      const taskA = await createTask(window1, project.id, 'Task A - Parent');
      const taskC = await createTask(window1, project.id, 'Task C - Child');

      await expect
        .poll(
          async () => {
            const tasks = await listTasks(window2, project.id);
            return tasks.filter((t) => !t.deleted).length;
          },
          { timeout: 30000, intervals: [500] }
        )
        .toBeGreaterThanOrEqual(2);

      const addStart = Date.now();
      await updateTask(window1, taskC.id, { parentTaskId: taskA.id });

      const parent1 = await getParentTask(window1, taskC.id);
      expect(parent1).not.toBeNull();
      expect(parent1!.id).toBe(taskA.id);

      let syncedAt: number | null = null;
      await expect
        .poll(
          async () => {
            const parent = await getParentTask(window2, taskC.id);
            if (parent && !syncedAt) {
              syncedAt = Date.now();
              console.log(
                `[RelSync] Instance 2 received parent task after ${syncedAt - addStart}ms`
              );
            }
            return parent?.id ?? null;
          },
          { timeout: 15000, intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000] }
        )
        .toBe(taskA.id);
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('blocker added in instance 2 syncs back to instance 1', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-rel-sync-'));
    try {
      const inst1 = await launchInstance({
        name: 'rel-sync-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'rel-sync-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'RelSync Reverse Test', 'RRV');
      const taskB = await createTask(window1, project.id, 'Task B - Target');
      const taskC = await createTask(window1, project.id, 'Task C - Blocker');

      await expect
        .poll(
          async () => {
            const tasks = await listTasks(window2, project.id);
            return tasks.filter((t) => !t.deleted).length;
          },
          { timeout: 30000, intervals: [500] }
        )
        .toBeGreaterThanOrEqual(2);

      const addStart = Date.now();
      await addBlocker(window2, taskB.id, taskC.id);

      let syncedAt: number | null = null;
      await expect
        .poll(
          async () => {
            const blockers = await getBlockers(window1, taskB.id);
            if (blockers.length > 0 && !syncedAt) {
              syncedAt = Date.now();
              console.log(`[RelSync] Instance 1 received blocker after ${syncedAt - addStart}ms`);
            }
            return blockers.length;
          },
          { timeout: 15000, intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000] }
        )
        .toBe(1);
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('clearing parent task syncs to instance 2', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-rel-sync-'));
    try {
      const inst1 = await launchInstance({
        name: 'rel-sync-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'rel-sync-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'RelSync Clear Parent', 'RCP');
      const taskA = await createTask(window1, project.id, 'Task A - Parent');
      const taskC = await createTask(window1, project.id, 'Task C - Child');

      await expect
        .poll(
          async () => {
            const tasks = await listTasks(window2, project.id);
            return tasks.filter((t) => !t.deleted).length;
          },
          { timeout: 30000, intervals: [500] }
        )
        .toBeGreaterThanOrEqual(2);

      // Set parent first
      await updateTask(window1, taskC.id, { parentTaskId: taskA.id });

      await expect
        .poll(
          async () => {
            const parent = await getParentTask(window2, taskC.id);
            return parent?.id ?? null;
          },
          { timeout: 15000, intervals: [500] }
        )
        .toBe(taskA.id);

      // Now clear parent
      const clearStart = Date.now();
      await updateTask(window1, taskC.id, { parentTaskId: null });

      const parent1 = await getParentTask(window1, taskC.id);
      expect(parent1).toBeNull();

      let syncedAt: number | null = null;
      await expect
        .poll(
          async () => {
            const parent = await getParentTask(window2, taskC.id);
            if (!parent && !syncedAt) {
              syncedAt = Date.now();
              console.log(
                `[RelSync] Instance 2 received cleared parent after ${syncedAt - clearStart}ms`
              );
            }
            return parent;
          },
          { timeout: 15000, intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000] }
        )
        .toBeNull();
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('remove blocker on A → B blocker removed', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-rel-sync-'));
    try {
      const inst1 = await launchInstance({
        name: 'rel-sync-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'rel-sync-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'RelSync Remove Blocker', 'RRB');
      const taskA = await createTask(window1, project.id, 'Task A - Target');
      const taskB = await createTask(window1, project.id, 'Task B - Blocker');

      await expect
        .poll(
          async () => {
            const tasks = await listTasks(window2, project.id);
            return tasks.filter((t) => !t.deleted).length;
          },
          { timeout: 30000, intervals: [500] }
        )
        .toBeGreaterThanOrEqual(2);

      // Add blocker first
      await addBlocker(window1, taskA.id, taskB.id);

      await expect
        .poll(
          async () => {
            const blockers = await getBlockers(window2, taskA.id);
            return blockers.length;
          },
          { timeout: 15000, intervals: [500] }
        )
        .toBe(1);

      // Now remove blocker
      const removeStart = Date.now();
      await removeBlocker(window1, taskA.id, taskB.id);

      const blockers1 = await getBlockers(window1, taskA.id);
      expect(blockers1.find((b) => b.id === taskB.id)).toBeUndefined();

      let syncedAt: number | null = null;
      await expect
        .poll(
          async () => {
            const blockers = await getBlockers(window2, taskA.id);
            const found = blockers.find((b) => b.id === taskB.id);
            if (!found && !syncedAt) {
              syncedAt = Date.now();
              console.log(
                `[RelSync] Instance 2 received blocker removal after ${syncedAt - removeStart}ms`
              );
            }
            return found;
          },
          { timeout: 15000, intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000] }
        )
        .toBeUndefined();
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });

  test('remove discovered-from on A → B relationship removed', async ({ launchInstance }) => {
    const sharedStorageDir = mkdtempSync(join(tmpdir(), 'notecove-rel-sync-'));
    try {
      const inst1 = await launchInstance({
        name: 'rel-sync-01',
        storageDir: sharedStorageDir,
      });
      const inst2 = await launchInstance({
        name: 'rel-sync-02',
        storageDir: sharedStorageDir,
      });
      await waitForEditorReady(inst1.window);
      await waitForEditorReady(inst2.window);

      const window1 = inst1.window;
      const window2 = inst2.window;

      const sdId = await getFirstSdId(window1);
      const project = await createProject(window1, sdId, 'RelSync Remove DF', 'RRD');
      const taskA = await createTask(window1, project.id, 'Task A - Target');
      const taskC = await createTask(window1, project.id, 'Task C - Source');

      await expect
        .poll(
          async () => {
            const tasks = await listTasks(window2, project.id);
            return tasks.filter((t) => !t.deleted).length;
          },
          { timeout: 30000, intervals: [500] }
        )
        .toBeGreaterThanOrEqual(2);

      // Add discovered-from first
      await addDiscoveredFrom(window1, taskA.id, taskC.id);

      await expect
        .poll(
          async () => {
            const df = await getDiscoveredFrom(window2, taskA.id);
            return df.length;
          },
          { timeout: 15000, intervals: [500] }
        )
        .toBe(1);

      // Now remove it
      const removeStart = Date.now();
      await removeDiscoveredFrom(window1, taskA.id, taskC.id);

      const df1 = await getDiscoveredFrom(window1, taskA.id);
      expect(df1.find((d) => d.id === taskC.id)).toBeUndefined();

      let syncedAt: number | null = null;
      await expect
        .poll(
          async () => {
            const df = await getDiscoveredFrom(window2, taskA.id);
            const found = df.find((d) => d.id === taskC.id);
            if (!found && !syncedAt) {
              syncedAt = Date.now();
              console.log(
                `[RelSync] Instance 2 received discovered-from removal after ${syncedAt - removeStart}ms`
              );
            }
            return found;
          },
          { timeout: 15000, intervals: [200, 200, 200, 500, 500, 1000, 1000, 2000] }
        )
        .toBeUndefined();
    } finally {
      rmSync(sharedStorageDir, { recursive: true, force: true });
    }
  });
});
