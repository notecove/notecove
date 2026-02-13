/**
 * E2E tests for Kanban Board functionality (Phase 4)
 *
 * Tests for:
 * - Project Kanban view display
 * - Kanban columns based on states
 * - Tasks in correct columns
 * - Drag-and-drop state changes
 * - Board selector and settings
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
  testUserDataDir = mkdtempSync(join(tmpdir(), 'notecove-e2e-kanban-'));
  console.log('[E2E Kanban] Launching Electron with userData at:', testUserDataDir);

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
    console.error('[E2E Kanban] Error closing app:', err);
  }

  try {
    rmSync(testUserDataDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[E2E Kanban] Failed to clean up:', err);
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
  title: string,
  options?: { stateId?: string }
): Promise<{ id: string; title: string; stateId: string }> {
  return page.evaluate(
    async ({ projectId, title, stateId }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: { projectId: string; title: string }) => Promise<{
                id: string;
                title: string;
                stateId: string;
              }>;
              update: (taskId: string, updates: { stateId?: string }) => Promise<void>;
            };
          };
        }
      ).electronAPI.task
        .create({ projectId, title })
        .then(async (task) => {
          if (stateId) {
            await (
              window as unknown as {
                electronAPI: {
                  task: { update: (id: string, u: { stateId: string }) => Promise<void> };
                };
              }
            ).electronAPI.task.update(task.id, { stateId });
            return { ...task, stateId };
          }
          return task;
        });
    },
    { projectId, title, stateId: options?.stateId }
  );
}

async function getProjectStates(
  projectId: string
): Promise<Array<{ id: string; name: string; order: number }>> {
  return page.evaluate(async (projectId) => {
    return (
      window as unknown as {
        electronAPI: {
          project: {
            getStates: (id: string) => Promise<Array<{ id: string; name: string; order: number }>>;
          };
        };
      }
    ).electronAPI.project.getStates(projectId);
  }, projectId);
}

async function selectProject(projectName: string): Promise<Page> {
  // Click on the project in the sidebar Projects section
  const projectItem = page.locator(`text=${projectName}`).first();
  await expect(projectItem).toBeVisible({ timeout: 5000 });
  await projectItem.click();
  await page.waitForTimeout(1000);

  // Get the newly opened project window
  const windows = electronApp.windows();
  const projectWindow = windows[windows.length - 1];
  await projectWindow.waitForLoadState('domcontentloaded');

  return projectWindow;
}

// ============================================================================
// Kanban View Tests
// ============================================================================

test.describe('Kanban Board Display', () => {
  test('kanban view shows columns for each state', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Kanban Column Test', 'kcol');

    // Get the states for this project
    const states = await getProjectStates(project.id);

    await page.waitForTimeout(1000);

    // Select the project to open Kanban view
    const projectWindow = await selectProject('Kanban Column Test');

    // Wait for Kanban board to load
    await projectWindow.waitForTimeout(2000);

    // Verify each state has a column
    for (const state of states) {
      const column = projectWindow.locator(`[data-testid="kanban-column-${state.id}"]`);
      await expect(column).toBeVisible({ timeout: 5000 });

      // Column header should show state name
      await expect(column.locator(`text=${state.name}`).first()).toBeVisible();
    }
  });

  test('tasks appear in correct columns based on state', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Task Column Test', 'tcol');

    // Get states
    const states = await getProjectStates(project.id);
    const todoState = states.find((s) => s.name === 'To Do');
    const doingState = states.find((s) => s.name === 'Doing');

    // Create tasks in different states
    await createTask(project.id, 'Todo Task');
    const doingTask = await createTask(project.id, 'Doing Task');

    // Move the second task to Doing state
    if (doingState) {
      await page.evaluate(
        async ({ taskId, stateId }) => {
          await (
            window as unknown as {
              electronAPI: {
                task: { update: (id: string, u: { stateId: string }) => Promise<void> };
              };
            }
          ).electronAPI.task.update(taskId, { stateId });
        },
        { taskId: doingTask.id, stateId: doingState.id }
      );
    }

    await page.waitForTimeout(1000);

    // Select project to open Kanban view
    const projectWindow = await selectProject('Task Column Test');
    await projectWindow.waitForTimeout(2000);

    // Verify tasks are in correct columns
    if (todoState) {
      const todoColumn = projectWindow.locator(`[data-testid="kanban-column-${todoState.id}"]`);
      await expect(todoColumn.locator('text=Todo Task').first()).toBeVisible({ timeout: 5000 });
    }

    if (doingState) {
      const doingColumn = projectWindow.locator(`[data-testid="kanban-column-${doingState.id}"]`);
      await expect(doingColumn.locator('text=Doing Task').first()).toBeVisible({ timeout: 5000 });
    }
  });

  test('task count shows in column header', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Count Test', 'cnt');

    // Create multiple tasks
    await createTask(project.id, 'Task 1');
    await createTask(project.id, 'Task 2');
    await createTask(project.id, 'Task 3');

    await page.waitForTimeout(1000);

    // Select project
    const projectWindow = await selectProject('Count Test');
    await projectWindow.waitForTimeout(2000);

    // Get states and find To Do column
    const states = await getProjectStates(project.id);
    const todoState = states.find((s) => s.name === 'To Do');

    if (todoState) {
      const todoColumn = projectWindow.locator(`[data-testid="kanban-column-${todoState.id}"]`);
      // Column header should show count (3)
      await expect(todoColumn.locator('text=3').first()).toBeVisible({ timeout: 5000 });
    }
  });
});

// ============================================================================
// Board Selector Tests
// ============================================================================

test.describe('Board Selector', () => {
  test('board selector dropdown shows current board name', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Board Selector Test', 'bsel');

    await page.waitForTimeout(1000);

    // Select project
    const projectWindow = await selectProject('Board Selector Test');
    await projectWindow.waitForTimeout(2000);

    // Board selector should show "Main Board" (default board name)
    const boardChip = projectWindow.locator('text=Main Board').first();
    await expect(boardChip).toBeVisible({ timeout: 5000 });
  });

  test('clicking board selector opens menu', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Board Menu Test', 'bmnu');

    await page.waitForTimeout(1000);

    // Select project
    const projectWindow = await selectProject('Board Menu Test');
    await projectWindow.waitForTimeout(2000);

    // Click board selector
    const boardChip = projectWindow.locator('text=Main Board').first();
    await boardChip.click();
    await projectWindow.waitForTimeout(300);

    // Menu should be visible
    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });

    // Should show "New Board" option
    await expect(menu.locator('text=New Board')).toBeVisible();
  });
});

// ============================================================================
// Board Settings Tests
// ============================================================================

test.describe('Board Settings', () => {
  test('settings button opens board settings dialog', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Settings Test', 'sett');

    await page.waitForTimeout(1000);

    // Select project
    const projectWindow = await selectProject('Settings Test');
    await projectWindow.waitForTimeout(2000);

    // Click settings button
    const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
    await expect(settingsButton).toBeVisible({ timeout: 5000 });
    await settingsButton.click();
    await projectWindow.waitForTimeout(500);

    // Dialog should be visible
    const dialog = projectWindow.locator('[role="dialog"]');
    await expect(dialog).toBeVisible({ timeout: 5000 });

    // Dialog should have "Edit Board" title
    await expect(dialog.locator('text=Edit Board')).toBeVisible();
  });

  test('board name can be changed in settings', async () => {
    const sdId = await getSdId();
    await createProject(sdId, 'Rename Board Test', 'rnbd');

    await page.waitForTimeout(1000);

    // Select project
    const projectWindow = await selectProject('Rename Board Test');
    await projectWindow.waitForTimeout(2000);

    // Open settings
    const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
    await settingsButton.click();
    await projectWindow.waitForTimeout(500);

    const dialog = projectWindow.locator('[role="dialog"]');

    // Find board name input and change it
    // The input is the first input in the dialog (Board Name field)
    const nameInput = dialog.locator('input').first();
    await nameInput.clear();
    await nameInput.fill('My Custom Board');

    // Verify the input has the new value
    await expect(nameInput).toHaveValue('My Custom Board');

    // Save changes
    const saveButton = dialog.locator('button:has-text("Save")');
    await saveButton.click();

    // Wait for dialog to close
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // Wait for:
    // 1. API call to complete
    // 2. Broadcast event to fire
    // 3. Frontend to reload boards
    // 4. UI to re-render
    await projectWindow.waitForTimeout(1000);

    // Board selector should now show new name
    await expect(projectWindow.locator('text=My Custom Board').first()).toBeVisible({
      timeout: 5000,
    });
  });
});

// ============================================================================
// Task Selection Tests
// ============================================================================

test.describe('Task Selection in Kanban', () => {
  test('clicking task card selects it', async () => {
    const sdId = await getSdId();
    const project = await createProject(sdId, 'Task Select Test', 'tsel');

    await createTask(project.id, 'Selectable Task');

    await page.waitForTimeout(1000);

    // Select project
    const projectWindow = await selectProject('Task Select Test');
    await projectWindow.waitForTimeout(2000);

    // Click on task card
    const taskCard = projectWindow.locator('text=Selectable Task').first();
    await taskCard.click();
    await projectWindow.waitForTimeout(500);

    // Task should be highlighted (selected)
    const selectedCard = projectWindow.locator('[data-selected="true"]');
    await expect(selectedCard).toBeVisible({ timeout: 5000 });
  });
});
