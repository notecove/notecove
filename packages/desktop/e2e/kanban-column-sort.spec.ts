/**
 * E2E tests for column sort configuration on Kanban boards (GH #54)
 *
 * Sets a sort in the board settings dialog, checks the cards reorder and the header summary
 * shows, scans the open sort editor with axe, then clears the sort again.
 */

import { test, expect, type Page, type ElectronApplication } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { scanPage, formatViolations } from './utils/axe-scan';

test.beforeEach(async ({ page }) => {
  await waitForEditorReady(page, { timeout: 15000 });
});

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

/** Open board settings dialog in a project window */
async function openBoardSettings(projectWindow: Page): Promise<void> {
  const settingsButton = projectWindow.locator('[aria-label="Board settings"]');
  await expect(settingsButton).toBeVisible({ timeout: 5000 });
  await settingsButton.click();

  const dialog = projectWindow.locator('[role="dialog"]');
  await expect(dialog).toBeVisible({ timeout: 5000 });
}

async function addCustomBoard(
  page: Page,
  projectId: string,
  board: {
    id: string;
    name: string;
    columns: Array<{ id: string; name: string; order: number; sort?: string }>;
  }
): Promise<void> {
  await page.evaluate(
    async ({ projectId, board }) => {
      const api = (
        window as unknown as {
          electronAPI: {
            project: {
              addBoard: (
                projectId: string,
                board: {
                  id: string;
                  name: string;
                  boardType: string;
                  columns: Array<{ id: string; name: string; order: number; sort?: string }>;
                }
              ) => Promise<void>;
            };
          };
        }
      ).electronAPI;
      await api.project.addBoard(projectId, { ...board, boardType: 'custom' });
    },
    { projectId, board }
  );
}

async function setPriority(page: Page, taskId: string, priority: number): Promise<void> {
  await page.evaluate(
    async ({ taskId, priority }) => {
      const api = (
        window as unknown as {
          electronAPI: {
            task: { updatePriority: (id: string, p: number) => Promise<unknown> };
          };
        }
      ).electronAPI;
      await api.task.updatePriority(taskId, priority);
    },
    { taskId, priority }
  );
}

