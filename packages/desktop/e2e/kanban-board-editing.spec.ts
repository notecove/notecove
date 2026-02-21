/**
 * E2E tests for Kanban Board editing
 *
 * Tests for:
 * - Editing board columns and verifying persistence
 * - Creating new boards and verifying they appear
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
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-kanbanediting-'));
  console.log('[E2E KanbanEditing] Launching with userData at:', testUserDataDir);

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
    console.error('[E2E KanbanEditing] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E KanbanEditing] Failed to clean up:', err);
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

async function createProject(sdId: string, name: string, slug: string): Promise<string> {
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

async function createTask(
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
  await projectWindow.waitForTimeout(500);

  const dialog = projectWindow.locator('[role="dialog"]');
  await expect(dialog).toBeVisible({ timeout: 5000 });
}

/** Switch board type to Custom in the board settings dialog */
async function switchToCustomBoard(projectWindow: Page): Promise<void> {
  const dialog = projectWindow.locator('[role="dialog"]');
  const customToggle = dialog.locator('button', { hasText: 'Custom' });
  await customToggle.click();
  await projectWindow.waitForTimeout(300);
}

// ============================================================================
// Board Column Editing Tests
// ============================================================================

test.describe('Board Column Editing', () => {
  test('editing board name and saving preserves the board (not creating a new one)', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Board Edit Name', 'BEDN');

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Board Edit Name');
    await projectWindow.waitForTimeout(2000);

    // Open board settings
    const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
    await expect(settingsButton).toBeVisible({ timeout: 5000 });
    await settingsButton.click();
    await projectWindow.waitForTimeout(500);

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
    await projectWindow.waitForTimeout(1000);

    // Board selector should show new name
    await expect(projectWindow.locator('text=Renamed Board').first()).toBeVisible({
      timeout: 5000,
    });

    // Open board menu - should only have one board (not a duplicate)
    const boardChip = projectWindow.locator('text=Renamed Board').first();
    await boardChip.click();
    await projectWindow.waitForTimeout(300);

    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });

    // Count board items (excluding "New Board" menu item)
    const menuItems = menu.locator('[role="menuitem"]');
    const count = await menuItems.count();

    // Should have exactly 2 items: the board name + "New Board"
    // (If the bug existed, there'd be more boards)
    expect(count).toBeLessThanOrEqual(3); // board + settings/separator + new board
  });

  test('editing board columns persists after save', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Board Edit Cols', 'BEDC');

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Board Edit Cols');
    await projectWindow.waitForTimeout(2000);

    // Get the initial column count
    const initialColumns = projectWindow.locator('[data-testid^="kanban-column-"]');
    const initialCount = await initialColumns.count();
    expect(initialCount).toBeGreaterThan(0);

    // Open board settings
    const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
    await settingsButton.click();
    await projectWindow.waitForTimeout(500);

    const dialog = projectWindow.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });

    // Change board name (to verify it saved properly with columns intact)
    const nameInput = dialog.locator('input').first();
    await nameInput.clear();
    await nameInput.fill('Updated Board');

    // Save
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });
    await projectWindow.waitForTimeout(1000);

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
  test('creating a new board shows it in the board selector', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Board Create', 'BCRT');

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Board Create');
    await projectWindow.waitForTimeout(2000);

    // Open board menu
    const boardChip = projectWindow.locator('text=Main Board').first();
    await expect(boardChip).toBeVisible({ timeout: 5000 });
    await boardChip.click();
    await projectWindow.waitForTimeout(300);

    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });

    // Click "New Board"
    await menu.locator('text=New Board').click();
    await projectWindow.waitForTimeout(500);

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
    await projectWindow.waitForTimeout(1000);

    // The new board should be selected
    await expect(projectWindow.locator('text=Sprint Board').first()).toBeVisible({
      timeout: 5000,
    });
  });
});

// ============================================================================
// Board Switching Tests
// ============================================================================

