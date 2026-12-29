/**
 * E2E Tests: Project Window Lifecycle
 *
 * Tests project window opening, focusing, persistence, and multi-window behavior
 */

import { test, expect, electron, type ElectronApplication, type Page } from './fixtures';
import { MAIN_PATH } from './fixtures';
import { mkdtempSync, rmSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  waitForEditorReady,
  waitForAppReady,
  KEYBOARD_SETTLE,
  SD_INIT_SETTLE,
} from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  // Wait for app to be ready
  await waitForEditorReady(page, { timeout: 15000 });
});

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Find the main (non-project) window after a relaunch. `electronApp.firstWindow()`
 * races against window-restoration order: when a project window is also restored,
 * it can resolve before the main window, causing callers that expect the main
 * window's editor to time out. Both main and project windows set `windowId=` in
 * their URL hash as soon as they're created (see window-manager.ts), so polling
 * for a window with `windowId=` but without `projectWindow=` is deterministic
 * regardless of restoration order.
 */
async function waitForMainWindow(app: ElectronApplication, timeout = 15000): Promise<Page> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const mainWindow = app
      .windows()
      .find((win) => win.url().includes('windowId=') && !win.url().includes('projectWindow='));
    if (mainWindow) {
      return mainWindow;
    }
    if (Date.now() > deadline) {
      throw new Error('Timed out waiting for the main (non-project) window to appear');
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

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
            openWindow: (projectId: string) => Promise<void>;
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

async function openProjectWindow(page: Page, projectId: string): Promise<void> {
  await page.evaluate(async (id) => {
    await (
      window as unknown as {
        electronAPI: { project: { openWindow: (id: string) => Promise<void> } };
      }
    ).electronAPI.project.openWindow(id);
  }, projectId);
}

async function openWindowWithTask(page: Page, projectId: string, taskId: string): Promise<void> {
  await page.evaluate(
    async ({ projectId, taskId }) => {
      await (
        window as unknown as {
          electronAPI: {
            project: { openWindowWithTask: (projectId: string, taskId: string) => Promise<void> };
          };
        }
      ).electronAPI.project.openWindowWithTask(projectId, taskId);
    },
    { projectId, taskId }
  );
}

async function createTask(
  page: Page,
  projectId: string,
  title: string
): Promise<{ id: string; title: string; stateId: string }> {
  return page.evaluate(
    async ({ projectId, title }) => {
      return (
        window as unknown as {
          electronAPI: {
            task: {
              create: (input: { projectId: string; title: string }) => Promise<{
                id: string;
                title: string;
                stateId: string;
              }>;
            };
          };
        }
      ).electronAPI.task.create({ projectId, title });
    },
    { projectId, title }
  );
}

async function addCustomBoard(
  page: Page,
  projectId: string,
  name: string
): Promise<{ id: string; name: string }> {
  return page.evaluate(
    async ({ projectId, name }) => {
      const api = window as unknown as {
        electronAPI: {
          project: {
            addBoard: (
              projectId: string,
              board: { id: string; name: string; boardType: string; columns: unknown[] }
            ) => Promise<void>;
          };
        };
      };
      const board = { id: crypto.randomUUID(), name, boardType: 'custom', columns: [] };
      await api.electronAPI.project.addBoard(projectId, board);
      return board;
    },
    { projectId, name }
  );
}

async function getBoardCount(page: Page, projectId: string): Promise<number> {
  return page.evaluate(async (id) => {
    const api = window as unknown as {
      electronAPI: { project: { getBoards: (projectId: string) => Promise<unknown[]> } };
    };
    const boards = await api.electronAPI.project.getBoards(id);
    return boards.length;
  }, projectId);
}

async function waitForBoards(page: Page, projectId: string): Promise<void> {
  // Wait for the project to have at least one board (board creation is async)
  await expect(async () => {
    expect(await getBoardCount(page, projectId)).toBeGreaterThan(0);
  }).toPass({ timeout: 5000 });
}

/**
 * Relaunch the app against the same userData directory and return both the
 * relaunched ElectronApplication and the restored project window (not the
 * main window). Used by the Project Window Persistence tests below, which
 * all follow the same close/relaunch/find-the-project-window shape.
 */
async function relaunchAndFindProjectWindow(
  testUserDataDir: string
): Promise<{ app: ElectronApplication; projectWindow: Page }> {
  const app = await electron.launch({
    args: [MAIN_PATH, `--user-data-dir=${testUserDataDir}`],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      E2E_HEADLESS: '1',
      E2E_SUPPRESS_STARTUP_TIPS: '1',
    },
    timeout: 60000,
  });

  const relaunchedPage = await waitForMainWindow(app);
  await waitForAppReady(relaunchedPage, { timeout: 30000 });

  // Wait for project window restoration
  await expect(async () => {
    expect(app.windows().length).toBeGreaterThanOrEqual(2);
  }).toPass({ timeout: 15000 });

  const projectWindow = app.windows().find((win) => win.url().includes('projectWindow='));
  if (!projectWindow) {
    throw new Error('Project window was not restored after relaunch');
  }
  await projectWindow.waitForLoadState('domcontentloaded');

  return { app, projectWindow };
}

