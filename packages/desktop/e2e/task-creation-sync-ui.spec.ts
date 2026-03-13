/**
 * E2E Tests: New Task Creation Not Synced to Open Views (Regression)
 *
 * Regression tests for the bug: tasks created in instance A do not appear
 * reactively in instance B's kanban or list views. The workaround is to close
 * and reopen the project window.
 *
 * Root cause: sd-watcher-callbacks.ts broadcasts task:created with
 * { sdId, taskId, projectId } but the renderer's onCreated callback expects
 * { task: TaskCache, projectId, folderId }. Since data.task is undefined,
 * the condition `data.task` in useTasks.ts fails and the task is silently
 * dropped from UI state.
 *
 * Test strategy: a sentinel task is created before opening the project window
 * and synced to both instances. The test waits for the sentinel to appear in
 * instance B's view — this guarantees loadTasks() has completed and the view
 * is fully initialized. Only THEN is a new task created in instance A. If the
 * new task appears reactively, the bug is fixed. If not, the test times out
 * and fails — confirming the bug.
 *
 * These tests FAIL with the buggy code and PASS after the fix.
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { resolve, join } from 'path';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

// ============================================================================
// Helpers
// ============================================================================

async function getSdId(window: Page): Promise<string> {
  return window.evaluate(() => {
    return (
      window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
    ).electronAPI.sd
      .list()
      .then((sds: { id: string }[]) => sds[0]?.id);
  });
}

async function createProject(
  window: Page,
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<{ id: string }> {
  return window.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      const api = window as unknown as {
        electronAPI: {
          folder: { list: (sdId: string) => Promise<{ id: string; name: string }[]> };
          project: {
            create: (input: {
              name: string;
              slugPrefix: string;
              sdId: string;
              defaultFolderId?: string;
            }) => Promise<{ id: string }>;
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

async function createTask(
  window: Page,
  projectId: string,
  title: string
): Promise<{ id: string; title: string }> {
  return window.evaluate(
    async ({ projectId, title }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: { projectId: string; title: string }) => Promise<{
                id: string;
                title: string;
              }>;
            };
          };
        }
      ).electronAPI.task.create({ projectId, title });
    },
    { projectId, title }
  );
}

async function openProjectWindow(window: Page, projectId: string): Promise<void> {
  return window.evaluate(async (id) => {
    await (
      window as unknown as {
        electronAPI: { project: { openWindow: (id: string) => Promise<void> } };
      }
    ).electronAPI.project.openWindow(id);
  }, projectId);
}

interface TestContext {
  instance1: ElectronApplication;
  instance2: ElectronApplication;
  window1: Page;
  window2: Page;
  projectId: string;
  sentinelTitle: string;
  sharedStorageDir: string;
  userDataDir1: string;
  userDataDir2: string;
}

async function setupTestContext(testId: string): Promise<TestContext> {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

  const sharedStorageDir = await mkdtemp(join(tmpdir(), `notecove-sync-ui-${testId}-`));
  const userDataDir1 = await mkdtemp(join(tmpdir(), `notecove-sync-ud1-${testId}-`));
  const userDataDir2 = await mkdtemp(join(tmpdir(), `notecove-sync-ud2-${testId}-`));

  const instance1 = await electron.launch({
    args: [mainPath, `--user-data-dir=${userDataDir1}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: `sync-ui-${testId}-A`,
    },
    timeout: 60000,
  });

  const instance2 = await electron.launch({
    args: [mainPath, `--user-data-dir=${userDataDir2}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      TEST_STORAGE_DIR: sharedStorageDir,
      INSTANCE_ID: `sync-ui-${testId}-B`,
    },
    timeout: 60000,
  });

  instance1.on('console', (msg) => console.log('[Instance1]:', msg.text()));
  instance2.on('console', (msg) => console.log('[Instance2]:', msg.text()));

  const window1 = await instance1.firstWindow({ timeout: 60000 });
  const window2 = await instance2.firstWindow({ timeout: 60000 });

  window1.on('console', (msg) => console.log('[Instance1 Renderer]:', msg.text()));
  window2.on('console', (msg) => console.log('[Instance2 Renderer]:', msg.text()));

  await waitForEditorReady(window1);
  await waitForEditorReady(window2);

  // Create project in instance 1
  const sdId = await getSdId(window1);
  const project = await createProject(window1, sdId, 'Sync Visibility Test', 'svt');
  const projectId = project.id;
  console.log('[Sync UI Test] Project created:', projectId);

  // Create a sentinel task BEFORE opening any project windows.
  // Wait for it to sync to instance 2's DB. Each test waits for the sentinel
  // to appear in the view — confirming loadTasks() has completed and the view
  // is fully initialized with existing tasks.
  const sentinelTitle = `Sentinel Task ${testId}`;
  await createTask(window1, projectId, sentinelTitle);
  console.log('[Sync UI Test] Sentinel task created:', sentinelTitle);

  // Wait for sentinel task to sync to instance 2
  await expect(async () => {
    const tasks = await window2.evaluate(async (pid) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              listByProject: (projectId: string) => Promise<{ id: string; title: string }[]>;
            };
          };
        }
      ).electronAPI.task.listByProject(pid);
    }, projectId);
    expect(tasks.some((t) => t.title === sentinelTitle)).toBe(true);
  }).toPass({ timeout: 30000 });
  console.log('[Sync UI Test] Setup complete');

  return {
    instance1,
    instance2,
    window1,
    window2,
    projectId,
    sentinelTitle,
    sharedStorageDir,
    userDataDir1,
    userDataDir2,
  };
}

async function teardownTestContext(ctx: TestContext): Promise<void> {
  const closeWithTimeout = async (app: ElectronApplication | undefined): Promise<void> => {
    if (!app) return;
    await Promise.race([
      app.close(),
      new Promise<void>((resolve) => setTimeout(resolve, 5000)),
    ]).catch(() => {});
  };
  await closeWithTimeout(ctx.instance1);
  await closeWithTimeout(ctx.instance2);
  await rm(ctx.sharedStorageDir, { recursive: true, force: true }).catch(() => {});
  await rm(ctx.userDataDir1, { recursive: true, force: true }).catch(() => {});
  await rm(ctx.userDataDir2, { recursive: true, force: true }).catch(() => {});
}

// ============================================================================
// Tests
// ============================================================================

test.describe('new task creation sync - UI visibility (regression)', () => {
  /**
   * BUG REGRESSION: new task from instance A should appear in instance B's
   * open kanban board without requiring the project window to be closed and
   * reopened.
   *
   * FAILS with buggy code (task:created sync event drops data.task → task not
   * added to UI state).
   * PASSES after fix.
   */
  test('new task from instance A appears in open kanban board on instance B', async () => {
    test.setTimeout(180000);
    const testId = Date.now().toString();
    const ctx = await setupTestContext(testId);

    try {
      // Open project window in instance 2 (kanban is the default view)
      const windowPromise = ctx.instance2.waitForEvent('window', { timeout: 15000 });
      await openProjectWindow(ctx.window2, ctx.projectId);
      const projectWindow = await windowPromise;
      await projectWindow.waitForLoadState('domcontentloaded');

      // Wait for the sentinel to appear — confirms loadTasks() completed and
      // the kanban board is fully initialized with existing tasks.
      await expect(projectWindow.locator(`text=${ctx.sentinelTitle}`).first()).toBeVisible({
        timeout: 20000,
      });
      console.log('[Sync UI Test] Kanban view fully loaded (sentinel visible)');

      // Create a new task in instance 1 AFTER the view is confirmed fully loaded
      const taskTitle = `Kanban Sync Task ${Date.now()}`;
      await createTask(ctx.window1, ctx.projectId, taskTitle);
      console.log('[Sync UI Test] New task created in instance A:', taskTitle);

      // Assert the new task appears in instance B's kanban board WITHOUT
      // closing/reopening the project window.
      //
      // FAILS with buggy code: data.task is undefined in the sync-triggered
      // task:created event, so useTasks.ts drops the event and never adds the
      // task to UI state.
      //
      // PASSES after fix.
      await expect(projectWindow.locator(`text=${taskTitle}`).first()).toBeVisible({
        timeout: 30000,
      });

      console.log('[Sync UI Test] ✅ Task appeared in kanban view of instance B');
      await projectWindow.close();
    } finally {
      await teardownTestContext(ctx);
    }
  });

  /**
   * BUG REGRESSION: new task from instance A should appear in instance B's
   * open list view without requiring the project window to be closed and
   * reopened.
   *
   * FAILS with buggy code (same root cause as kanban — both use useProjectTasks).
   * PASSES after fix.
   */
  test('new task from instance A appears in open list view on instance B', async () => {
    test.setTimeout(180000);
    const testId = (Date.now() + 1).toString(); // +1 to avoid collision with parallel test
    const ctx = await setupTestContext(testId);

    try {
      // Open project window in instance 2
      const windowPromise = ctx.instance2.waitForEvent('window', { timeout: 15000 });
      await openProjectWindow(ctx.window2, ctx.projectId);
      const projectWindow = await windowPromise;
      await projectWindow.waitForLoadState('domcontentloaded');

      // Wait for sentinel in kanban view (confirms window loaded initial tasks)
      await expect(projectWindow.locator(`text=${ctx.sentinelTitle}`).first()).toBeVisible({
        timeout: 20000,
      });

      // Switch to list view
      const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
      await expect(viewToggle).toBeVisible({ timeout: 5000 });
      await viewToggle.click();

      // Wait for sentinel in list view (confirms list view loaded its tasks)
      await expect(projectWindow.locator(`text=${ctx.sentinelTitle}`).first()).toBeVisible({
        timeout: 10000,
      });
      console.log('[Sync UI Test] List view fully loaded (sentinel visible)');

      // Create a new task in instance 1 AFTER the list view is confirmed loaded
      const taskTitle = `List Sync Task ${Date.now()}`;
      await createTask(ctx.window1, ctx.projectId, taskTitle);
      console.log('[Sync UI Test] New task created in instance A:', taskTitle);

      // Assert the new task appears in instance B's list view WITHOUT
      // closing/reopening the project window.
      //
      // FAILS with buggy code.
      // PASSES after fix.
      await expect(projectWindow.locator(`text=${taskTitle}`).first()).toBeVisible({
        timeout: 30000,
      });

      console.log('[Sync UI Test] ✅ Task appeared in list view of instance B');
      await projectWindow.close();
    } finally {
      await teardownTestContext(ctx);
    }
  });
});