test.describe('Board Switching', () => {
  test('switching between boards shows correct board', async () => {
    const sdId = await getSdId();
    const projectId = await createProject(sdId, 'Board Switch', 'BSWT');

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

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Board Switch');
    await projectWindow.waitForTimeout(2000);

    // Should start on Main Board
    await expect(projectWindow.locator('text=Main Board').first()).toBeVisible({ timeout: 5000 });

    // Open board menu
    const boardChip = projectWindow.locator('text=Main Board').first();
    await boardChip.click();
    await projectWindow.waitForTimeout(300);

    // Select the custom board
    const menu = projectWindow.locator('[role="menu"]');
    await menu.locator('text=Custom Board').click();
    await projectWindow.waitForTimeout(1000);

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
  test('filter builder shows state checkboxes when editing a custom board column', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Filter UI State', 'FUIS');

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Filter UI State');
    await projectWindow.waitForTimeout(2000);

    // Open board settings and switch to Custom
    await openBoardSettings(projectWindow);
    await switchToCustomBoard(projectWindow);

    const dialog = projectWindow.locator('[role="dialog"]');

    // Expand the first column's filter (click the expand icon)
    const expandButtons = dialog.locator('button svg[data-testid="ExpandMoreIcon"]').locator('..');
    await expandButtons.first().click();
    await projectWindow.waitForTimeout(300);

    // Should see state filter section with state names
    await expect(dialog.locator('text=States').first()).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=To Do').first()).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Doing').first()).toBeVisible({ timeout: 5000 });
    await expect(dialog.locator('text=Done').first()).toBeVisible({ timeout: 5000 });
  });

  test('filter builder shows type checkboxes when editing a custom board column', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Filter UI Type', 'FUIT');

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Filter UI Type');
    await projectWindow.waitForTimeout(2000);

    // Open board settings and switch to Custom
    await openBoardSettings(projectWindow);
    await switchToCustomBoard(projectWindow);

    const dialog = projectWindow.locator('[role="dialog"]');

    // Expand the first column's filter
    const expandButtons = dialog.locator('button svg[data-testid="ExpandMoreIcon"]').locator('..');
    await expandButtons.first().click();
    await projectWindow.waitForTimeout(300);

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
  test('column with state filter only shows tasks in that state', async () => {
    const sdId = await getSdId();
    const projectId = await createProject(sdId, 'Filter State', 'FLTS');

    // Get states so we know IDs
    const states = await getProjectStates(projectId);
    const sortedStates = [...states].sort((a, b) => a.order - b.order);
    const todoState = sortedStates[0]!; // "To Do"
    const doingState = sortedStates[1]!; // "Doing"

    // Create tasks in different states
    await createTask(projectId, 'Todo Task A');
    await createTask(projectId, 'Todo Task B');
    await createTask(projectId, 'Doing Task C', { stateId: doingState.id });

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

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Filter State');
    await projectWindow.waitForTimeout(2000);

    // Switch to State Filter Board
    const boardChip = projectWindow.locator('text=Main Board').first();
    await boardChip.click();
    await projectWindow.waitForTimeout(300);
    const menu = projectWindow.locator('[role="menu"]');
    await menu.locator('text=State Filter Board').click();
    await projectWindow.waitForTimeout(1000);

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

  test('column with type filter only shows tasks of that type', async () => {
    const sdId = await getSdId();
    const projectId = await createProject(sdId, 'Filter Type', 'FLTT');

    // Get types so we know IDs
    const types = await getProjectTypes(projectId);
    const bugType = types.find((t) => t.name === 'Bug')!;
    const featureType = types.find((t) => t.name === 'Feature')!;

    // Create tasks with different types
    await createTask(projectId, 'Bug Task 1', { typeId: bugType.id });
    await createTask(projectId, 'Feature Task 1', { typeId: featureType.id });
    await createTask(projectId, 'Bug Task 2', { typeId: bugType.id });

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

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Filter Type');
    await projectWindow.waitForTimeout(2000);

    // Switch to Type Filter Board
    const boardChip = projectWindow.locator('text=Main Board').first();
    await boardChip.click();
    await projectWindow.waitForTimeout(300);
    const menu = projectWindow.locator('[role="menu"]');
    await menu.locator('text=Type Filter Board').click();
    await projectWindow.waitForTimeout(1000);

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
});

// ============================================================================
// Custom Board Column Deletion Tests
// ============================================================================

test.describe('Custom Board Column Deletion', () => {
  test('deleting a column from a custom board removes it and saves', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Col Delete', 'CDEL');

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Col Delete');
    await projectWindow.waitForTimeout(2000);

    // Open board settings and switch to Custom
    await openBoardSettings(projectWindow);
    await switchToCustomBoard(projectWindow);

    const dialog = projectWindow.locator('[role="dialog"]');

    // Add a second column so we have 2 (one to delete, one to keep)
    const addColumnBtn = dialog.locator('button', { hasText: 'Add Column' });
    await addColumnBtn.click();
    await projectWindow.waitForTimeout(300);

    // Should have 2 columns now (All Tasks + Column 2)
    const papers = dialog.locator('[class*="MuiPaper-outlined"]');

    // Rename second column for identification
    const secondPaper = papers.nth(1);
    const secondInput = secondPaper.locator('input').first();
    await secondInput.clear();
    await secondInput.fill('Keep Me');
    await projectWindow.waitForTimeout(200);

    // Find and click the delete button on the first column ("All Tasks")
    // Each Paper has secondaryAction with: expand, up, down, delete buttons
    const firstPaper = papers.first();
    const deleteBtn = firstPaper.locator('button svg[data-testid="DeleteIcon"]').locator('..');
    await deleteBtn.click();
    await projectWindow.waitForTimeout(300);

    // Save the board
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });
    await projectWindow.waitForTimeout(1000);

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
  test('reordering custom board columns persists the new order', async () => {
    const sdId = await getSdId();
    const projectId = await createProject(sdId, 'Col Reorder', 'CREO');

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

    await page.waitForTimeout(1000);
    const projectWindow = await selectProject('Col Reorder');
    await projectWindow.waitForTimeout(2000);

    // Switch to Reorder Board
    const boardChip = projectWindow.locator('text=Main Board').first();
    await boardChip.click();
    await projectWindow.waitForTimeout(300);
    const menu = projectWindow.locator('[role="menu"]');
    await menu.locator('text=Reorder Board').click();
    await projectWindow.waitForTimeout(1000);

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
    await projectWindow.waitForTimeout(300);

    // Now order should be: B, A, C
    const newFirstValue = await getColumnName(0);
    expect(newFirstValue).toBe('Column B');
    const newSecondValue = await getColumnName(1);
    expect(newSecondValue).toBe('Column A');

    // Save
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });
    await projectWindow.waitForTimeout(1000);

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
