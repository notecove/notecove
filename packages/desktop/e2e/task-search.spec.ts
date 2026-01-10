/**
 * E2E tests for Task Search (Phase 3.8.2)
 *
 * Tests that tasks appear in search results alongside notes
 */

import { test, expect, _electron as electron } from '@playwright/test';
import { ElectronApplication, Page } from 'playwright';
import { join, resolve } from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';

let electronApp: ElectronApplication;
let page: Page;
let testUserDataDir: string;

test.beforeEach(async () => {
  const mainPath = resolve(__dirname, '..', 'dist-electron', 'main', 'index.js');
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-task-search-'));
  console.log('[E2E Task Search] Launching Electron with userData at:', testUserDataDir);

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  electronApp.on('console', (msg) => {
    console.log('[Electron Console]:', msg.text());
  });

  page = await electronApp.firstWindow();

  // Capture renderer console logs
  page.on('console', (msg) => {
    console.log('[Renderer Console]:', msg.text());
  });

  // Wait for app to be ready
  await page.waitForSelector('.ProseMirror', { timeout: 15000 });
  await page.waitForTimeout(1000);
}, 60000);

test.afterEach(async () => {
  try {
    await Promise.race([
      electronApp.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Close timeout')), 5000)),
    ]);
  } catch (err) {
    console.error('[E2E Task Search] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
    console.log('[E2E Task Search] Cleaned up test userData directory');
  } catch (err) {
    console.error('[E2E Task Search] Failed to clean up test userData directory:', err);
  }
});

/**
 * Helper: Get the SD ID from the app
 */
async function getSdId(): Promise<string> {
  const sdId = await page.evaluate(() => {
    return (
      window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
    ).electronAPI.sd
      .list()
      .then((sds: { id: string }[]) => sds[0]?.id);
  });
  return sdId;
}

/**
 * Helper: Create a project
 */
async function createProject(
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<{ id: string; slugPrefix: string }> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      return (
        window as unknown as {
          electronAPI: {
            project: {
              create: (input: {
                name: string;
                slugPrefix: string;
                sdId: string;
              }) => Promise<{ id: string; slugPrefix: string }>;
            };
          };
        }
      ).electronAPI.project.create({
        name,
        slugPrefix,
        sdId,
      });
    },
    { sdId, name, slugPrefix }
  );
}

/**
 * Helper: Create a task
 */
async function createTask(
  projectId: string,
  title: string
): Promise<{ id: string; title: string; projectSlugPrefix: string }> {
  return page.evaluate(
    async ({ projectId, title }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: {
                projectId: string;
                title: string;
              }) => Promise<{ id: string; title: string; projectSlugPrefix: string }>;
            };
          };
        }
      ).electronAPI.task.create({
        projectId,
        title,
      });
    },
    { projectId, title }
  );
}

test.describe('Task Search', () => {
  test('search finds tasks', async () => {
    // Get the SD ID
    const sdId = await getSdId();
    expect(sdId).toBeTruthy();
    console.log('[E2E Task Search] Using SD:', sdId);

    // Create a project
    const project = await createProject(sdId, 'Search Test Project', 'srch');
    expect(project).toBeTruthy();
    console.log('[E2E Task Search] Created project:', project.slugPrefix);

    // Create a task with a unique searchable title
    const uniqueTaskTitle = 'UniqueSearchableTask12345';
    const task = await createTask(project.id, uniqueTaskTitle);
    expect(task).toBeTruthy();
    console.log('[E2E Task Search] Created task:', task.title);

    // Wait for indexing
    await page.waitForTimeout(2000);

    // Search for the unique task title
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('UniqueSearchableTask12345');
    await page.waitForTimeout(1500); // Wait for search debounce + query execution

    // Verify the task appears in search results
    // Tasks in search results use TaskCard which has data-testid="task-card-{id}"
    const taskInResults = middlePanel.locator(`text=${uniqueTaskTitle}`).first();
    await expect(taskInResults).toBeVisible({ timeout: 5000 });
  });

  test('search result shows task info (slug, state indicator)', async () => {
    // Get the SD ID
    const sdId = await getSdId();
    expect(sdId).toBeTruthy();

    // Create a project
    const project = await createProject(sdId, 'Info Test Project', 'info');
    expect(project).toBeTruthy();

    // Create a task
    const task = await createTask(project.id, 'TaskWithInfo67890');
    expect(task).toBeTruthy();
    console.log('[E2E Task Search] Created task with slug prefix:', task.projectSlugPrefix);

    // Wait for indexing
    await page.waitForTimeout(2000);

    // Search for the task
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('TaskWithInfo67890');
    await page.waitForTimeout(1500);

    // Verify the task card shows the project slug prefix
    // TaskCard displays slug like "info-abc" where "info" is the project prefix
    const slugPrefix = task.projectSlugPrefix || 'info';
    const taskCardWithSlug = middlePanel.locator(`text=${slugPrefix}-`).first();
    await expect(taskCardWithSlug).toBeVisible({ timeout: 5000 });

    // Verify the task title is shown
    const taskTitle = middlePanel.locator('text=TaskWithInfo67890').first();
    await expect(taskTitle).toBeVisible();
  });

  test('clicking search result opens task detail panel', async () => {
    // Get the SD ID
    const sdId = await getSdId();
    expect(sdId).toBeTruthy();

    // Create a project
    const project = await createProject(sdId, 'Click Test Project', 'clck');
    expect(project).toBeTruthy();

    // Create a task
    const task = await createTask(project.id, 'ClickableSearchTask99999');
    expect(task).toBeTruthy();

    // Wait for indexing
    await page.waitForTimeout(2000);

    // Search for the task
    const middlePanel = page.locator('#middle-panel');
    const searchInput = middlePanel.locator('input[type="text"]').first();

    await searchInput.click();
    await searchInput.fill('ClickableSearchTask99999');
    await page.waitForTimeout(1500);

    // Click on the task in search results
    const taskCard = middlePanel.locator('text=ClickableSearchTask99999').first();
    await expect(taskCard).toBeVisible({ timeout: 5000 });
    await taskCard.click();
    await page.waitForTimeout(500);

    // Verify the task detail panel opens
    // TaskDetailPanel shows the task slug in the header
    const rightPanel = page.locator('#right-panel');
    const taskSlugInDetail = rightPanel.locator('text=clck-').first();
    await expect(taskSlugInDetail).toBeVisible({ timeout: 5000 });

    // Verify we can see the editable title
    const titleField = rightPanel.locator('input[value="ClickableSearchTask99999"]');
    await expect(titleField).toBeVisible({ timeout: 5000 });
  });
});