// ============================================================================
// Tests
// ============================================================================

test.describe('Project Window Lifecycle', () => {
  test('should open a project window when clicking a project', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Project 1', 'PROJ1');

    // Open project window via API
    await openProjectWindow(page, project.id);

    // Verify a new window was created
    await expect(async () => {
      expect(electronApp.windows().length).toBe(2);
    }).toPass({ timeout: 10000 });

    // Get the project window
    const windows = electronApp.windows();
    const projectWindow = windows[1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Close project window
    await projectWindow.close();
  });

  test('should focus existing window when clicking same project again', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Focus Project', 'FOCUS');

    // Open project window
    await openProjectWindow(page, project.id);

    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windowsAfterFirstClick = electronApp.windows();
    const initialWindowCount = windowsAfterFirstClick.length;

    // Open the same project again
    await openProjectWindow(page, project.id);

    // Brief settle to ensure no spurious window opens — no observable signal
    await page.waitForTimeout(KEYBOARD_SETTLE);
    const windowsAfterSecondClick = electronApp.windows();
    expect(windowsAfterSecondClick.length).toBe(initialWindowCount);

    // Close project window
    const projectWindow = windowsAfterFirstClick[windowsAfterFirstClick.length - 1];
    await projectWindow.close();
  });

  test('should allow multiple project windows to be open simultaneously', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const initialWindows = electronApp.windows();
    const initialCount = initialWindows.length;

    // Create and open first project
    const project1 = await createProject(page, sdId, 'Multi Window Project 1', 'MW1');
    await openProjectWindow(page, project1.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBe(initialCount + 1);
    }).toPass({ timeout: 10000 });

    // Create and open second project
    const project2 = await createProject(page, sdId, 'Multi Window Project 2', 'MW2');
    await openProjectWindow(page, project2.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBe(initialCount + 2);
    }).toPass({ timeout: 10000 });

    // Create and open third project
    const project3 = await createProject(page, sdId, 'Multi Window Project 3', 'MW3');
    await openProjectWindow(page, project3.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBe(initialCount + 3);
    }).toPass({ timeout: 10000 });

    // Verify we have 4 windows: main + 3 project windows
    const windows = electronApp.windows();
    expect(windows.length).toBe(initialCount + 3);

    // Close all project windows
    for (let i = initialCount; i < windows.length; i++) {
      await windows[i].close();
    }
  });

  test('should select task and show detail panel in right pane', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Task Selection', 'TASK');

    // Wait for board to be created (happens async after project creation)
    await waitForBoards(page, project.id);

    // Create a task
    await createTask(page, project.id, 'Test Task Detail');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Wait for task card to appear (board needs time to load tasks)
    // Note: task cards have IDs like "task-card-${taskId}", so we need to match the prefix
    const taskCard = projectWindow.locator('[data-testid^="task-card-"]').first();
    await taskCard.waitFor({ state: 'visible', timeout: 15000 });

    // Click on the task
    await taskCard.click();

    // Verify task detail panel is visible in right pane
    // The empty state message should be gone
    const emptyState = projectWindow.locator('text=Select a task to view details');
    await expect(emptyState).not.toBeVisible();

    // Close project window
    await projectWindow.close();
  });

  test('respects checkboxAutoReorder=false in a task description editor (gh#110)', async ({
    page,
    electronApp,
  }) => {
    // Regression test for gh#110: completing a checklist item in a Project
    // Window's task description editor moved it to the bottom of the list
    // even when the "Auto-reorder completed checklist items" setting was
    // turned off, because the Project Window's React tree never mounted
    // CheckboxSettingsProvider, so the editor's checkbox click handler fell
    // back to the module's hard-coded default (true) instead of the real
    // persisted setting.
    await page.evaluate(async () => {
      await (
        window as unknown as {
          electronAPI: { appState: { set: (key: string, value: string) => Promise<void> } };
        }
      ).electronAPI.appState.set('checkboxAutoReorder', 'false');
    });

    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Checkbox Reorder Setting', 'CBRO');
    await waitForBoards(page, project.id);
    const task = await createTask(page, project.id, 'Checklist Task');

    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    const taskCard = projectWindow.locator(`[data-testid="task-card-${task.id}"]`);
    await taskCard.waitFor({ state: 'visible', timeout: 15000 });
    await taskCard.click();

    const descriptionEditor = projectWindow
      .locator('[data-testid="task-description-box"] .ProseMirror')
      .first();
    await descriptionEditor.click();
    await projectWindow.keyboard.type('- [] First');
    await projectWindow.keyboard.press('Enter');
    await projectWindow.keyboard.type('[] Second');
    await projectWindow.keyboard.press('Enter');
    await projectWindow.keyboard.type('[] Third');

    const taskItems = descriptionEditor.locator('li[data-type="taskItem"]');
    await expect(taskItems).toHaveCount(3);

    // Complete the first item. With auto-reorder off, it must stay first.
    await taskItems.first().locator('.task-checkbox-wrapper').click();

    const itemsAfterClick = descriptionEditor.locator('li[data-type="taskItem"]');
    await expect(itemsAfterClick.first()).toContainText('First');
    await expect(itemsAfterClick.first()).toHaveAttribute('data-checked', 'checked');
    await expect(itemsAfterClick.nth(1)).toContainText('Second');
    await expect(itemsAfterClick.nth(2)).toContainText('Third');

    await projectWindow.close();
  });

  test('respects linkDisplayPreference=none in a task description editor (gh#110 related gap)', async ({
    page,
    electronApp,
  }) => {
    // Related gap found while fixing gh#110: LinkDisplayPreferenceProvider is
    // also never mounted in a Project Window, so getCurrentLinkDisplayPreference()
    // falls back to its hard-coded 'unfurl' default instead of the persisted
    // setting when a link's displayMode is baked in at creation time.
    await page.evaluate(async () => {
      await (
        window as unknown as {
          electronAPI: { appState: { set: (key: string, value: string) => Promise<void> } };
        }
      ).electronAPI.appState.set('linkDisplayPreference', 'none');
    });

    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Link Display Setting', 'LDPS');
    await waitForBoards(page, project.id);
    const task = await createTask(page, project.id, 'Link Task');

    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    const taskCard = projectWindow.locator(`[data-testid="task-card-${task.id}"]`);
    await taskCard.waitFor({ state: 'visible', timeout: 15000 });
    await taskCard.click();

    const descriptionEditor = projectWindow
      .locator('[data-testid="task-description-box"] .ProseMirror')
      .first();
    await descriptionEditor.click();
    await projectWindow.keyboard.type('AB https://example.com CD');
    await projectWindow.waitForTimeout(KEYBOARD_SETTLE);

    // With linkDisplayPreference='none', WebLink.ts's displayModeBakeInPlugin bakes
    // in the mark-level displayMode 'link' (its term for "plain text link, no
    // decoration") -- not the string 'none' itself, which is only the user-facing
    // preference value. See WebLink.ts's bake-in plugin: preference 'none'/'secure'
    // always maps to mark displayMode 'link'.
    const link = descriptionEditor.locator('a.web-link').first();
    await expect(link).toHaveAttribute('data-display-mode', 'link', { timeout: 5000 });
    await expect(link).toBeVisible();

    await projectWindow.close();
  });

  test('back/forward buttons navigate between selected tasks in detail panel', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Task Nav', 'TNAV');

    // Wait for board to be created (happens async after project creation)
    await waitForBoards(page, project.id);

    // Create two tasks to navigate between
    const taskA = await createTask(page, project.id, 'Nav Task A');
    const taskB = await createTask(page, project.id, 'Nav Task B');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    const backButton = projectWindow.locator('[data-testid="nav-back-button"]');
    const forwardButton = projectWindow.locator('[data-testid="nav-forward-button"]');
    const detailPanel = projectWindow.locator('[data-testid="task-detail-panel"]');

    // Select task A first
    const taskACard = projectWindow.locator(`[data-testid="task-card-${taskA.id}"]`);
    await taskACard.waitFor({ state: 'visible', timeout: 15000 });
    await taskACard.click();
    await expect(detailPanel.getByText('Nav Task A', { exact: true })).toBeVisible();
    await expect(backButton).toBeDisabled();
    await expect(forwardButton).toBeDisabled();

    // Select task B — back should now be enabled (history has task A behind us)
    const taskBCard = projectWindow.locator(`[data-testid="task-card-${taskB.id}"]`);
    await taskBCard.click();
    await expect(detailPanel.getByText('Nav Task B', { exact: true })).toBeVisible();
    await expect(backButton).toBeEnabled();
    await expect(forwardButton).toBeDisabled();

    // Go back — should return to task A, and forward becomes available
    await backButton.click();
    await expect(detailPanel.getByText('Nav Task A', { exact: true })).toBeVisible();
    await expect(backButton).toBeDisabled();
    await expect(forwardButton).toBeEnabled();

    // Go forward — should return to task B
    await forwardButton.click();
    await expect(detailPanel.getByText('Nav Task B', { exact: true })).toBeVisible();
    await expect(backButton).toBeEnabled();
    await expect(forwardButton).toBeDisabled();

    // Close project window
    await projectWindow.close();
  });

  test('should toggle between Kanban and List view modes', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test View Toggle', 'VIEW');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Find and click the view toggle button
    const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
    await expect(viewToggle).toBeVisible({ timeout: 10000 });

    // Toggle to list view
    await viewToggle.click();

    // Toggle back to Kanban
    await viewToggle.click();

    // Close project window
    await projectWindow.close();
  });
});

