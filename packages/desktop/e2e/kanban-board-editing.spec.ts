/**
 * E2E tests for Kanban Board editing
 *
 * Tests for:
 * - Editing board columns and verifying persistence
 * - Creating new boards and verifying they appear
 * - Duplicating a board and switching to the clone
 * - Switching between boards
 * - Board column changes after state edits
 * - Custom board column filtering by state and type
 * - Custom board column deletion
 * - Custom board column reordering
 *
 * Regression tests for:
 * - Board columns being stripped from update payload
 * - CRDT→SQLite sync race condition on board operations
 * - Column reorder operating on unsorted array
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  // Wait for app to be ready
  await waitForEditorReady(page, { timeout: 15000 });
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
  slug: string
): Promise<string> {
  return page.evaluate(
    async ({ sdId, name, slug }) => {
      const api = window as unknown as {
        electronAPI: {
          folder: { list: (sdId: string) => Promise<{ id: string; name: string }[]> };
          project: {
            create: (input: {
              name: string;
              slugPrefix: string;
              sdId: string;
              defaultFolderId?: string;
            }) => Promise<{ id: string }>;
          };
        };
      };
      const folders = await api.electronAPI.folder.list(sdId);
      const workFolder = folders.find((f) => f.name === 'Work');
      const project = await api.electronAPI.project.create({
        name,
        slugPrefix: slug,
        sdId,
        defaultFolderId: workFolder?.id,
      });
      return project.id;
    },
    { sdId, name, slug }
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

  // OS window creation: no observable signal for Electron BrowserWindow spawn
  await page.waitForTimeout(1000);
  const windows = electronApp.windows();
  const projectWindow = windows[windows.length - 1];
  await projectWindow.waitForLoadState('domcontentloaded');
  return projectWindow;
}

async function createTask(
  page: Page,
  projectId: string,
  title: string,
  options?: { stateId?: string; typeId?: string }
): Promise<{ id: string; title: string; stateId: string }> {
  return page.evaluate(
    async ({ projectId, title, stateId, typeId }) => {
      const api = (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: {
                projectId: string;
                title: string;
                typeId?: string;
              }) => Promise<{ id: string; title: string; stateId: string }>;
              update: (id: string, updates: { stateId?: string }) => Promise<void>;
            };
          };
        }
      ).electronAPI;
      const task = await api.task.create({ projectId, title, typeId });
      if (stateId) {
        await api.task.update(task.id, { stateId });
        return { ...task, stateId };
      }
      return task;
    },
    { projectId, title, stateId: options?.stateId, typeId: options?.typeId }
  );
}

async function getProjectStates(
  page: Page,
  projectId: string
): Promise<Array<{ id: string; name: string; order: number }>> {
  return page.evaluate(async (pid: string) => {
    return (
      window as unknown as {
        electronAPI: {
          project: {
            getStates: (id: string) => Promise<Array<{ id: string; name: string; order: number }>>;
          };
        };
      }
    ).electronAPI.project.getStates(pid);
  }, projectId);
}

async function getProjectTypes(
  page: Page,
  projectId: string
): Promise<Array<{ id: string; name: string; order: number }>> {
  return page.evaluate(async (pid: string) => {
    return (
      window as unknown as {
        electronAPI: {
          project: {
            getTypes: (id: string) => Promise<Array<{ id: string; name: string; order: number }>>;
          };
        };
      }
    ).electronAPI.project.getTypes(pid);
  }, projectId);
}

/** Open board settings dialog in a project window */
async function openBoardSettings(projectWindow: Page): Promise<void> {
  const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
  await expect(settingsButton).toBeVisible({ timeout: 5000 });
  await settingsButton.click();

  const dialog = projectWindow.locator('[role="dialog"]');
  await expect(dialog).toBeVisible({ timeout: 5000 });
}

/** Switch board type to Custom in the board settings dialog */
async function switchToCustomBoard(projectWindow: Page): Promise<void> {
  const dialog = projectWindow.locator('[role="dialog"]');
  const customToggle = dialog.locator('button', { hasText: 'Custom' });
  await customToggle.click();
}

// ============================================================================
// Board Column Editing Tests
// ============================================================================