test.describe('Board column sort', () => {
  test('sorting a column by priority reorders its cards, shows a summary, and can be cleared', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'Column Sort', 'CSRT');
    const states = await getProjectStates(page, projectId);
    const todo = states.find((s) => s.name === 'To Do');
    expect(todo).toBeDefined();

    // Created oldest-first, so the unsorted order is Low, High, Mid
    const low = await createTask(page, projectId, 'Sortcard Low');
    const high = await createTask(page, projectId, 'Sortcard High');
    const mid = await createTask(page, projectId, 'Sortcard Mid');
    await setPriority(page, low.id, 3);
    await setPriority(page, high.id, 1);
    await setPriority(page, mid.id, 2);

    const projectWindow = await selectProject(page, electronApp, 'Column Sort');
    const column = projectWindow.locator(`[data-testid="kanban-column-${todo?.id ?? ''}"]`);
    await expect(column.getByText('Sortcard Mid')).toBeVisible({ timeout: 10000 });
    await expect(column.getByTestId('column-sort-summary')).toHaveCount(0);

    // Set the sort
    await openBoardSettings(projectWindow);
    const dialog = projectWindow.locator('[role="dialog"]');
    await dialog.getByRole('button', { name: 'Sort cards in To Do' }).click();

    // GH #61: with no sort, the "Sort by" label must not draw over the "No sort" text
    const sortBy = dialog.getByRole('combobox', { name: 'Sort by', exact: true });
    await expect(sortBy).toContainText('No sort');
    const overlap = await sortBy.evaluate((el) => {
      const label = el
        .closest('.MuiFormControl-root')
        ?.querySelector('[data-shrink]')
        ?.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      if (!label) return null;
      return label.bottom > text.top && label.top < text.bottom;
    });
    expect(overlap, 'label overlaps the "No sort" text').toBe(false);
    // Let the Collapse animation settle (the control stops moving) before taking the screenshot
    let lastY = Number.NaN;
    await expect
      .poll(async () => {
        const y = (await sortBy.boundingBox())?.y;
        const settled = y === lastY;
        lastY = y ?? Number.NaN;
        return settled;
      })
      .toBe(true);
    // The whole dialog, since the shrunk label sits on the border above the control's own box
    // Attached to the report so a human can eyeball the layout
    await test.info().attach('sort-by-empty', {
      body: await dialog.screenshot(),
      contentType: 'image/png',
    });

    await sortBy.click();
    await projectWindow.getByRole('option', { name: 'Priority' }).click();
    await expect(dialog.getByRole('combobox', { name: 'Sort by direction' })).toContainText(
      'Highest first'
    );

    // The open sort editor must be accessible
    const violations = await scanPage(projectWindow, { include: '[role="dialog"]' });
    expect(violations, formatViolations(violations)).toEqual([]);

    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });

    // Cards are ordered highest priority first, and the header says so
    await expect(column.getByTestId('column-sort-summary')).toContainText(/sorted by priority/i, {
      timeout: 10000,
    });
    await expect(column.getByText(/^Sortcard /)).toHaveText([
      'Sortcard High',
      'Sortcard Mid',
      'Sortcard Low',
    ]);

    // Clear the sort: summary goes away
    await openBoardSettings(projectWindow);
    await dialog.getByRole('button', { name: 'Sort cards in To Do' }).click();
    await dialog.getByRole('combobox', { name: 'Sort by', exact: true }).click();
    await projectWindow.getByRole('option', { name: 'No sort' }).click();
    await dialog.locator('button:has-text("Save")').click();
    await expect(dialog).not.toBeVisible({ timeout: 5000 });
    await expect(column.getByTestId('column-sort-summary')).toHaveCount(0, { timeout: 10000 });
  });

  test('sorting a custom column by state orders cards by the project state list', async ({
    page,
    electronApp,
  }) => {
    const sdId = await getSdId(page);
    const projectId = await createProject(page, sdId, 'State Sort', 'STSRT');
    const states = await getProjectStates(page, projectId);
    const todo = states.find((s) => s.name === 'To Do');
    const doing = states.find((s) => s.name === 'Doing');
    const done = states.find((s) => s.name === 'Done');
    expect(todo && doing && done).toBeTruthy();

    // Created oldest-first, so the unsorted order is Done, Todo, Doing
    await createTask(page, projectId, 'Statecard Done', { stateId: done?.id });
    await createTask(page, projectId, 'Statecard Todo', { stateId: todo?.id });
    await createTask(page, projectId, 'Statecard Doing', { stateId: doing?.id });

    await addCustomBoard(page, projectId, {
      id: 'state-sort-board',
      name: 'State Sort Board',
      columns: [
        {
          id: 'col-all',
          name: 'All',
          order: 0,
          sort: JSON.stringify({ criteria: [{ key: 'state', direction: 'asc' }] }),
        },
      ],
    });

    const projectWindow = await selectProject(page, electronApp, 'State Sort');
    const boardChip = projectWindow.locator('text=Main Board').first();
    await expect(boardChip).toBeVisible({ timeout: 5000 });
    await boardChip.click();
    const menu = projectWindow.locator('[role="menu"]');
    await expect(menu).toBeVisible({ timeout: 5000 });
    await menu.locator('text=State Sort Board').click();

    const column = projectWindow.locator('[data-testid="kanban-column-col-all"]');
    await expect(column.getByTestId('column-sort-summary')).toContainText(/sorted by state/i, {
      timeout: 10000,
    });
    await expect(column.getByText(/^Statecard /)).toHaveText([
      'Statecard Todo',
      'Statecard Doing',
      'Statecard Done',
    ]);
  });
});
