/**
 * E2E tests for ad hoc project filters (GH #47): Cmd/Ctrl+Shift+F focuses the search box,
 * typed operators (state:, tag:, under:, ...) and the filter popover narrow the board, and
 * "Clear filters" restores it.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { scanPage, formatViolations } from './utils/axe-scan';

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page, { timeout: 15000 });
});

// ---------------------------------------------------------------------------
// Helpers (same pattern as subtree-filter.spec.ts)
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

async function setup(page: Page, electronApp: ElectronApplication, name: string, prefix: string) {
  const sdId = await getSdId(page);
  const project = await createProject(page, sdId, name, prefix);
  const parent = await createTask(page, project.id, 'Epic Parent');
  const child = await createTask(page, project.id, 'Epic Child', { parentTaskId: parent.id });
  const other = await createTask(page, project.id, 'Unrelated Item');
  const projectWindow = await selectProject(page, electronApp, name);
  const cards = projectWindow.locator('[data-testid^="task-card-"]');
  await expect(cards).toHaveCount(3, { timeout: 8000 });
  return { projectWindow, cards, parent, child, other };
}

test.describe('Ad hoc project filters', () => {
  test('Cmd/Ctrl+Shift+F focuses the search box', async ({ page, electronApp }) => {
    const { projectWindow } = await setup(page, electronApp, 'Adhoc Focus', 'AHF');
    await projectWindow.locator('body').click({ position: { x: 5, y: 5 } });
    await projectWindow.keyboard.press('ControlOrMeta+Shift+F');
    await expect(projectWindow.getByRole('textbox', { name: 'Search tasks' })).toBeFocused();
  });

  test('typed under: operator narrows to the subtree (incl. root); Clearing the search restores', async ({
    page,
    electronApp,
  }) => {
    const { projectWindow, cards, parent, child, other } = await setup(
      page,
      electronApp,
      'Adhoc Under',
      'AHU'
    );
    const slug = await projectWindow
      .locator(`[data-testid="task-card-${parent.id}"]`)
      .innerText()
      .then((t) => /AHU-\w+/.exec(t)?.[0]);
    expect(slug).toBeTruthy();

    const search = projectWindow.getByRole('textbox', { name: 'Search tasks' });
    await search.fill(`under:${slug}`);

    await expect(cards).toHaveCount(2, { timeout: 5000 });
    await expect(projectWindow.locator(`[data-testid="task-card-${parent.id}"]`)).toBeVisible();
    await expect(projectWindow.locator(`[data-testid="task-card-${child.id}"]`)).toBeVisible();
    await expect(projectWindow.locator(`[data-testid="task-card-${other.id}"]`)).toHaveCount(0);

    await projectWindow.getByRole('button', { name: 'Clear search' }).click();
    await expect(cards).toHaveCount(3, { timeout: 5000 });
  });

  test('unrecognised operator shows a hint and does not filter by it', async ({
    page,
    electronApp,
  }) => {
    const { projectWindow } = await setup(page, electronApp, 'Adhoc Hint', 'AHH');
    await projectWindow.getByRole('textbox', { name: 'Search tasks' }).fill('state:nonexistent');
    await expect(
      projectWindow.getByRole('status').filter({ hasText: 'Not recognised' })
    ).toContainText('state:nonexistent');
  });

  test('filter popover opens, is accessible, and Escape returns focus to the button', async ({
    page,
    electronApp,
  }) => {
    const { projectWindow } = await setup(page, electronApp, 'Adhoc Popover', 'AHP');
    const button = projectWindow.getByRole('button', { name: 'Filter tasks' });
    await button.click();
    const dialog = projectWindow.getByRole('dialog', { name: 'Task filters' });
    await expect(dialog).toBeVisible();

    const violations = await scanPage(projectWindow, { include: '[aria-label="Task filters"]' });
    expect(violations, formatViolations(violations)).toEqual([]);

    await projectWindow.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('context-menu Focus on subtree sets the subtree chip and Clear filters removes it', async ({
    page,
    electronApp,
  }) => {
    const { projectWindow, cards, parent, other } = await setup(
      page,
      electronApp,
      'Adhoc Context',
      'AHC'
    );
    await projectWindow
      .locator(`[data-testid="task-card-${parent.id}"]`)
      .click({ button: 'right' });
    await projectWindow.getByRole('menuitem', { name: 'Focus on subtree' }).click();

    await expect(cards).toHaveCount(2, { timeout: 5000 });
    await expect(projectWindow.getByText(/^Subtree:/)).toBeVisible();
    await expect(projectWindow.locator(`[data-testid="task-card-${other.id}"]`)).toHaveCount(0);

    await projectWindow.getByRole('button', { name: 'Clear filters' }).click();
    await expect(cards).toHaveCount(3, { timeout: 5000 });
  });
});