test.describe('Board Column Editing', () => {
  test('editing board name and saving preserves the board (not creating a new one)', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Board Edit Name', 'BEDN');

    const projectWindow = await selectProject(page, electronApp, 'Board Edit Name');

    // Open board settings
    const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
    await expect(settingsButton).toBeVisible({ timeout: 5000 });
    await settingsButton.click();

    const dialog = projectWindow.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });

    // Verify we're editing (not creating)
    await expect(dialog.locator('text=Edit Board')).toBeVisible();

    // Change name
    const nameInput = dialog.locator('input').first();
    await nameInput.clear();
    await nameInput.fill('Renamed Board');

    // Save
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // Board selector should show new name. Scoped to the chip itself (not a bare text=
    // locator) because a "Saved board" accessibility announcement containing the same
    // name is also present in the DOM, off-screen, and would otherwise match first.
    const boardChip = projectWindow.locator('[data-testid="board-selector-chip"]');
    await expect(boardChip).toHaveText('Renamed Board', { timeout: 5000 });

    // Open board menu - should only have one board (not a duplicate)
    await boardChip.click();

    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });

    // Count board items (excluding "New Board" menu item)
    const menuItems = menu.locator('[role="menuitem"]');
    const count = await menuItems.count();

    // Should have exactly 2 items: the board name + "New Board"
    // (If the bug existed, there'd be more boards)
    expect(count).toBeLessThanOrEqual(3); // board + settings/separator + new board
  });

  test('editing board columns persists after save', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Board Edit Cols', 'BEDC');

    const projectWindow = await selectProject(page, electronApp, 'Board Edit Cols');

    // Wait for the board to finish loading (columns are created asynchronously by
    // ProjectKanbanView when boards are first initialised for a new project).
    const initialColumns = projectWindow.locator('[data-testid^="kanban-column-"]');
    await expect(initialColumns.first()).toBeVisible({ timeout: 10000 });
    const initialCount = await initialColumns.count();
    expect(initialCount).toBeGreaterThan(0);

    // Open board settings
    const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
    await settingsButton.click();

    const dialog = projectWindow.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });

    // Change board name (to verify it saved properly with columns intact)
    const nameInput = dialog.locator('input').first();
    await nameInput.clear();
    await nameInput.fill('Updated Board');

    // Save
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // Columns should still be present (not lost)
    const columnsAfterSave = projectWindow.locator('[data-testid^="kanban-column-"]');
    const countAfterSave = await columnsAfterSave.count();
    expect(countAfterSave).toBe(initialCount);
  });
});

// ============================================================================
// Board Creation Tests
// ============================================================================

test.describe('Board Creation', () => {
  test('creating a new board shows it in the board selector', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Board Create', 'BCRT');

    const projectWindow = await selectProject(page, electronApp, 'Board Create');

    // Open board menu
    const boardChip = projectWindow.locator('text=Main Board').first();
    await expect(boardChip).toBeVisible({ timeout: 5000 });
    await boardChip.click();

    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });

    // Click "New Board"
    await menu.locator('text=New Board').click();

    // Board settings dialog should open with "Create Board" title
    const dialog = projectWindow.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Create Board')).toBeVisible();

    // Set a name
    const nameInput = dialog.locator('input').first();
    await nameInput.clear();
    await nameInput.fill('Sprint Board');

    // Save
    await dialog.locator('button:has-text("Create")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // The new board should be selected
    await expect(projectWindow.locator('text=Sprint Board').first()).toBeVisible({
      timeout: 5000,
    });
  });
});

// ============================================================================
// Board Duplication Tests
// ============================================================================

test.describe('Board Duplication', () => {
  test('duplicating a board creates a "Copy of" board, switches to it, and keeps the original', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Board Duplicate', 'BDUP');

    const projectWindow = await selectProject(page, electronApp, 'Board Duplicate');

    // Wait for the original board's columns to finish loading.
    const initialColumns = projectWindow.locator('[data-testid^="kanban-column-"]');
    await expect(initialColumns.first()).toBeVisible({ timeout: 10000 });
    const initialCount = await initialColumns.count();
    expect(initialCount).toBeGreaterThan(0);

    await openBoardSettings(projectWindow);
    const dialog = projectWindow.locator('[role="dialog"]');

    await dialog.locator('button:has-text("Duplicate Board")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // The clone becomes the active board immediately. Scoped to the chip itself (not a
    // bare text= locator) because a "Duplicated board as..." accessibility announcement
    // containing the same name is also present in the DOM, off-screen, and would
    // otherwise match first.
    const boardChip = projectWindow.locator('[data-testid="board-selector-chip"]');
    await expect(boardChip).toHaveText('Copy of Main Board', { timeout: 5000 });

    // The clone has the same columns as the source.
    const clonedColumns = projectWindow.locator('[data-testid^="kanban-column-"]');
    await expect(clonedColumns.first()).toBeVisible({ timeout: 5000 });
    expect(await clonedColumns.count()).toBe(initialCount);

    // The original board is untouched and still selectable alongside the clone.
    await boardChip.click();
    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });
    await expect(menu.locator('text=Main Board').first()).toBeVisible();
    await expect(menu.locator('text=Copy of Main Board').first()).toBeVisible();
  });
});

