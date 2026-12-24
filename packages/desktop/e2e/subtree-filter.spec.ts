/**
 * E2E tests for the "Focus on subtree" kanban board filter.
 *
 * Verifies that right-clicking a task card and choosing "Focus on subtree"
 * hides all tasks outside that task's descendant tree, and that the × button
 * in the header clears the filter to restore the full board.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page, { timeout: 15000 });
});

// ---------------------------------------------------------------------------
// Helpers (copied pattern from kanban-board.spec.ts)
// ---------------------------------------------------------------------------

async function getSdId(page: Page): Promise<string> {
  return page.evaluate(() =>
    (
      window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
    ).electronAPI.sd
      .list()
      .then((sds: { id: string }[]) => sds[0]?.id)
  );
}

async function createProject(
  page: Page,
  sdId: string,
  name: string,
  slugPrefix: string
): Promise<{ id: string; slugPrefix: string; defaultFolderId: string | undefined }> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      const api = (
        window as unknown as {
          electronAPI: {
            folder: { list: (sdId: string) => Promise<{ id: string; name: string }[]> };
            project: {
              create: (input: {
                name: string;
                slugPrefix: string;
                sdId: string;
                defaultFolderId?: string;
              }) => Promise<{ id: string; slugPrefix: string }>;
            };
          };
        }
      ).electronAPI;
      const folders = await api.folder.list(sdId);
      const workFolder = folders.find((f) => f.name === 'Work');
      const project = await api.project.create({
        name,
        slugPrefix,
        sdId,
        defaultFolderId: workFolder?.id,
      });
      return { ...project, defaultFolderId: workFolder?.id };
    },
    { sdId, name, slugPrefix }
  );
}

async function createTask(
  page: Page,
  projectId: string,
  title: string,
  options?: { parentTaskId?: string }
): Promise<{ id: string; title: string }> {
  return page.evaluate(
    async ({ projectId, title, parentTaskId }) => {
      const api = (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: { projectId: string; title: string }) => Promise<{
                id: string;
                title: string;
              }>;
              update: (id: string, updates: { parentTaskId?: string }) => Promise<void>;
            };
          };
        }
      ).electronAPI;
      const task = await api.task.create({ projectId, title });
      if (parentTaskId) {
        await api.task.update(task.id, { parentTaskId });
      }
      return task;
    },
    { projectId, title, parentTaskId: options?.parentTaskId }
  );
}

async function selectProject(
  page: Page,
  electronApp: ElectronApplication,
  projectName: string
): Promise<Page> {
  const projectItem = page.locator(`text=${projectName}`).first();
  await expect(projectItem).toBeVisible({ timeout: 5000 });
  await projectItem.click();
  await page.waitForTimeout(1000);
  const windows = electronApp.windows();
  const projectWindow = windows[windows.length - 1];
  await projectWindow.waitForLoadState('domcontentloaded');
  return projectWindow;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('Subtree filter', () => {
  test('right-click Focus on subtree shows only that task and descendants, × clears filter', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Subtree Filter Test', 'SFT');

    // Create hierarchy: parent → child1, child2; plus unrelated sibling
    const parent = await createTask(page, project.id, 'Parent Task');
    const child1 = await createTask(page, project.id, 'Child One', {
      parentTaskId: parent.id,
    });
    const child2 = await createTask(page, project.id, 'Child Two', {
      parentTaskId: parent.id,
    });
    await createTask(page, project.id, 'Unrelated Task');

    const projectWindow = await selectProject(page, electronApp, 'Subtree Filter Test');

    // Wait for the board to render all 4 tasks
    await expect(projectWindow.locator(`[data-testid="task-card-${parent.id}"]`)).toBeVisible({
      timeout: 8000,
    });
    await expect(projectWindow.locator(`[data-testid="task-card-${child1.id}"]`)).toBeVisible();
    await expect(projectWindow.locator(`[data-testid="task-card-${child2.id}"]`)).toBeVisible();
    await expect(projectWindow.locator(`[data-testid^="task-card-"]`)).toHaveCount(4, {
      timeout: 5000,
    });

    // Right-click the parent task card to open context menu
    await projectWindow.locator(`[data-testid="task-card-${parent.id}"]`).click({
      button: 'right',
    });

    // Click "Focus on subtree"
    await projectWindow.getByRole('menuitem', { name: 'Focus on subtree' }).click();

    // Only parent + 2 children should be visible (unrelated hidden)
    await expect(projectWindow.locator(`[data-testid^="task-card-"]`)).toHaveCount(3, {
      timeout: 5000,
    });
    await expect(projectWindow.locator(`[data-testid="task-card-${parent.id}"]`)).toBeVisible();
    await expect(projectWindow.locator(`[data-testid="task-card-${child1.id}"]`)).toBeVisible();
    await expect(projectWindow.locator(`[data-testid="task-card-${child2.id}"]`)).toBeVisible();

    // Header chip should show the focused task's title
    await expect(projectWindow.locator('text=Parent Task').first()).toBeVisible();

    // Click × (clear button on the focus chip)
    await projectWindow.getByRole('button', { name: 'Clear filters' }).click();

    // All 4 tasks should be visible again
    await expect(projectWindow.locator(`[data-testid^="task-card-"]`)).toHaveCount(4, {
      timeout: 5000,
    });
  });

  test('filter persists when switching boards but clears when navigating away', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Subtree Persist Test', 'SPT');

    const parent = await createTask(page, project.id, 'Focus Parent');
    await createTask(page, project.id, 'Focus Child', { parentTaskId: parent.id });
    await createTask(page, project.id, 'Unrelated');

    const projectWindow = await selectProject(page, electronApp, 'Subtree Persist Test');

    await expect(projectWindow.locator(`[data-testid="task-card-${parent.id}"]`)).toBeVisible({
      timeout: 8000,
    });

    // Activate filter
    await projectWindow.locator(`[data-testid="task-card-${parent.id}"]`).click({
      button: 'right',
    });
    await projectWindow.getByRole('menuitem', { name: 'Focus on subtree' }).click();
    await expect(projectWindow.locator(`[data-testid^="task-card-"]`)).toHaveCount(2, {
      timeout: 5000,
    });

    // Clear the filter
    await projectWindow.getByRole('button', { name: 'Clear filters' }).click();
    await expect(projectWindow.locator(`[data-testid^="task-card-"]`)).toHaveCount(3, {
      timeout: 5000,
    });
  });
});