test.describe('Project Window - Go to Ticket Navigation', () => {
  test('opens a brand-new project window with the target task selected (not just the board)', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Go To Ticket New Window', 'GTTN');
    await waitForBoards(page, project.id);
    const task = await createTask(page, project.id, 'Go To Ticket Target');

    const initialWindows = electronApp.windows();
    const initialCount = initialWindows.length;

    // Simulates clicking "Go to ticket" on an unfurl card when no window/tab
    // for this project is open yet.
    await openWindowWithTask(page, project.id, task.id);

    await expect(async () => {
      expect(electronApp.windows().length).toBe(initialCount + 1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    const detailPanel = projectWindow.locator('[data-testid="task-detail-panel"]');
    await expect(detailPanel.getByText('Go To Ticket Target', { exact: true })).toBeVisible({
      timeout: 10000,
    });
    await expect(projectWindow.getByText('Task not found')).not.toBeVisible();

    await projectWindow.close();
  });

  test('switches the task shown in an already-open project window', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Go To Ticket Existing Window', 'GTTE');
    await waitForBoards(page, project.id);
    const taskA = await createTask(page, project.id, 'Go To Ticket First');
    const taskB = await createTask(page, project.id, 'Go To Ticket Second');

    const initialCount = electronApp.windows().length;

    // First navigation creates the window.
    await openWindowWithTask(page, project.id, taskA.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBe(initialCount + 1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    const detailPanel = projectWindow.locator('[data-testid="task-detail-panel"]');
    await expect(detailPanel.getByText('Go To Ticket First', { exact: true })).toBeVisible({
      timeout: 10000,
    });

    // Second navigation reuses the existing window/tab and must switch tasks.
    await openWindowWithTask(page, project.id, taskB.id);

    expect(electronApp.windows().length).toBe(initialCount + 1);
    await expect(detailPanel.getByText('Go To Ticket Second', { exact: true })).toBeVisible({
      timeout: 10000,
    });
    await expect(projectWindow.getByText('Task not found')).not.toBeVisible();

    await projectWindow.close();
  });
});

test.describe('Project Window — Print (gh#104)', () => {
  test('Cmd+P opens a print preview for the selected task', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Print Test Project', 'PRINT');
    await waitForBoards(page, project.id);
    const task = await createTask(page, project.id, 'Print Target Task');

    await openWindowWithTask(page, project.id, task.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    const detailPanel = projectWindow.locator('[data-testid="task-detail-panel"]');
    await expect(detailPanel.getByText('Print Target Task', { exact: true })).toBeVisible({
      timeout: 10000,
    });

    // Send menu:print only to the ProjectWindow (mirrors how the OS native menu
    // targets whichever window is focused — here, the ProjectWindow we just opened).
    const printWindowPromise = electronApp.waitForEvent('window', { timeout: 15000 });
    await electronApp.evaluate(({ BrowserWindow }) => {
      const projectWin = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().includes('projectWindow=')
      );
      projectWin?.webContents.send('menu:print');
    });
    const printWindow = await printWindowPromise;
    await printWindow.waitForLoadState('domcontentloaded');

    await expect(
      printWindow.getByRole('heading', { level: 2, name: 'Print Target Task' })
    ).toBeVisible({ timeout: 10000 });

    await printWindow.close();
    await projectWindow.close();
  });
});

test.describe('Project Window Search', () => {
  test('should show search input in project window header', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Search Input', 'SRCH');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Verify search input exists
    const searchInput = projectWindow.locator('[placeholder="Search tasks..."]');
    await expect(searchInput).toBeVisible({ timeout: 10000 });

    // Close project window
    await projectWindow.close();
  });

  test('should filter tasks by search query', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Search Filter', 'FILT');

    // Wait for board to be created
    await waitForBoards(page, project.id);

    // Create tasks with distinct names
    await createTask(page, project.id, 'Apple Task');
    await createTask(page, project.id, 'Banana Task');
    await createTask(page, project.id, 'Cherry Task');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Wait for all tasks to appear
    await projectWindow
      .locator('[data-testid^="task-card-"]')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });

    // Count initial tasks
    await expect(async () => {
      const count = await projectWindow.locator('[data-testid^="task-card-"]').count();
      expect(count).toBe(3);
    }).toPass({ timeout: 10000 });

    // Search for "Apple"
    const searchInput = projectWindow.locator('[placeholder="Search tasks..."]');
    await searchInput.fill('Apple');
    // Search debounce settle — no observable signal for debounce completion
    await projectWindow.waitForTimeout(500);

    // Should show only Apple task
    const filteredTaskCount = await projectWindow.locator('[data-testid^="task-card-"]').count();
    expect(filteredTaskCount).toBe(1);

    // Verify it's the Apple task
    const taskCard = projectWindow.locator('[data-testid^="task-card-"]').first();
    await expect(taskCard).toContainText('Apple Task');

    // Close project window
    await projectWindow.close();
  });

  test('should clear search and show all tasks', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Clear Search', 'CLR');

    // Wait for board to be created
    await waitForBoards(page, project.id);

    // Create tasks
    await createTask(page, project.id, 'First Task');
    await createTask(page, project.id, 'Second Task');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Wait for tasks to appear
    await projectWindow
      .locator('[data-testid^="task-card-"]')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });

    // Search for "First"
    const searchInput = projectWindow.locator('[placeholder="Search tasks..."]');
    await searchInput.fill('First');

    // Should show only 1 task
    await expect(async () => {
      expect(await projectWindow.locator('[data-testid^="task-card-"]').count()).toBe(1);
    }).toPass({ timeout: 5000 });

    // Clear search using clear button
    const clearButton = projectWindow.locator('[aria-label="Clear search"]');
    await clearButton.click();

    // Should show all tasks again
    await expect(async () => {
      expect(await projectWindow.locator('[data-testid^="task-card-"]').count()).toBe(2);
    }).toPass({ timeout: 5000 });

    // Close project window
    await projectWindow.close();
  });

  test('should show "No matching tasks" when search finds nothing', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test No Results', 'NORES');

    // Wait for board to be created
    await waitForBoards(page, project.id);

    // Create a task
    await createTask(page, project.id, 'Only Task');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Wait for task to appear
    await projectWindow
      .locator('[data-testid^="task-card-"]')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });

    // Search for something that doesn't exist
    const searchInput = projectWindow.locator('[placeholder="Search tasks..."]');
    await searchInput.fill('nonexistent123');

    // Should show "No matching tasks" message
    await expect(projectWindow.locator('text=No matching tasks')).toBeVisible();

    // Close project window
    await projectWindow.close();
  });

  test('should preserve search query when toggling view modes', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Search View Toggle', 'SVTOG');

    // Wait for board to be created
    await waitForBoards(page, project.id);

    // Create tasks
    await createTask(page, project.id, 'Target Task');
    await createTask(page, project.id, 'Other Task');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Wait for tasks to appear
    await projectWindow
      .locator('[data-testid^="task-card-"]')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });

    // Search for "Target"
    const searchInput = projectWindow.locator('[placeholder="Search tasks..."]');
    await searchInput.fill('Target');
    // Search debounce settle — no observable signal for debounce completion
    await projectWindow.waitForTimeout(500);

    // Toggle to list view
    const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
    await viewToggle.click();

    // Verify search query is still in input
    await expect(searchInput).toHaveValue('Target');

    // Verify only target task is shown (list view uses data-testid="task-card" without ID suffix)
    await expect(projectWindow.locator('[data-testid^="task-card"]')).toHaveCount(1, {
      timeout: 10000,
    });

    // Close project window
    await projectWindow.close();
  });
});