// ============================================================================
// Board Switching Tests
// ============================================================================

test.describe('Board Switching', () => {
  test('switching between boards shows correct board', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Board Switch', 'BSWT');

    // Create a second board via API
    await page.evaluate(
      async ({ projectId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              addBoard: (
                projectId: string,
                board: {
                  id: string;
                  name: string;
                  boardType: string;
                  columns: Array<{ id: string; name: string; order: number }>;
                }
              ) => Promise<void>;
            };
          };
        };
        await api.electronAPI.project.addBoard(projectId, {
          id: 'custom-board',
          name: 'Custom Board',
          boardType: 'custom',
          columns: [{ id: 'col-all', name: 'All Tasks', order: 0 }],
        });
      },
      { projectId }
    );

    const projectWindow = await selectProject(page, electronApp, 'Board Switch');

    // Should start on Main Board
    await expect(projectWindow.locator('text=Main Board').first()).toBeVisible({ timeout: 5000 });

    // Open board menu
    const boardChip = projectWindow.locator('text=Main Board').first();
    await boardChip.click();

    // Select the custom board
    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });
    await menu.locator('text=Custom Board').click();

    // Board selector should now show "Custom Board"
    await expect(projectWindow.locator('text=Custom Board').first()).toBeVisible({
      timeout: 5000,
    });
  });
});

// ============================================================================
// Custom Board Filter Builder UI Tests
// ============================================================================

test.describe('Filter Builder UI', () => {
  test('filter builder shows state checkboxes when editing a custom board column', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Filter UI State', 'FUIS');

    const projectWindow = await selectProject(page, electronApp, 'Filter UI State');

    // Open board settings and switch to Custom
    await openBoardSettings(projectWindow);
    await switchToCustomBoard(projectWindow);

    const dialog = projectWindow.locator('[role="dialog"]');

    // Expand the first column's filter (click the expand icon)
    const expandButtons = dialog.locator('button svg[data-testid="TuneIcon"]').locator('..');
    await expandButtons.first().click();

    // Should see state filter section with state names
    await expect(dialog.locator('text=States').first()).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=To Do').first()).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Doing').first()).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Done').first()).toBeVisible({ timeout: 5000 });
  });

  test('filter builder shows type checkboxes when editing a custom board column', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Filter UI Type', 'FUIT');

    const projectWindow = await selectProject(page, electronApp, 'Filter UI Type');

    // Open board settings and switch to Custom
    await openBoardSettings(projectWindow);
    await switchToCustomBoard(projectWindow);

    const dialog = projectWindow.locator('[role="dialog"]');

    // Expand the first column's filter
    const expandButtons = dialog.locator('button svg[data-testid="TuneIcon"]').locator('..');
    await expandButtons.first().click();

    // Should see type filter section with type names
    await expect(dialog.locator('text=Types').first()).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Bug').first()).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Feature').first()).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Chore').first()).toBeVisible({ timeout: 5000 });
  });
});

// ============================================================================
// Custom Board Column Filtering Tests
// ============================================================================

