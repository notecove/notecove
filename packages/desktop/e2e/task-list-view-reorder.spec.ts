/**
 * E2E Tests: Task List View Reordering
 *
 * Tests drag-and-drop reordering of tasks in list view
 */

import { test, expect, type Page } from '@playwright/test';
import { ElectronApplication, _electron as electron } from 'playwright';
import * as path from 'path';
import * as fs from 'fs/promises';
import * as os from 'os';

// Helper functions
async function getSdId(page: Page): Promise<string> {
  return page.evaluate(() => {
    return (
      window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
    ).electronAPI.sd
      .list()
      .then((sds: { id: string }[]) => sds[0]?.id);
  });
}

async function createProject(
  page: Page,
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<{ id: string; slugPrefix: string }> {
  return page.evaluate(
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
      const defaultFolderId = workFolder?.id;
      return api.electronAPI.project.create({
        name,
        slugPrefix,
        sdId,
        defaultFolderId,
      });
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

async function selectProject(
  page: Page,
  electronApp: ElectronApplication,
  projectName: string
): Promise<Page> {
  // Click on the project in the sidebar Projects section
  const projectItem = page.locator(`text=${projectName}`).first();
  await expect(projectItem).toBeVisible({ timeout: 5000 });

  // Track existing windows so we can identify the NEW one
  const existingWindows = new Set(electronApp.windows());

  // Set up the window event listener BEFORE clicking, so we don't miss it
  const windowPromise = electronApp.waitForEvent('window', {
    timeout: 15000,
    predicate: (newPage: Page) => !existingWindows.has(newPage),
  });

  await projectItem.click();

  // Wait for the new project window to open
  const projectWindow = await windowPromise;
  await projectWindow.waitForLoadState('domcontentloaded');

  return projectWindow;
}

test.describe.serial('Task List View Reordering', () => {
  test.setTimeout(300000); // 5 minutes

  let electronApp: ElectronApplication;
  let page: Page;
  let testTempDir: string;

  test.beforeEach(async () => {
    const testId = Date.now().toString();

    // Create test temp directory
    testTempDir = await fs.mkdtemp(path.join(os.tmpdir(), `notecove-list-view-${testId}-`));

    const mainPath = path.resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');

    // Launch Electron app
    electronApp = await electron.launch({
      args: [mainPath, `--user-data-dir=${testTempDir}`],
      env: {
        ...process.env,
        NODE_ENV: 'test',
      },
      timeout: 60000,
    });

    // Get the first window
    page = await electronApp.firstWindow({ timeout: 60000 });
    await page.waitForLoadState('domcontentloaded');

    // Wait for app to be ready
    await page.waitForSelector('.ProseMirror', { timeout: 30000 });
    await page.waitForTimeout(1000);
  }, 120000);

  test.afterEach(async () => {
    try {
      await Promise.race([
        electronApp?.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 10000)),
      ]);
    } catch (err) {
      console.error('[Task List View Reorder] Failed to close app:', err);
    }

    try {
      await fs.rm(testTempDir, { recursive: true, force: true });
    } catch (err) {
      console.error('[Task List View Reorder] Cleanup failed:', err);
    }
  });
  test('should reorder tasks using arrow controls', async () => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test List Reorder', 'tlr');

    // Create 5 test tasks
    console.log('[List Reorder Test] Creating tasks');
    await createTask(page, project.id, 'Task 1');
    await createTask(page, project.id, 'Task 2');
    await createTask(page, project.id, 'Task 3');
    await createTask(page, project.id, 'Task 4');
    await createTask(page, project.id, 'Task 5');

    // Wait for tasks to sync
    await page.waitForTimeout(5000);

    // Open project window
    const projectWindow = await selectProject(page, electronApp, 'Test List Reorder');
    await projectWindow.waitForTimeout(3000);

    // Switch to list view and wait for it to load
    const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
    await expect(viewToggle).toBeVisible({ timeout: 5000 });
    await viewToggle.click();
    await projectWindow.waitForTimeout(2000);

    // Wait for all 5 tasks to appear
    await expect(projectWindow.locator('[data-testid="task-card"]')).toHaveCount(5, {
      timeout: 15000,
    });
    await projectWindow.waitForTimeout(1000);

    console.log('[List Reorder Test] All 5 tasks loaded');

    // Get the first task card and verify it contains "Task 1"
    const firstTaskCard = projectWindow.locator('[data-testid="task-card"]').first();
    await expect(firstTaskCard).toContainText('Task 1', { timeout: 5000 });

    // Click on first task and move it down
    await firstTaskCard.click();
    await projectWindow.waitForTimeout(500);

    // Find and click move down button (buttons are siblings of the card, inside the parent wrapper)
    const moveDownButton = firstTaskCard.locator('..').locator('[aria-label="Move task down"]');
    await expect(moveDownButton).toBeVisible({ timeout: 5000 });
    console.log('[List Reorder Test] Clicking move down button');
    await moveDownButton.click();
    await projectWindow.waitForTimeout(3000);

    // Verify task moved down - the second card should now contain "Task 1"
    const secondTaskCard = projectWindow.locator('[data-testid="task-card"]').nth(1);
    await expect(secondTaskCard).toContainText('Task 1', { timeout: 5000 });
    console.log('[List Reorder Test] ✅ Task 1 moved to second position');
  });

  test('should move task up using arrow controls', async () => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Arrow Up', 'tau');

    // Create 3 test tasks
    console.log('[Arrow Up Test] Creating tasks');
    await createTask(page, project.id, 'Task Alpha');
    await createTask(page, project.id, 'Task Beta');
    await createTask(page, project.id, 'Task Gamma');

    // Wait for tasks to sync
    await page.waitForTimeout(5000);

    // Open project window
    const projectWindow = await selectProject(page, electronApp, 'Test Arrow Up');
    await projectWindow.waitForTimeout(3000);

    // Switch to list view and wait for it to load
    const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
    await expect(viewToggle).toBeVisible({ timeout: 5000 });
    await viewToggle.click();
    await projectWindow.waitForTimeout(2000);

    // Wait for all 3 tasks to appear
    await expect(projectWindow.locator('[data-testid="task-card"]')).toHaveCount(3, {
      timeout: 15000,
    });
    await projectWindow.waitForTimeout(1000);

    console.log('[Arrow Up Test] All 3 tasks loaded');

    // Get the second task card and verify it contains "Task Beta"
    const secondTaskCard = projectWindow.locator('[data-testid="task-card"]').nth(1);
    await expect(secondTaskCard).toContainText('Task Beta', { timeout: 5000 });

    // Click on second task and move it up
    await secondTaskCard.click();
    await projectWindow.waitForTimeout(500);

    // Find and click move up button (buttons are siblings of the card, inside the parent wrapper)
    const moveUpButton = secondTaskCard.locator('..').locator('[aria-label="Move task up"]');
    await expect(moveUpButton).toBeVisible({ timeout: 5000 });
    console.log('[Arrow Up Test] Clicking move up button');
    await moveUpButton.click();
    await projectWindow.waitForTimeout(3000);

    // Verify task moved up - the first card should now contain "Task Beta"
    const firstTaskCard = projectWindow.locator('[data-testid="task-card"]').first();
    await expect(firstTaskCard).toContainText('Task Beta', { timeout: 5000 });
    console.log('[Arrow Up Test] ✅ Task Beta moved to first position');
  });
});
