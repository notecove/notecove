/**
 * E2E tests for Task Duplicate (Step 5)
 *
 * Tests:
 * - Single task duplicate with "Copy of" title prefix
 * - Template task duplicate strips "TEMPLATE: " prefix (no "Copy of" added)
 * - Batch duplicate (multi-select)
 */

import { test, expect, type Page } from './fixtures';

// Run tests serially to avoid Electron process conflicts
test.describe.configure({ mode: 'serial' });

// ============================================================================
// Helpers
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
): Promise<{ id: string; slugPrefix: string }> {
  return page.evaluate(
    async ({ sdId, name, slugPrefix }) => {
      const api = window as unknown as {
        electronAPI: {
          project: {
            create: (input: {
              name: string;
              slugPrefix: string;
              sdId: string;
            }) => Promise<{ id: string; slugPrefix: string }>;
          };
        };
      };
      return api.electronAPI.project.create({ name, slugPrefix, sdId });
    },
    { sdId, name, slugPrefix }
  );
}

async function createTask(
  page: Page,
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
      ).electronAPI.task.create({ projectId, title });
    },
    { projectId, title }
  );
}

// ============================================================================
// Single task duplicate
// ============================================================================

test.describe('Task Duplicate - Single Task', () => {
  test('should duplicate a task and prepend "Copy of" to the title', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Duplicate Test Project', 'dtp');
    const task = await createTask(page, project.id, 'My Feature Task');

    // Switch to tasks-only view
    const tasksButton = page.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
      await expect(tasksButton).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 });
    }

    const middlePanel = page.locator('#middle-panel [data-testid="notes-list"]');
    const taskCard = middlePanel.locator(`[data-testid="task-card-${task.id}"]`);

    await expect(taskCard).toBeVisible({ timeout: 5000 });

    // Right-click to open context menu
    await taskCard.click({ button: 'right' });

    // Click "Duplicate"
    const duplicateMenuItem = page.locator('[role="menuitem"]:has-text("Duplicate")');
    await expect(duplicateMenuItem).toBeVisible({ timeout: 3000 });
    await duplicateMenuItem.click();

    // Two task cards should now be visible (original + duplicate)
    await expect(middlePanel.locator(`[data-testid="task-card-${task.id}"]`)).toBeVisible({
      timeout: 5000,
    });

    // Find a task card whose text contains "Copy of My Feature Task"
    const duplicateCard = middlePanel
      .locator('[data-testid^="task-card-"]')
      .filter({ hasText: 'Copy of My Feature Task' });
    await expect(duplicateCard).toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Template task duplicate (TEMPLATE: prefix)
// ============================================================================

test.describe('Task Duplicate - Template Task', () => {
  test('should strip "TEMPLATE: " prefix and NOT add "Copy of"', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Template Dup Project', 'tld');
    const task = await createTask(page, project.id, 'TEMPLATE: Sprint Planning');

    // Switch to tasks-only view
    const tasksButton = page.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
      await expect(tasksButton).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 });
    }

    const middlePanel = page.locator('#middle-panel [data-testid="notes-list"]');
    const taskCard = middlePanel.locator(`[data-testid="task-card-${task.id}"]`);

    await expect(taskCard).toBeVisible({ timeout: 5000 });

    // Right-click to open context menu
    await taskCard.click({ button: 'right' });

    // Click "Duplicate"
    const duplicateMenuItem = page.locator('[role="menuitem"]:has-text("Duplicate")');
    await expect(duplicateMenuItem).toBeVisible({ timeout: 3000 });
    await duplicateMenuItem.click();

    // The duplicate should be titled "Sprint Planning" (no "TEMPLATE: ", no "Copy of")
    const duplicateCard = middlePanel
      .locator('[data-testid^="task-card-"]')
      .filter({ hasText: 'Sprint Planning' })
      .filter({ hasNotText: 'TEMPLATE:' })
      .filter({ hasNotText: 'Copy of' });
    await expect(duplicateCard).toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Batch duplicate (multi-select)
// ============================================================================

test.describe('Task Duplicate - Batch', () => {
  test('should show "Duplicate N tasks" label and duplicate all selected tasks', async ({
    page,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Batch Dup Project', 'bdp');
    const task1 = await createTask(page, project.id, 'Alpha Task');
    const task2 = await createTask(page, project.id, 'Beta Task');

    // Switch to tasks-only view
    const tasksButton = page.locator('button[value="tasks"]');
    if (await tasksButton.isVisible()) {
      await tasksButton.click();
      await expect(tasksButton).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 });
    }

    const middlePanel = page.locator('#middle-panel [data-testid="notes-list"]');
    const card1 = middlePanel.locator(`[data-testid="task-card-${task1.id}"]`);
    const card2 = middlePanel.locator(`[data-testid="task-card-${task2.id}"]`);

    await expect(card1).toBeVisible({ timeout: 5000 });
    await expect(card2).toBeVisible({ timeout: 5000 });

    // Cmd+Click to select both tasks
    await card1.click({ modifiers: ['Meta'] });
    await card2.click({ modifiers: ['Meta'] });

    // Wait for multi-select badge
    await expect(page.locator('text=2 tasks selected')).toBeVisible({ timeout: 5000 });

    // Right-click and choose "Duplicate 2 tasks"
    await card1.click({ button: 'right' });

    const batchDuplicateMenuItem = page.locator('[role="menuitem"]:has-text("Duplicate 2 tasks")');
    await expect(batchDuplicateMenuItem).toBeVisible({ timeout: 3000 });
    await batchDuplicateMenuItem.click();

    // Both duplicates should now appear
    const copyOfAlpha = middlePanel
      .locator('[data-testid^="task-card-"]')
      .filter({ hasText: 'Copy of Alpha Task' });
    const copyOfBeta = middlePanel
      .locator('[data-testid^="task-card-"]')
      .filter({ hasText: 'Copy of Beta Task' });

    await expect(copyOfAlpha).toBeVisible({ timeout: 5000 });
    await expect(copyOfBeta).toBeVisible({ timeout: 5000 });
  });
});