test.describe('Custom Board Column Filtering', () => {
  test('column with state filter only shows tasks in that state', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Filter State', 'FLTS');

    // Get states so we know IDs
    const states = await getProjectStates(page, projectId);
    const sortedStates = [...states].sort((a, b) => a.order - b.order);
    const todoState = sortedStates[0]!; // "To Do"
    const doingState = sortedStates[1]!; // "Doing"

    // Create tasks in different states
    await createTask(page, projectId, 'Todo Task A');
    await createTask(page, projectId, 'Todo Task B');
    await createTask(page, projectId, 'Doing Task C', { stateId: doingState.id });

    // Create a custom board via API with a state-filtered column
    await page.evaluate(
      async ({ projectId, todoStateId, doingStateId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              addBoard: (
                projectId: string,
                board: {
                  id: string;
                  name: string;
                  boardType: string;
                  columns: Array<{
                    id: string;
                    name: string;
                    order: number;
                    filter?: string;
                  }>;
                }
              ) => Promise<void>;
            };
          };
        };
        await api.electronAPI.project.addBoard(projectId, {
          id: 'state-filter-board',
          name: 'State Filter Board',
          boardType: 'custom',
          columns: [
            {
              id: 'col-todo',
              name: 'Only Todo',
              order: 0,
              filter: JSON.stringify({ stateIds: [todoStateId] }),
            },
            {
              id: 'col-doing',
              name: 'Only Doing',
              order: 1,
              filter: JSON.stringify({ stateIds: [doingStateId] }),
            },
          ],
        });
      },
      { projectId, todoStateId: todoState.id, doingStateId: doingState.id }
    );

    const projectWindow = await selectProject(page, electronApp, 'Filter State');

    // Switch to State Filter Board
    const boardChip = projectWindow.locator('text=Main Board').first();
    await expect(boardChip).toBeVisible({ timeout: 5000 });
    await boardChip.click();
    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });
    await menu.locator('text=State Filter Board').click();

    // Verify the "Only Todo" column has the todo tasks
    const todoColumn = projectWindow.locator('[data-testid="kanban-column-col-todo"]');
    await expect(todoColumn).toBeVisible({ timeout: 5000 });
    await expect(todoColumn.locator('text=Todo Task A')).toBeVisible();
    await expect(todoColumn.locator('text=Todo Task B')).toBeVisible();
    await expect(todoColumn.locator('text=Doing Task C')).not.toBeVisible();

    // Verify the "Only Doing" column has the doing task
    const doingColumn = projectWindow.locator('[data-testid="kanban-column-col-doing"]');
    await expect(doingColumn).toBeVisible({ timeout: 5000 });
    await expect(doingColumn.locator('text=Doing Task C')).toBeVisible();
    await expect(doingColumn.locator('text=Todo Task A')).not.toBeVisible();
  });

  test('column with type filter only shows tasks of that type', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Filter Type', 'FLTT');

    // Get types so we know IDs
    const types = await getProjectTypes(page, projectId);
    const bugType = types.find((t) => t.name === 'Bug')!;
    const featureType = types.find((t) => t.name === 'Feature')!;

    // Create tasks with different types
    await createTask(page, projectId, 'Bug Task 1', { typeId: bugType.id });
    await createTask(page, projectId, 'Feature Task 1', { typeId: featureType.id });
    await createTask(page, projectId, 'Bug Task 2', { typeId: bugType.id });

    // Create a custom board with type-filtered columns
    await page.evaluate(
      async ({ projectId, bugTypeId, featureTypeId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              addBoard: (
                projectId: string,
                board: {
                  id: string;
                  name: string;
                  boardType: string;
                  columns: Array<{
                    id: string;
                    name: string;
                    order: number;
                    filter?: string;
                  }>;
                }
              ) => Promise<void>;
            };
          };
        };
        await api.electronAPI.project.addBoard(projectId, {
          id: 'type-filter-board',
          name: 'Type Filter Board',
          boardType: 'custom',
          columns: [
            {
              id: 'col-bugs',
              name: 'Bugs Only',
              order: 0,
              filter: JSON.stringify({ typeIds: [bugTypeId] }),
            },
            {
              id: 'col-features',
              name: 'Features Only',
              order: 1,
              filter: JSON.stringify({ typeIds: [featureTypeId] }),
            },
          ],
        });
      },
      { projectId, bugTypeId: bugType.id, featureTypeId: featureType.id }
    );

    const projectWindow = await selectProject(page, electronApp, 'Filter Type');

    // Switch to Type Filter Board
    const boardChip = projectWindow.locator('text=Main Board').first();
    await expect(boardChip).toBeVisible({ timeout: 5000 });
    await boardChip.click();
    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });
    await menu.locator('text=Type Filter Board').click();

    // Verify the "Bugs Only" column has only bug tasks
    const bugsColumn = projectWindow.locator('[data-testid="kanban-column-col-bugs"]');
    await expect(bugsColumn).toBeVisible({ timeout: 5000 });
    await expect(bugsColumn.locator('text=Bug Task 1')).toBeVisible();
    await expect(bugsColumn.locator('text=Bug Task 2')).toBeVisible();
    await expect(bugsColumn.locator('text=Feature Task 1')).not.toBeVisible();

    // Verify the "Features Only" column has only feature tasks
    const featuresColumn = projectWindow.locator('[data-testid="kanban-column-col-features"]');
    await expect(featuresColumn).toBeVisible({ timeout: 5000 });
    await expect(featuresColumn.locator('text=Feature Task 1')).toBeVisible();
    await expect(featuresColumn.locator('text=Bug Task 1')).not.toBeVisible();
  });

  test('column with relative-date filter (modifiedWithinDays) shows recently modified tasks', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Filter Relative Date', 'FLTR');

    // A task created (and thus modified) moments ago is "within 7 days" of now.
    await createTask(page, projectId, 'Fresh Task');

    await page.evaluate(
      async ({ projectId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              addBoard: (
                projectId: string,
                board: {
                  id: string;
                  name: string;
                  boardType: string;
                  columns: Array<{
                    id: string;
                    name: string;
                    order: number;
                    filter?: string;
                  }>;
                }
              ) => Promise<void>;
            };
          };
        };
        await api.electronAPI.project.addBoard(projectId, {
          id: 'relative-date-board',
          name: 'Relative Date Board',
          boardType: 'custom',
          columns: [
            {
              id: 'col-recent',
              name: 'Modified recently',
              order: 0,
              filter: JSON.stringify({ modifiedWithinDays: 7 }),
            },
          ],
        });
      },
      { projectId }
    );

    const projectWindow = await selectProject(page, electronApp, 'Filter Relative Date');

    const boardChip = projectWindow.locator('text=Main Board').first();
    await expect(boardChip).toBeVisible({ timeout: 5000 });
    await boardChip.click();
    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });
    await menu.locator('text=Relative Date Board').click();

    const recentColumn = projectWindow.locator('[data-testid="kanban-column-col-recent"]');
    await expect(recentColumn).toBeVisible({ timeout: 5000 });
    await expect(recentColumn.locator('text=Fresh Task')).toBeVisible();
  });

  test('filter builder round-trips a relative-date value entered via the UI', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Filter Relative UI', 'FLRU');

    const projectWindow = await selectProject(page, electronApp, 'Filter Relative UI');

    await openBoardSettings(projectWindow);
    await switchToCustomBoard(projectWindow);

    const dialog = projectWindow.locator('[role="dialog"]');
    const expandButtons = dialog.locator('button svg[data-testid="TuneIcon"]').locator('..');
    await expandButtons.first().click();

    const modifiedWithinInput = dialog.getByLabel('Modified within (days)');
    await expect(modifiedWithinInput).toBeVisible({ timeout: 5000 });
    await modifiedWithinInput.fill('14');

    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // Reopen and confirm the value persisted
    await openBoardSettings(projectWindow);
    const reopenedDialog = projectWindow.locator('[role="dialog"]');
    const reopenedExpandButtons = reopenedDialog
      .locator('button svg[data-testid="TuneIcon"]')
      .locator('..');
    await reopenedExpandButtons.first().click();
    const reopenedInput = reopenedDialog.getByLabel('Modified within (days)');
    await expect(reopenedInput).toHaveValue('14');
  });
});

