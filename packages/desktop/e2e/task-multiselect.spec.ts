/**
 * E2E tests for Task Multiselect (Step 10)
 *
 * Tests Cmd+Click selection, Shift+Click range selection, batch delete,
 * and batch move via context menu.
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

async function createFolder(
  page: Page,
  sdId: string,
  name: string,
  parentId: string | null = null
): Promise<string> {
  return page.evaluate(
    async ({ sdId, name, parentId }) => {
      return (
        window as unknown as {
          electronAPI: {
            folder: {
              create: (sdId: string, parentId: string | null, name: string) => Promise<string>;
            };
          };
        }
      ).electronAPI.folder.create(sdId, parentId, name);
    },
    { sdId, name, parentId }
  );
}

/**
 * Switch to the tasks-only view and make sure it sticks.
 *
 * The notes list reloads per-folder preferences whenever `selectedFolderId`
 * settles, which can happen asynchronously after the initial folder
 * auto-selection. That reload resets the view filter back to 'all' AND clears
 * any active multi-selection (useNotesListFiltering + useTasksListSelection both
 * key off selectedFolderId). Clicking once and asserting can win a race that a
 * late reset then undoes. Re-click until the filter stays pressed — once it does,
 * selectedFolderId has settled, so the subsequent multi-select won't be cleared.
 */
async function showTasksOnlyStable(page: Page): Promise<void> {
  const tasksButton = page.locator('button[value="tasks"]');
  if (!(await tasksButton.isVisible())) return;
  // On mount the app asynchronously loads the selected folder (→ 'all-notes'),
  // and that change triggers a per-folder-prefs reload that resets the view
  // filter back to 'all' AND clears any multi-selection. The reset fires once,
  // at an unpredictable moment after mount. Click 'tasks' and require the press
  // to SURVIVE a window long enough to outlast that reset; if it gets reverted,
  // re-click and re-check. Once it holds, selectedFolderId has settled, so the
  // subsequent multi-selection won't be cleared either.
  await expect(async () => {
    if ((await tasksButton.getAttribute('aria-pressed')) !== 'true') {
      await tasksButton.click();
    }
    await page.waitForTimeout(1000);
    await expect(tasksButton).toHaveAttribute('aria-pressed', 'true');
  }).toPass({ timeout: 20000 });
}

// ============================================================================
// Cmd+Click Multiselect + Batch Delete
// ============================================================================

test.describe('Task Multiselect - Cmd+Click + Batch Delete', () => {
  test('should select multiple tasks with Cmd+Click and batch delete', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Multiselect Delete Project', 'msd');

    // Create 3 tasks
    const task1 = await createTask(page, project.id, 'Delete Task 1');
    const task2 = await createTask(page, project.id, 'Delete Task 2');
    const task3 = await createTask(page, project.id, 'Delete Task 3');

    const middlePanel = page.locator('#middle-panel [data-testid="notes-list"]');

    // Wait for all 3 task cards to sync into the renderer FIRST. This also lets
    // any project-creation-driven folder auto-selection settle before we switch
    // the view filter — otherwise a late selectedFolderId change resets it.
    await expect(middlePanel.locator(`[data-testid="task-card-${task1.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task2.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task3.id}"]`)).toBeVisible({
      timeout: 5000,
    });

    // Show tasks only (robust against the late per-folder-prefs reset)
    await showTasksOnlyStable(page);

    // Cmd+Click first task to start multi-select
    const card1 = middlePanel.locator(`[data-testid="task-card-${task1.id}"]`);
    const card2 = middlePanel.locator(`[data-testid="task-card-${task2.id}"]`);
    await card1.click({ modifiers: ['Meta'] });

    // Cmd+Click second task to add to selection
    await card2.click({ modifiers: ['Meta'] });

    // The selection badge should show "2 tasks selected"
    await expect(page.locator('text=2 tasks selected')).toBeVisible({ timeout: 5000 });

    // Right-click on one of the selected tasks for context menu
    await card1.click({ button: 'right' });

    // Context menu should show "Delete 2 tasks" (batch text)
    const deleteOption = page.locator('[role="menuitem"]:has-text("Delete 2 tasks")');
    await expect(deleteOption).toBeVisible({ timeout: 3000 });

    // Pin option should be visible as batch action "Pin 2 tasks"
    const pinOption = page.locator('[role="menuitem"]:has-text("Pin 2 tasks")');
    await expect(pinOption).toBeVisible();

    // Click "Delete 2 tasks"
    await deleteOption.click();

    // Confirmation dialog should appear
    const dialog = page.locator('text=Delete 2 Tasks?');
    await expect(dialog).toBeVisible({ timeout: 3000 });

    // Confirm deletion
    const confirmButton = page.locator('button:has-text("Delete")').last();
    await confirmButton.click();

    // The two deleted tasks should no longer be visible
    await expect(middlePanel.locator(`[data-testid="task-card-${task1.id}"]`)).not.toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task2.id}"]`)).not.toBeVisible({
      timeout: 5000,
    });

    // Third task should still be visible
    await expect(middlePanel.locator(`[data-testid="task-card-${task3.id}"]`)).toBeVisible({
      timeout: 5000,
    });

    // Selection badge should be gone
    await expect(page.locator('text=tasks selected')).not.toBeVisible();
  });
});

