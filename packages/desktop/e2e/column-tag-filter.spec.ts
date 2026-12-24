/**
 * E2E test for filtering a custom board column on hashtags: the column filter editor in the
 * board settings dialog offers the available tags, and the saved column shows only tasks that
 * carry the selected tag.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { scanPage, formatViolations } from './utils/axe-scan';

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page, { timeout: 15000 });
});

// ---------------------------------------------------------------------------
// Helpers (same pattern as project-adhoc-filter.spec.ts)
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

/** Give a task a hashtag by typing it into the task editor, and wait until the tag is indexed. */
async function tagTask(projectWindow: Page, taskId: string, tag: string): Promise<void> {
  await projectWindow.locator(`[data-testid="task-card-${taskId}"]`).click();
  const editor = projectWindow.locator(
    '[data-testid="task-detail-panel"] .ProseMirror:not([aria-label="Add a comment"])'
  );
  await expect(editor).toBeVisible({ timeout: 10000 });
  await editor.click();
  await projectWindow.keyboard.type(`Needs attention #${tag} `);
  await expect
    .poll(
      () =>
        projectWindow.evaluate(async () => {
          const api = (
            window as unknown as {
              electronAPI: { tag: { getAll: () => Promise<{ name: string }[]> } };
            }
          ).electronAPI;
          return (await api.tag.getAll()).map((t) => t.name);
        }),
      { timeout: 15000 }
    )
    .toContain(tag);
}

/** Open board settings, switch to a custom board and add a column (its filter editor opens). */
async function addCustomColumn(projectWindow: Page) {
  await projectWindow.locator('[aria-label="Board settings"]').click();
  const dialog = projectWindow.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 5000 });
  await dialog.locator('button', { hasText: 'Custom' }).click();
  await dialog.locator('button', { hasText: 'Add Column' }).click();
  return dialog;
}

test.describe('Custom column tag filter', () => {
  test('a custom column filtered on a hashtag shows only tasks with that tag', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Column Tags', 'CTG');
    const tagged = await createTask(page, project.id, 'Tagged Item');
    const plain = await createTask(page, project.id, 'Plain Item');
    const projectWindow = await selectProject(page, electronApp, 'Column Tags');
    await expect(projectWindow.locator('[data-testid^="task-card-"]')).toHaveCount(2, {
      timeout: 8000,
    });
    await tagTask(projectWindow, tagged.id, 'urgent');

    const dialog = await addCustomColumn(projectWindow);
    // Search narrows the chips, then one click includes the tag
    await dialog.getByRole('textbox', { name: 'Search tags' }).last().fill('urg');
    await dialog.getByRole('button', { name: '#urgent, not selected' }).last().click();
    await expect(dialog.getByRole('button', { name: '#urgent, included' })).toBeVisible();

    const violations = await scanPage(projectWindow, { include: '[role="dialog"]' });
    expect(violations, formatViolations(violations)).toEqual([]);

    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).toBeHidden({ timeout: 5000 });

    // The filtered column holds only the tagged task
    const column = projectWindow.locator('[data-testid^="kanban-column-"]').last();
    await expect(column.locator(`[data-testid="task-card-${tagged.id}"]`)).toBeVisible({
      timeout: 8000,
    });
    await expect(column.locator(`[data-testid="task-card-${plain.id}"]`)).toHaveCount(0);
  });

  test('a custom column can exclude a hashtag', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Column Excl', 'CEX');
    const tagged = await createTask(page, project.id, 'Tagged Item');
    const plain = await createTask(page, project.id, 'Plain Item');
    const projectWindow = await selectProject(page, electronApp, 'Column Excl');
    await expect(projectWindow.locator('[data-testid^="task-card-"]')).toHaveCount(2, {
      timeout: 8000,
    });
    await tagTask(projectWindow, tagged.id, 'urgent');

    const dialog = await addCustomColumn(projectWindow);
    // Two clicks: neutral -> included -> excluded
    await dialog.getByRole('button', { name: '#urgent, not selected' }).last().click();
    await dialog.getByRole('button', { name: '#urgent, included' }).last().click();
    await expect(dialog.getByRole('button', { name: '#urgent, excluded' })).toBeVisible();

    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).toBeHidden({ timeout: 5000 });

    const column = projectWindow.locator('[data-testid^="kanban-column-"]').last();
    await expect(column.locator(`[data-testid="task-card-${plain.id}"]`)).toBeVisible({
      timeout: 8000,
    });
    await expect(column.locator(`[data-testid="task-card-${tagged.id}"]`)).toHaveCount(0);
  });
});