// ============================================================================
// Custom Board Column Deletion Tests
// ============================================================================

test.describe('Custom Board Column Deletion', () => {
  test('deleting a column from a custom board removes it and saves', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    await createProject(page, sdId, 'Col Delete', 'CDEL');

    const projectWindow = await selectProject(page, electronApp, 'Col Delete');

    // Open board settings and switch to Custom
    await openBoardSettings(projectWindow);
    await switchToCustomBoard(projectWindow);

    const dialog = projectWindow.locator('[role="dialog"]');

    // Add a second column so we have 2 (one to delete, one to keep)
    const addColumnBtn = dialog.locator('button', { hasText: 'Add Column' });
    await addColumnBtn.click();

    // Should have 2 columns now (All Tasks + Column 2)
    const papers = dialog.locator('[class*="MuiPaper-outlined"]');
    await expect(papers).toHaveCount(2, { timeout: 5000 });

    // Rename second column for identification
    const secondPaper = papers.nth(1);
    const secondInput = secondPaper.locator('input').first();
    await secondInput.clear();
    await secondInput.fill('Keep Me');

    // Find and click the delete button on the first column ("All Tasks")
    // Each Paper has secondaryAction with: expand, up, down, delete buttons
    const firstPaper = papers.first();
    const deleteBtn = firstPaper.locator('button svg[data-testid="DeleteIcon"]').locator('..');
    await deleteBtn.click();

    // Save the board
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // Re-open settings to verify the column was actually removed
    await openBoardSettings(projectWindow);
    const reopenedDialog = projectWindow.locator('[role="dialog"]');

    // Should only see "Keep Me" column, not "All Tasks"
    // Column names are in input elements, so check input values
    const reopenedPapers = reopenedDialog.locator('[class*="MuiPaper-outlined"]');
    const columnCount = await reopenedPapers.count();
    expect(columnCount).toBe(1);
    const columnName = await reopenedPapers.first().locator('input').first().inputValue();
    expect(columnName).toBe('Keep Me');
  });
});

