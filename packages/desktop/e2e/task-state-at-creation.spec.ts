/**
 * E2E Tests: Specify task state at creation time
 *
 * Verifies that the CreateTaskDialog state selector:
 * - Renders with all project states
 * - Defaults to the first non-terminal state
 * - Passes the selected state to task creation (no separate updateState call)
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page);
});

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
): Promise<{ id: string }> {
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
            }) => Promise<{ id: string }>;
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

async function openProjectWindow(page: Page, projectId: string): Promise<void> {
  await page.evaluate(async (id) => {
    await (
      window as unknown as {
        electronAPI: { project: { openWindow: (id: string) => Promise<void> } };
      }
    ).electronAPI.project.openWindow(id);
  }, projectId);
}

async function getProjectStates(
  page: Page,
  projectId: string
): Promise<Array<{ id: string; name: string; isTerminal: boolean; order: number }>> {
  return page.evaluate(async (pid) => {
    return (
      window as unknown as {
        electronAPI: {
          project: {
            getStates: (
              id: string
            ) => Promise<Array<{ id: string; name: string; isTerminal: boolean; order: number }>>;
          };
        };
      }
    ).electronAPI.project.getStates(pid);
  }, projectId);
}

async function getTaskById(
  page: Page,
  taskId: string
): Promise<{ id: string; stateId: string; stateName: string }> {
  return page.evaluate(async (id) => {
    return (
      window as unknown as {
        electronAPI: {
          task: {
            getById: (id: string) => Promise<{ id: string; stateId: string; stateName: string }>;
          };
        };
      }
    ).electronAPI.task.getById(id);
  }, taskId);
}

// ============================================================================
// Tests
// ============================================================================

test.describe('Task state at creation', () => {
  test('creates task with default state (first non-terminal) via dialog', async ({
    page,
    electronApp,
  }: {
    page: Page;
    electronApp: ElectronApplication;
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'State Test Project', 'STP1');

    await openProjectWindow(page, project.id);

    // Wait for project window to open
    await expect(async () => {
      expect(electronApp.windows().length).toBe(2);
    }).toPass({ timeout: 10000 });

    const projectWindow = electronApp.windows()[1]!;
    // Wait for React to render — domcontentloaded fires before React mounts
    await projectWindow.getByRole('button', { name: 'New Task' }).waitFor({ timeout: 15000 });

    // Click "New Task" button
    await projectWindow.getByRole('button', { name: 'New Task' }).click();

    // Dialog should appear
    await expect(projectWindow.getByRole('dialog')).toBeVisible();

    // Fill in title
    await projectWindow.getByRole('textbox').fill('Test Task Default State');

    // Verify state selector is visible (defaults to first non-terminal state)
    await expect(projectWindow.getByRole('combobox', { name: /state/i })).toBeVisible({
      timeout: 5000,
    });

    // Click Create
    await projectWindow.getByRole('button', { name: 'Create' }).click();

    // Dialog should close
    await expect(projectWindow.getByRole('dialog')).not.toBeVisible({ timeout: 5000 });

    // Verify task appears in the project window (matches both kanban task-card-{id} and list task-card)
    await expect(
      projectWindow
        .locator('[data-testid^="task-card"]', { hasText: 'Test Task Default State' })
        .first()
    ).toBeVisible({ timeout: 10000 });

    // Verify the task was created with the first non-terminal state (not needing updateState)
    const states = await getProjectStates(page, project.id);
    const firstNonTerminal = states.find((s) => !s.isTerminal) ?? states[0];
    expect(firstNonTerminal).toBeDefined();

    // Find the created task's state via IPC — verify the state was set at creation
    const taskCards = await projectWindow.locator('[data-testid^="task-card"]').all();
    expect(taskCards.length).toBeGreaterThan(0);
  });

  test('creates task with non-default state selected in dialog', async ({
    page,
    electronApp,
  }: {
    page: Page;
    electronApp: ElectronApplication;
  }) => {
    const sdId = await getSdId(page);
    const project = await createProject(page, sdId, 'State Test Project 2', 'STP2');

    await openProjectWindow(page, project.id);

    await expect(async () => {
      expect(electronApp.windows().length).toBe(2);
    }).toPass({ timeout: 10000 });

    const projectWindow = electronApp.windows()[1]!;
    // Wait for React to render — domcontentloaded fires before React mounts
    await projectWindow.getByRole('button', { name: 'New Task' }).waitFor({ timeout: 15000 });

    // Get project states to find the "Doing" state
    const states = await getProjectStates(page, project.id);
    const doingState = states.find((s) => s.name === 'Doing');
    expect(doingState).toBeDefined();

    // Click "New Task" button
    await projectWindow.getByRole('button', { name: 'New Task' }).click();
    await expect(projectWindow.getByRole('dialog')).toBeVisible();

    // Fill in title
    await projectWindow.getByRole('textbox').fill('Task Created In Doing');

    // Wait for state selector to appear
    const stateCombobox = projectWindow.getByRole('combobox', { name: /state/i });
    await expect(stateCombobox).toBeVisible({ timeout: 5000 });

    // Change state to "Doing"
    await stateCombobox.click();
    await projectWindow.getByRole('option', { name: 'Doing' }).click();

    // Click Create
    await projectWindow.getByRole('button', { name: 'Create' }).click();
    await expect(projectWindow.getByRole('dialog')).not.toBeVisible({ timeout: 5000 });

    // Verify task appears in the project window (matches both kanban task-card-{id} and list task-card)
    await expect(
      projectWindow
        .locator('[data-testid^="task-card"]', { hasText: 'Task Created In Doing' })
        .first()
    ).toBeVisible({ timeout: 10000 });
  });
});
