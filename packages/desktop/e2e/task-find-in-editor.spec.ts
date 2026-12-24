/**
 * E2E tests for Find in Task Description (Cmd+F)
 *
 * Tests that the search panel (Cmd+F) works in task descriptions,
 * both in the main window and in project windows.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  // Wait for app to be ready
  await waitForEditorReady(page);
});

// ============================================================================
// Helper Functions
// ============================================================================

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

async function createNote(page: Page, sdId: string, title: string): Promise<string> {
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
async function selectTaskInMainWindow(page: Page, taskTitle: string): Promise<void> {
  // Ensure we're in "All" view
  const allButton = page.locator('button[value="all"]');
  if (await allButton.isVisible()) {
    await allButton.click();
  }

  // Click on the task
  const taskElement = page.locator(`text=${taskTitle}`).first();
  await expect(taskElement).toBeVisible({ timeout: 5000 });
  await taskElement.click();
}

/** Open a project window by clicking on the project in the sidebar. */
async function selectProject(
  page: Page,
  electronApp: ElectronApplication,
  projectName: string
): Promise<Page> {
  const projectItem = page.locator(`text=${projectName}`).first();
  await expect(projectItem).toBeVisible({ timeout: 5000 });
  await projectItem.click();

  const windows = electronApp.windows();
  const projectWindow = windows[windows.length - 1];
  await projectWindow.waitForLoadState('domcontentloaded');

  return projectWindow;
}

// ============================================================================
// Main Window Tests
// ============================================================================

test.describe('Find in Task Description - Main Window', () => {
  test('Cmd+F opens search panel when task is selected', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Find Test Project', 'find');
    await createTask(page, project.id, 'Task For Find Test');

    await selectTaskInMainWindow(page, 'Task For Find Test');

    // Press Cmd+F
    await page.keyboard.press('Meta+f');

    // Search panel should be visible in the right panel
    const rightPanel = page.locator('#right-panel');
    const searchInput = rightPanel.locator('input[placeholder="Find in note..."]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
  });

  test('search highlights matches in task description', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Highlight Test Project', 'high');
    await createTask(page, project.id, 'Task With Description');

    await selectTaskInMainWindow(page, 'Task With Description');

    // Type some text into the task description editor
    const rightPanel = page.locator('#right-panel');
    const editor = rightPanel.locator('.ProseMirror:not([aria-label="Add a comment"])');
    await editor.click();
    await page.keyboard.type('The quick brown fox jumps over the lazy dog');

    // Open search panel
    await page.keyboard.press('Meta+f');

    // Type search term
    const searchInput = rightPanel.locator('input[placeholder="Find in note..."]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
    await searchInput.fill('quick brown');

    // Check that a search result highlight exists
    const highlight = rightPanel.locator('.search-result-current');
    await expect(highlight).toBeVisible({ timeout: 5000 });
  });

  test('Escape closes the search panel', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Close Test Project', 'clos');
    await createTask(page, project.id, 'Task For Close Test');

    await selectTaskInMainWindow(page, 'Task For Close Test');

    // Open search panel
    await page.keyboard.press('Meta+f');

    const rightPanel = page.locator('#right-panel');
    const searchInput = rightPanel.locator('input[placeholder="Find in note..."]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });

    // Press Escape to close
    await page.keyboard.press('Escape');

    // Search panel should be gone
    await expect(searchInput).not.toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Project Window Tests
// ============================================================================

test.describe('Find in Task Description - Project Window', () => {
  test('Cmd+F opens search panel in project window task detail', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'PW Find Test Project', 'pwfn');
    await createTask(page, project.id, 'PW Task For Find');

    // Open the project window
    const projectWindow = await selectProject(page, electronApp, 'PW Find Test Project');

    // Click on the task in the project window to select it
    const taskInWindow = projectWindow.locator('text=PW Task For Find').first();
    await expect(taskInWindow).toBeVisible({ timeout: 5000 });
    await taskInWindow.click();

    // Verify task detail panel is showing (has a ProseMirror editor)
    await expect(
      projectWindow.locator('.ProseMirror:not([aria-label="Add a comment"])')
    ).toBeVisible({ timeout: 5000 });

    // Press Cmd+F in the project window
    await projectWindow.keyboard.press('Meta+f');

    // Search panel should be visible
    const searchInput = projectWindow.locator('input[placeholder="Find in note..."]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Regression Test
// ============================================================================

test.describe('Find in Editor - Regression', () => {
  test('Cmd+F still works for notes', async ({ page }) => {
    const sdId = await getSdId(page);
    await createNote(page, sdId, 'Note For Find Regression');

    // Click on the note to select it
    const noteElement = page.locator('text=Note For Find Regression').first();
    await expect(noteElement).toBeVisible({ timeout: 5000 });
    await noteElement.click();

    // Press Cmd+F
    await page.keyboard.press('Meta+f');

    // Search panel should be visible in the right panel
    const rightPanel = page.locator('#right-panel');
    const searchInput = rightPanel.locator('input[placeholder="Find in note..."]');
    await expect(searchInput).toBeVisible({ timeout: 5000 });
  });
});