// ============================================================================
// Custom Board Column Reordering Tests
// ============================================================================

test.describe('Custom Board Column Reordering', () => {
  test('reordering custom board columns persists the new order', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Col Reorder', 'CREO');

    // Create a custom board with 3 columns via API
    await page.evaluate(
      async ({ projectId }) => {
        const api = window as unknown as {
          electronAPI: {
            project: {
              addBoard: (
                projectId: string,
                board: {
                  id: string;
                  name: string;
                  boardType: string;
                  columns: Array<{
                    id: string;
                    name: string;
                    order: number;
                  }>;
                }
              ) => Promise<void>;
            };
          };
        };
        await api.electronAPI.project.addBoard(projectId, {
          id: 'reorder-board',
          name: 'Reorder Board',
          boardType: 'custom',
          columns: [
            { id: 'col-a', name: 'Column A', order: 0 },
            { id: 'col-b', name: 'Column B', order: 1 },
            { id: 'col-c', name: 'Column C', order: 2 },
          ],
        });
      },
      { projectId }
    );

    const projectWindow = await selectProject(page, electronApp, 'Col Reorder');

    // Switch to Reorder Board
    const boardChip = projectWindow.locator('text=Main Board').first();
    await expect(boardChip).toBeVisible({ timeout: 5000 });
    await boardChip.click();
    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });
    await menu.locator('text=Reorder Board').click();

    // Open board settings
    await openBoardSettings(projectWindow);

    const dialog = projectWindow.locator('[role="dialog"]');

    // Verify initial order: A, B, C
    // Column name inputs are inside MuiPaper-outlined elements (not the board name input)
    const papers = dialog.locator('[class*="MuiPaper-outlined"]');
    const getColumnName = async (index: number) => {
      const paper = papers.nth(index);
      const input = paper.locator('input').first();
      return input.inputValue();
    };

    const firstValue = await getColumnName(0);
    expect(firstValue).toBe('Column A');

    // Click the "Move Down" button on Column A to move it below Column B
    // Within each Paper, the secondaryAction has: expand, up, down, delete buttons
    const firstPaper = papers.first();
    const downButton = firstPaper
      .locator('button svg[data-testid="KeyboardArrowDownIcon"]')
      .locator('..');
    await downButton.click();

    // Now order should be: B, A, C
    const newFirstValue = await getColumnName(0);
    expect(newFirstValue).toBe('Column B');
    const newSecondValue = await getColumnName(1);
    expect(newSecondValue).toBe('Column A');

    // Save
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // Re-open settings to verify order persisted
    await openBoardSettings(projectWindow);
    const reopenedDialog = projectWindow.locator('[role="dialog"]');
    const reopenedPapers = reopenedDialog.locator('[class*="MuiPaper-outlined"]');
    const verifyFirst = await reopenedPapers.nth(0).locator('input').first().inputValue();
    const verifySecond = await reopenedPapers.nth(1).locator('input').first().inputValue();
    expect(verifyFirst).toBe('Column B');
    expect(verifySecond).toBe('Column A');
  });
});
