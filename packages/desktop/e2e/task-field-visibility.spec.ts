/**
 * E2E Tests: Configurable Task Fields
 *
 * Verifies that toggling a field off in Project Settings → Task Fields
 * causes it to disappear from the task list view.
 *
 * This test drives both Phase 3 (settings UI) and Phase 4 (TaskListCard rendering).
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page, { timeout: 15000 });
});

// ============================================================================
// Helpers
// ============================================================================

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
): Promise<{ id: string; slugPrefix: string }> {
  return page.evaluate(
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
            }) => Promise<{ id: string; slugPrefix: string }>;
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

async function createTask(page: Page, projectId: string, title: string): Promise<string> {
  return page.evaluate(
    async ({ projectId, title }) =>
      (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: { projectId: string; title: string }) => Promise<{ id: string }>;
            };
          };
        }
      ).electronAPI.task
        .create({ projectId, title })
        .then((t: { id: string }) => t.id),
    { projectId, title }
  );
}

async function openProjectWindow(
  page: Page,
  electronApp: ElectronApplication,
  projectName: string
): Promise<Page> {
  const projectItem = page.locator(`text=${projectName}`).first();
  await expect(projectItem).toBeVisible({ timeout: 5000 });

  const existingWindows = new Set(electronApp.windows());
  const windowPromise = electronApp.waitForEvent('window', {
    timeout: 15000,
    predicate: (w: Page) => !existingWindows.has(w),
  });

  await projectItem.click();
  const projectWindow = await windowPromise;
  // Wait for React to mount — domcontentloaded fires before React renders
  await projectWindow.getByRole('button', { name: 'New Task' }).waitFor({ timeout: 15000 });
  return projectWindow;
}

async function switchToListView(projectWindow: Page): Promise<void> {
  const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
  await expect(viewToggle).toBeVisible({ timeout: 5000 });
  await viewToggle.click();
  // Wait for list view to take effect
  await expect(projectWindow.locator('[data-testid="task-card"]').first()).toBeVisible({
    timeout: 10000,
  });
}

async function openProjectSettings(page: Page, projectName: string): Promise<void> {
  const projectsSection = page.locator('[data-testid="projects-section"]');
  await expect(projectsSection).toBeVisible({ timeout: 5000 });
  const projectRow = projectsSection.locator('[role="button"]', { hasText: projectName });
  await expect(projectRow).toBeVisible({ timeout: 5000 });
  await projectRow.locator('[aria-label="Project options"]').click();
  await expect(page.locator('[role="menu"]')).toBeVisible({ timeout: 5000 });
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await expect(page.locator('[role="dialog"]')).toBeVisible({ timeout: 5000 });
}

// ============================================================================
// Tests
// ============================================================================

test.describe.serial('Configurable Task Fields', () => {
  test.setTimeout(120000);

  test('toggling priority off in project settings hides it in task list view', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Field Visibility Test', 'fvt');
    await createTask(page, project.id, 'Sample Task');

    // Open project window and switch to list view
    const projectWindow = await openProjectWindow(page, electronApp, 'Field Visibility Test');
    await switchToListView(projectWindow);

    // Wait for the task card to appear
    await expect(projectWindow.locator('[data-testid="task-card"]')).toHaveCount(1, {
      timeout: 15000,
    });

    // Verify priority is visible by default (aria-role img with name matching "Priority N of 5")
    await expect(projectWindow.locator('[role="img"][aria-label*="Priority"]')).toBeVisible({
      timeout: 5000,
    });

    // Open project settings from the main window sidebar
    await openProjectSettings(page, 'Field Visibility Test');

    // Scroll the dialog to find the Task Fields section
    const dialog = page.locator('[role="dialog"]').last();
    const taskFieldsHeading = dialog.locator('text=Task Fields');
    await taskFieldsHeading.scrollIntoViewIfNeeded();
    await expect(taskFieldsHeading).toBeVisible({ timeout: 5000 });

    // Toggle priority off — find the label row that contains "Priority"
    const priorityToggle = dialog
      .locator('label', { hasText: /^Priority$/ })
      .locator('input[type="checkbox"]');
    await expect(priorityToggle).toBeChecked({ timeout: 5000 });
    await priorityToggle.click({ force: true });
    await expect(priorityToggle).not.toBeChecked({ timeout: 5000 });

    // Close the settings dialog
    const closeButton = dialog.locator('button[aria-label="close"]');
    if (await closeButton.isVisible()) {
      await closeButton.click();
    } else {
      await page.keyboard.press('Escape');
    }

    // Priority should now be hidden in the project window task list
    await expect(projectWindow.locator('[role="img"][aria-label*="Priority"]')).not.toBeVisible({
      timeout: 10000,
    });
  });

  test('toggling slug off in project settings hides it in task list view', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Slug Visibility Test', 'svt');
    await createTask(page, project.id, 'Slug Test Task');

    const projectWindow = await openProjectWindow(page, electronApp, 'Slug Visibility Test');
    await switchToListView(projectWindow);

    await expect(projectWindow.locator('[data-testid="task-card"]')).toHaveCount(1, {
      timeout: 15000,
    });

    // Slug is visible by default (slugPrefix stored lowercase: 'svt')
    await expect(projectWindow.locator('text=/svt-/i')).toBeVisible({ timeout: 10000 });

    // Open project settings and toggle slug off
    await openProjectSettings(page, 'Slug Visibility Test');

    const dialog = page.locator('[role="dialog"]').last();
    const taskFieldsHeading = dialog.locator('text=Task Fields');
    await taskFieldsHeading.scrollIntoViewIfNeeded();

    const slugToggle = dialog
      .locator('label', { hasText: /Task ID/ })
      .locator('input[type="checkbox"]');
    await expect(slugToggle).toBeChecked({ timeout: 5000 });
    await slugToggle.click({ force: true });
    await expect(slugToggle).not.toBeChecked({ timeout: 5000 });

    const closeButton = dialog.locator('button[aria-label="close"]');
    if (await closeButton.isVisible()) {
      await closeButton.click();
    } else {
      await page.keyboard.press('Escape');
    }

    // Slug should now be hidden
    await expect(projectWindow.locator('text=/svt-/i')).not.toBeVisible({ timeout: 10000 });
  });
});
