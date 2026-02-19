/**
 * E2E tests for Find in Task Description (Cmd+F)
 *
 * Tests that the search panel (Cmd+F) works in task descriptions,
 * both in the main window and in project windows.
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
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-task-find-'));
  console.log('[E2E Task Find] Launching Electron with userData at:', testUserDataDir);

  electronApp = await electron.launch({
    args: [mainPath, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
    },
    timeout: 60000,
  });

  page = await electronApp.firstWindow();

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
    console.error('[E2E Task Find] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E Task Find] Failed to clean up:', err);
  }
});

// ============================================================================
// Helper Functions
// ============================================================================

async function getSdId(): Promise<string> {
  return page.evaluate(() => {
    return (
      window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
    ).electronAPI.sd
      .list()
      .then((sds: { id: string }[]) => sds[0]?.id);
  });
}

async function createProject(
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<{ id: string; slugPrefix: string; defaultFolderId: string | undefined }> {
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
      const project = await api.electronAPI.project.create({
        name,
        slugPrefix,
        sdId,
        defaultFolderId,
      });
      return { ...project, defaultFolderId };
    },
    { sdId, name, slugPrefix }
  );
}

async function createTask(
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

async function createNote(sdId: string, title: string): Promise<string> {
  return page.evaluate(
    async ({ sdId, title }) => {
      const api = window as unknown as {
        electronAPI: {
          note: {
            create: (sdId: string, folderId: string, title: string) => Promise<string>;
            updateTitle: (noteId: string, title: string, contentText?: string) => Promise<void>;
          };
        };
      };
      const noteId = await api.electronAPI.note.create(sdId, '', title);
      await api.electronAPI.note.updateTitle(noteId, title, title);
      return noteId;
    },
    { sdId, title }
  );
}

/** Select a task in the main window by clicking on it in the middle panel. */
async function selectTaskInMainWindow(taskTitle: string): Promise<void> {
  // Ensure we're in "All" view
  const allButton = page.locator('button[value="all"]');
  if (await allButton.isVisible()) {
    await allButton.click();
    await page.waitForTimeout(500);
  }

  // Click on the task
  await page.locator(`text=${taskTitle}`).first().click();
  await page.waitForTimeout(500);
}

/** Open a project window by clicking on the project in the sidebar. */
async function selectProject(projectName: string): Promise<Page> {
  const projectItem = page.locator(`text=${projectName}`).first();
  await expect(projectItem).toBeVisible({ timeout: 5000 });
  await projectItem.click();
  await page.waitForTimeout(1000);

  const windows = electronApp.windows();
  const projectWindow = windows[windows.length - 1];
  await projectWindow.waitForLoadState('domcontentloaded');

  return projectWindow;
}

// ============================================================================
// Main Window Tests
// ============================================================================

test.describe('Find in Task Description - Main Window', () => {
  test('Cmd+F opens search panel when task is selected', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Find Test Project', 'find');
    await createTask(project.id, 'Task For Find Test');

    await page.waitForTimeout(1000);
    await selectTaskInMainWindow('Task For Find Test');

    // Press Cmd+F
    await page.keyboard.press('Meta+f');
    await page.waitForTimeout(500);

    // Search panel should be visible in the right panel
    const rightPanel = page.locator('#right-panel');
    const searchInput = rightPanel.locator('input[placeholder="Find in note..."]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
  });

  test('search highlights matches in task description', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Highlight Test Project', 'high');
    await createTask(project.id, 'Task With Description');

    await page.waitForTimeout(1000);
    await selectTaskInMainWindow('Task With Description');

    // Type some text into the task description editor
    const rightPanel = page.locator('#right-panel');
    const editor = rightPanel.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('The quick brown fox jumps over the lazy dog');
    await page.waitForTimeout(500);

    // Open search panel
    await page.keyboard.press('Meta+f');
    await page.waitForTimeout(500);

    // Type search term
    const searchInput = rightPanel.locator('input[placeholder="Find in note..."]');
    await searchInput.fill('quick brown');
    await page.waitForTimeout(500);

    // Check that a search result highlight exists
    const highlight = rightPanel.locator('.search-result-current');
    await expect(highlight).toBeVisible({ timeout: 5000 });
  });

  test('Escape closes the search panel', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Close Test Project', 'clos');
    await createTask(project.id, 'Task For Close Test');

    await page.waitForTimeout(1000);
    await selectTaskInMainWindow('Task For Close Test');

    // Open search panel
    await page.keyboard.press('Meta+f');
    await page.waitForTimeout(500);

    const rightPanel = page.locator('#right-panel');
    const searchInput = rightPanel.locator('input[placeholder="Find in note..."]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // Press Escape to close
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    // Search panel should be gone
    await expect(searchInput).not.toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Project Window Tests
// ============================================================================

test.describe('Find in Task Description - Project Window', () => {
  test('Cmd+F opens search panel in project window task detail', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'PW Find Test Project', 'pwfn');
    await createTask(project.id, 'PW Task For Find');

    await page.waitForTimeout(1000);

    // Open the project window
    const projectWindow = await selectProject('PW Find Test Project');
    await projectWindow.waitForTimeout(2000);

    // Click on the task in the project window to select it
    const taskInWindow = projectWindow.locator('text=PW Task For Find').first();
    await expect(taskInWindow).toBeVisible({ timeout: 5000 });
    await taskInWindow.click();
    await projectWindow.waitForTimeout(500);

    // Verify task detail panel is showing (has a ProseMirror editor)
    await expect(projectWindow.locator('.ProseMirror')).toBeVisible({ timeout: 5000 });

    // Press Cmd+F in the project window
    await projectWindow.keyboard.press('Meta+f');
    await projectWindow.waitForTimeout(500);

    // Search panel should be visible
    const searchInput = projectWindow.locator('input[placeholder="Find in note..."]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Regression Test
// ============================================================================

test.describe('Find in Editor - Regression', () => {
  test('Cmd+F still works for notes', async () => {
    const sdId = await getSdId();
    await createNote(sdId, 'Note For Find Regression');

    await page.waitForTimeout(1000);

    // Click on the note to select it
    await page.locator('text=Note For Find Regression').first().click();
    await page.waitForTimeout(500);

    // Press Cmd+F
    await page.keyboard.press('Meta+f');
    await page.waitForTimeout(500);

    // Search panel should be visible in the right panel
    const rightPanel = page.locator('#right-panel');
    const searchInput = rightPanel.locator('input[placeholder="Find in note..."]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
  });
});