test.describe('Project Window Persistence', () => {
  // Each test closes the fixture app, relaunches, and verifies persisted state.
  // beforeEach (15s) + setup (10s) + close (5s) + relaunch (60s) + verify (15s) = ~105s minimum.
  test.setTimeout(180000);

  test('should restore window position and size across app restart', async ({
    page,
    electronApp,
    testUserDataDir,
  }) => {
    test.setTimeout(180000); // app close + relaunch + restore can exceed 90 s under load
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Window Persistence', 'PERS');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Opening a project window natively tabs it onto its opener (main window). This
    // test exercises standalone bounds persistence, so tear the project window out
    // of that tab group first — otherwise, now that tab groups are restored across
    // restart (gh#88), the project window would come back sharing the group's frame
    // instead of its own resized bounds. Mirrors the pattern in
    // tab-switch-shortcut.spec.ts (tearing a tab out via moveTabToNewWindow(), then
    // emitting 'focus' ourselves since the app isn't the frontmost OS app under
    // Playwright and never gets the real focus event moveTabToNewWindow() would
    // otherwise trigger).
    await electronApp.evaluate(({ BrowserWindow }) => {
      const wins = BrowserWindow.getAllWindows();
      const projectWin = wins.find((w) => w.webContents.getURL().includes('projectWindow='));
      projectWin?.moveTabToNewWindow();
      projectWin?.emit('focus');
    });

    // Resize the window using setBounds (changes actual window size, not just viewport)
    const newBounds = { x: 100, y: 100, width: 1000, height: 700 };
    await electronApp.evaluate(async ({ BrowserWindow }, bounds) => {
      const wins = BrowserWindow.getAllWindows();
      // Find the project window (not the main window)
      const projectWin = wins.find((w) => w.webContents.getURL().includes('projectWindow='));
      if (projectWin) {
        projectWin.setBounds(bounds as Electron.Rectangle);
      }
    }, newBounds);
    // Wait for window state to be saved to disk — no observable signal
    await projectWindow.waitForTimeout(SD_INIT_SETTLE);

    // Close the app (this should save window state)
    await electronApp.close();

    const { app: relaunchedApp } = await relaunchAndFindProjectWindow(testUserDataDir);

    try {
      // Verify the window size was persisted (within reasonable margin)
      const restoredBounds = await relaunchedApp.evaluate(async ({ BrowserWindow }) => {
        const wins = BrowserWindow.getAllWindows();
        const projectWin = wins.find((w) => w.webContents.getURL().includes('projectWindow='));
        return projectWin ? projectWin.getBounds() : null;
      });

      expect(restoredBounds).toBeDefined();
      if (restoredBounds) {
        // Allow small margin for timing/rounding
        expect(Math.abs(restoredBounds.width - 1000)).toBeLessThan(50);
        expect(Math.abs(restoredBounds.height - 700)).toBeLessThan(50);
      }
    } finally {
      await relaunchedApp.close().catch(() => {});
    }
  });

  test('should restore view mode preference across app restart', async ({
    page,
    electronApp,
    testUserDataDir,
  }) => {
    test.setTimeout(180000); // app close + relaunch + restore can exceed 90 s under load
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test View Mode Persistence', 'VPERS');

    // Open project window
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Toggle to list view
    const viewToggle = projectWindow.locator('[aria-label="Toggle view mode"]');
    await expect(viewToggle).toBeVisible({ timeout: 10000 });
    await viewToggle.click();
    // Wait for view mode preference to be saved to disk — no observable signal
    await projectWindow.waitForTimeout(SD_INIT_SETTLE);

    // Close the app (this should save view mode preference)
    await electronApp.close();

    const { app: relaunchedApp, projectWindow: restoredProjectWindow } =
      await relaunchAndFindProjectWindow(testUserDataDir);

    try {
      // Verify list view toggle button exists (view mode was persisted)
      const restoredViewToggle = restoredProjectWindow.locator('[aria-label="Toggle view mode"]');
      await expect(restoredViewToggle).toBeVisible();
    } finally {
      await relaunchedApp.close().catch(() => {});
    }
  });

  test('should restore selected board across app restart (gh#115)', async ({
    page,
    electronApp,
    testUserDataDir,
  }) => {
    test.setTimeout(180000); // app close + relaunch + restore can exceed 90 s under load
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Test Board Persistence', 'BPERS');

    // Open project window and wait for the default board to be created
    await openProjectWindow(page, project.id);
    await expect(async () => {
      expect(electronApp.windows().length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });
    await waitForBoards(page, project.id);

    const windows = electronApp.windows();
    const projectWindow = windows[windows.length - 1];
    await projectWindow.waitForLoadState('domcontentloaded');

    // Add a second board and select it via the board switcher
    const secondBoard = await addCustomBoard(page, project.id, 'Second Board');

    const boardChip = projectWindow.locator('[data-testid="board-selector-chip"]');
    await expect(boardChip).toBeVisible({ timeout: 10000 });
    await boardChip.click();
    await projectWindow.getByRole('menuitem', { name: secondBoard.name }).click();
    await expect(boardChip).toHaveText(secondBoard.name);

    // Wait for the board selection preference to be saved to disk — no observable signal
    await projectWindow.waitForTimeout(SD_INIT_SETTLE);

    // Close the app (this should have already saved the selection)
    await electronApp.close();

    const { app: relaunchedApp, projectWindow: restoredProjectWindow } =
      await relaunchAndFindProjectWindow(testUserDataDir);

    try {
      // Verify the board switcher shows the previously selected board (not the default)
      const restoredBoardChip = restoredProjectWindow.locator(
        '[data-testid="board-selector-chip"]'
      );
      await expect(restoredBoardChip).toBeVisible({ timeout: 10000 });
      await expect(restoredBoardChip).toHaveText(secondBoard.name);
    } finally {
      await relaunchedApp.close().catch(() => {});
    }
  });

  test('should purge archived project and free slug for reuse', async ({ page }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Purge Test Project', 'PURG');

    // Wait for board to be created
    await waitForBoards(page, project.id);

    // Create some tasks in the project
    await createTask(page, project.id, 'Purge Task 1');
    await createTask(page, project.id, 'Purge Task 2');
    await createTask(page, project.id, 'Purge Task 3');

    // Archive the project first (required before purge)
    await page.evaluate(async (projectId) => {
      await (
        window as unknown as {
          electronAPI: { project: { delete: (id: string) => Promise<void> } };
        }
      ).electronAPI.project.delete(projectId);
    }, project.id);

    // Purge the archived project
    const deletedCount = await page.evaluate(async (projectId) => {
      return (
        window as unknown as {
          electronAPI: { project: { purge: (id: string) => Promise<number> } };
        }
      ).electronAPI.project.purge(projectId);
    }, project.id);

    expect(deletedCount).toBe(3);

    // Verify the project is completely gone (not just archived)
    const projectAfterPurge = await page.evaluate(async (projectId) => {
      return (
        window as unknown as {
          electronAPI: {
            project: { get: (id: string) => Promise<unknown | null> };
          };
        }
      ).electronAPI.project.get(projectId);
    }, project.id);

    expect(projectAfterPurge).toBeNull();

    // Verify the slug is reusable by creating a new project with the same slug
    const newProject = await createProject(page, sdId, 'Reused Slug Project', 'PURG');
    expect(newProject.slugPrefix).toBe('PURG');
  });

  test('should close project window when its SD is removed', async ({ page, electronApp }) => {
    // Create a second SD at a temp directory
    const secondSdPath = mkdtempSync(join(tmpdir(), 'notecove-e2e-second-sd-'));
    mkdirSync(secondSdPath, { recursive: true });

    const secondSdId = await page.evaluate(async (sdPath: string) => {
      return (
        window as unknown as {
          electronAPI: { sd: { create: (n: string, p: string) => Promise<string> } };
        }
      ).electronAPI.sd.create('Second SD', sdPath);
    }, secondSdPath);

    // Wait for SD initialization
    await expect(async () => {
      const sds = await page.evaluate(() => (window as any).electronAPI.sd.list());
      expect(sds.length).toBeGreaterThan(1);
    }).toPass({ timeout: 10000 });

    // Create a project in the second SD
    const project = await createProject(page, secondSdId, 'SD Removal Test Project', 'SDRM');

    // Open a project window for it
    await openProjectWindow(page, project.id);

    // Verify project window is open (main + project)
    await expect(async () => {
      expect(electronApp.windows().length).toBe(2);
    }).toPass({ timeout: 10000 });
    let windows = electronApp.windows();

    // Remove (delete) the second SD
    await page.evaluate(async (sdId: string) => {
      await (
        window as unknown as { electronAPI: { sd: { delete: (id: string) => Promise<void> } } }
      ).electronAPI.sd.delete(sdId);
    }, secondSdId);

    // Verify the project window was closed
    await expect(async () => {
      expect(electronApp.windows().length).toBe(1);
    }).toPass({ timeout: 15000 });
    windows = electronApp.windows();

    // Cleanup second SD directory
    try {
      rmSync(secondSdPath, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  test('should close project window when project is archived', async ({ page, electronApp }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'Archive Test Project', 'ARCHP');

    // Open project window
    await openProjectWindow(page, project.id);

    // Verify project window is open
    await expect(async () => {
      expect(electronApp.windows().length).toBe(2);
    }).toPass({ timeout: 10000 });
    let windows = electronApp.windows();

    // Archive the project (soft delete) via IPC from the main window
    await page.evaluate(async (projectId) => {
      await (
        window as unknown as {
          electronAPI: { project: { delete: (id: string) => Promise<void> } };
        }
      ).electronAPI.project.delete(projectId);
    }, project.id);

    // Verify project window was closed
    await expect(async () => {
      expect(electronApp.windows().length).toBe(1);
    }).toPass({ timeout: 15000 });
    windows = electronApp.windows();
  });
});
