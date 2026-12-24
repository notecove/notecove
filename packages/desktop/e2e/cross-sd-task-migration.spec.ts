/**
 * E2E Tests: Cross-SD Task Migration — Two-Instance Visibility
 *
 * Verifies that when a task is moved to a project in a different SD,
 * it correctly appears/disappears from instances that only see one SD.
 *
 * Setup:
 *   - Instance A: SD1 (shared) + SD2 (private)
 *   - Instance B: SD1 (shared) only
 *   - FileSyncSimulator connects SD1 between both instances
 *
 * Scenarios:
 *   1. Task moves from shared SD1 → private SD2: disappears from B
 *   2. Task moves from private SD2 → shared SD1: appears on B
 */

import { test, expect, type Page } from './fixtures';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { waitForEditorReady, SD_INIT_SETTLE, DEBOUNCE_SAVE_PERIOD } from './utils/e2e-wait-helpers';

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function addSd(page: Page, name: string, path: string): Promise<string> {
  const sdId = await page.evaluate(
    async ({ name, path }) => window.electronAPI.sd.create(name, path),
    { name, path }
  );
  await page.waitForTimeout(SD_INIT_SETTLE);
  return sdId;
}

async function getFirstSdId(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const sds = await window.electronAPI.sd.list();
    return sds[0]?.id ?? '';
  });
}

async function createProject(
  page: Page,
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<string> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      const project = await window.electronAPI.project.create({ sdId, name, slugPrefix });
      return project.id;
    },
    { sdId, name, slugPrefix }
  );
}

async function createTask(
  page: Page,
  projectId: string,
  title: string
): Promise<{ id: string; title: string }> {
  return page.evaluate(
    async ({ projectId, title }) => {
      const task = await window.electronAPI.task.create({ projectId, title });
      return { id: task.id, title: task.title };
    },
    { projectId, title }
  );
}

async function moveTaskToProject(
  page: Page,
  taskId: string,
  targetProjectId: string
): Promise<{ id: string; title: string }> {
  return page.evaluate(
    async ({ taskId, targetProjectId }) => {
      const result = await window.electronAPI.task.moveToProject(taskId, targetProjectId);
      return { id: result.id, title: result.title };
    },
    { taskId, targetProjectId }
  );
}

async function listTasks(
  page: Page,
  projectId: string
): Promise<Array<{ id: string; title: string; deleted: boolean }>> {
  return page.evaluate(async (projectId) => {
    return window.electronAPI.task.list({ projectId });
  }, projectId);
}

// ─── Test Suite ──────────────────────────────────────────────────────────────

test.describe('cross-SD task migration — two-instance visibility', () => {
  let sd1: string; // Shared SD (both instances)
  let sd2: string; // Private SD (Instance A only)

  test.beforeEach(() => {
    const testId = Date.now().toString();
    sd1 = mkdtempSync(join(tmpdir(), `notecove-csdtask-sd1-${testId}-`));
    sd2 = mkdtempSync(join(tmpdir(), `notecove-csdtask-sd2-${testId}-`));
  });

  test.afterEach(async () => {
    try {
      rmSync(sd1, { recursive: true, force: true });
      rmSync(sd2, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('task moving from shared SD to private SD disappears from Instance B; moving back makes it reappear', async ({
    launchInstance,
  }) => {
    // Instance A: starts with SD1 (shared)
    const instA = await launchInstance({ name: 'csd-task-A', storageDir: sd1 });
    const windowA = instA.window;
    await waitForEditorReady(windowA, { timeout: 20000 });

    // Get SD1 ID from Instance A, then add SD2 (private)
    const sd1Id = await getFirstSdId(windowA);
    const sd2Id = await addSd(windowA, 'Private SD', sd2);

    // Both instances directly access the same sd1 directory (same-machine sync).
    // SD2 is NOT shared — only Instance A has it.

    // Launch Instance B with SD1 only
    const instB = await launchInstance({
      name: 'csd-task-B',
      storageDir: sd1,
    });
    const windowB = instB.window;
    await waitForEditorReady(windowB, { timeout: 20000 });

    // Create project in SD1 (shared) and SD2 (private)
    const project1Id = await createProject(windowA, sd1Id, 'Shared Project', 'shrd');
    const project2Id = await createProject(windowA, sd2Id, 'Private Project', 'priv');

    // Wait for SD1 project to sync to Instance B
    await windowA.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Create a task in project1 (shared SD) on Instance A
    const task = await createTask(windowA, project1Id, 'Migratable Task');
    await windowA.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Verify Instance B can see the task in the shared project
    await expect(async () => {
      const tasks = await listTasks(windowB, project1Id);
      expect(tasks.some((t) => t.title === 'Migratable Task')).toBe(true);
    }).toPass({ intervals: [1000, 2000, 3000], timeout: 30000 });

    // ─── Scenario 1: Move task from shared SD1 → private SD2 ───
    // This is a cross-SD move — task gets new ID, old one is soft-deleted
    const movedTask = await moveTaskToProject(windowA, task.id, project2Id);
    expect(movedTask.id).not.toBe(task.id); // New ID assigned
    await windowA.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Instance B should no longer see the task in the shared project
    // (old task is soft-deleted, new task is in private SD2 which B can't see)
    await expect(async () => {
      const tasks = await listTasks(windowB, project1Id);
      const found = tasks.find((t) => t.title === 'Migratable Task');
      expect(found).toBeUndefined();
    }).toPass({ intervals: [1000, 2000, 3000], timeout: 30000 });

    // Instance A should see the task in the private project
    const tasksInPrivate = await listTasks(windowA, project2Id);
    expect(tasksInPrivate.some((t) => t.title === 'Migratable Task')).toBe(true);

    // ─── Scenario 2: Move task from private SD2 → shared SD1 ───
    const movedBack = await moveTaskToProject(windowA, movedTask.id, project1Id);
    expect(movedBack.id).not.toBe(movedTask.id); // Another new ID
    await windowA.waitForTimeout(DEBOUNCE_SAVE_PERIOD);

    // Instance B should now see the task again in the shared project
    await expect(async () => {
      const tasks = await listTasks(windowB, project1Id);
      expect(tasks.some((t) => t.title === 'Migratable Task')).toBe(true);
    }).toPass({ intervals: [1000, 2000, 3000], timeout: 30000 });

    // The final task ID should be different from both previous IDs
    const finalTasks = await listTasks(windowB, project1Id);
    const finalTask = finalTasks.find((t) => t.title === 'Migratable Task');
    expect(finalTask?.id).not.toBe(task.id);
    expect(finalTask?.id).not.toBe(movedTask.id);
  });
});