// ============================================================================
// Shift+Click Range Selection + Batch Move
// ============================================================================

test.describe('Task Multiselect - Shift+Click + Batch Move', () => {
  test('should range-select tasks with Shift+Click and batch move to folder', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Multiselect Move Project', 'msm');

    // Create a destination folder
    const folderId = await createFolder(page, sdId, 'Destination Folder');

    // Create 3 tasks
    const task1 = await createTask(page, project.id, 'Move Task A');
    const task2 = await createTask(page, project.id, 'Move Task B');
    const task3 = await createTask(page, project.id, 'Move Task C');

    const middlePanel = page.locator('#middle-panel [data-testid="notes-list"]');

    // Wait for all task cards to sync in FIRST so any project-creation-driven
    // folder auto-selection settles before we switch the view filter.
    await expect(middlePanel.locator(`[data-testid="task-card-${task1.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task2.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task3.id}"]`)).toBeVisible({
      timeout: 5000,
    });

    // Show tasks only (robust against the late per-folder-prefs reset)
    await showTasksOnlyStable(page);

    // Get all task cards in order
    const allCards = middlePanel.locator('[data-testid^="task-card-"]');
    const cardCount = await allCards.count();
    expect(cardCount).toBe(3);

    // Cmd+Click the first task to set the anchor
    await allCards.first().click({ modifiers: ['Meta'] });

    // Shift+Click the last task to range-select all 3
    await allCards.last().click({ modifiers: ['Shift'] });

    // The selection badge should show "3 tasks selected"
    await expect(page.locator('text=3 tasks selected')).toBeVisible({ timeout: 5000 });

    // Right-click on any selected task for batch move
    await allCards.first().click({ button: 'right' });

    // Context menu should show batch move text
    const moveOption = page.locator('[role="menuitem"]:has-text("Move 3 tasks to folder")');
    await expect(moveOption).toBeVisible({ timeout: 3000 });

    // Click "Move 3 tasks to folder..."
    await moveOption.click();

    // Move dialog should appear with title "Move 3 Tasks to Folder"
    const moveDialog = page.locator('[role="dialog"]', { hasText: 'Move 3 Tasks to Folder' });
    await expect(moveDialog).toBeVisible({ timeout: 3000 });

    // Select the destination folder within the move dialog
    const folderLabel = moveDialog.locator('text=Destination Folder').first();
    await expect(folderLabel).toBeVisible({ timeout: 3000 });
    await folderLabel.click({ force: true });

    // Click Move button
    const moveButton = page.locator('button:has-text("Move")');
    await moveButton.click();

    // Tasks should no longer appear in "All Notes" folder since they moved to a specific folder
    // Navigate to the destination folder to verify they're there
    const folderNode = page.locator('text=Destination Folder').first();
    await folderNode.click();

    // All 3 tasks should be visible in the destination folder
    await expect(middlePanel.locator(`[data-testid="task-card-${task1.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task2.id}"]`)).toBeVisible({
      timeout: 5000,
    });
    await expect(middlePanel.locator(`[data-testid="task-card-${task3.id}"]`)).toBeVisible({
      timeout: 5000,
    });
  });
});
