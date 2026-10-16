/**
 * E2E tests verifying that project states/types added through the CLI server
 * show up live in an open project window (GH #46).
 *
 * Chain under test: PATCH /cli/projects/:slug → broadcastToAll('project.modified',
 * { project, sdId }) → preload onUpdated → useProjectStates / useProjectTypes →
 * DOM update. Remote sync delivers the same event (without a project object);
 * that shape is covered by hooks/__tests__/useProjectConfig.test.ts.
 *
 * Boards (GH #51): PATCH addBoard/updateBoard/addColumn/removeBoard →
 * broadcastToAll('project:board*') → useProjectBoards.loadBoards → board selector/columns.
 */

import { test, expect } from './fixtures';
import { waitForEditorReady } from './utils/e2e-wait-helpers';
import { cliRequest, getTestSocketPath } from './cross-machine-sync-helpers';

test.describe.serial('CLI project config live update', () => {
  test.setTimeout(120000);

  test('CLI addState and addType appear live in the open project window', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const instanceName = `cli-live-config-${testId}`;
    const socketPath = getTestSocketPath(instanceName);

    const inst = await launchInstance({ name: instanceName, timeout: 60000 });
    await waitForEditorReady(inst.window, { timeout: 30000 });

    const sdId = await inst.window.evaluate(async () => {
      return (
        window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
      ).electronAPI.sd
        .list()
        .then((sds) => sds[0]!.id);
    });

    const project = await inst.window.evaluate(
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
      { sdId, name: 'CLI Live Config Test', slugPrefix: 'clcf' }
    );

    await inst.window.evaluate(async (projectId) => {
      await (
        window as unknown as {
          electronAPI: {
            task: { create: (i: { projectId: string; title: string }) => Promise<unknown> };
          };
        }
      ).electronAPI.task.create({ projectId, title: 'Config Live Task' });
    }, project.id);

    // Open the project window
    const projectItem = inst.window.locator('text=CLI Live Config Test').first();
    await expect(projectItem).toBeVisible({ timeout: 10000 });
    await projectItem.click();
    // OS window creation: no observable signal for Electron BrowserWindow spawn
    await inst.window.waitForTimeout(1000);
    const windows = inst.app.windows();
    const projectWindow = windows[windows.length - 1]!;
    await projectWindow.waitForLoadState('domcontentloaded');

    const newStateId = `state-live-${testId}`;
    const column = projectWindow.locator(`[data-testid="kanban-column-${newStateId}"]`);
    await expect(projectWindow.locator('[data-testid^="kanban-column-"]').first()).toBeVisible({
      timeout: 10000,
    });
    await expect(column).toHaveCount(0);

    // CLI: add a state
    const stateRes = await cliRequest(socketPath, 'PATCH', `/cli/projects/${project.slugPrefix}`, {
      operation: 'addState',
      state: { id: newStateId, name: 'Live Review', color: '#8B5CF6', isTerminal: false },
    });
    expect(stateRes.statusCode).toBe(200);

    // The new column appears without any reload
    await expect(column).toBeVisible({ timeout: 20000 });

    // CLI: add a type
    const typeRes = await cliRequest(socketPath, 'PATCH', `/cli/projects/${project.slugPrefix}`, {
      operation: 'addType',
      type: { id: `type-live-${testId}`, name: 'Live Bug' },
    });
    expect(typeRes.statusCode).toBe(200);

    // The new type is offered in the task pane's Type dropdown
    await projectWindow
      .locator('[data-testid^="task-card"]', { hasText: 'Config Live Task' })
      .first()
      .click();
    await projectWindow.getByLabel('Type').first().click();
    await expect(projectWindow.getByRole('option', { name: /Live Bug/ })).toBeVisible({
      timeout: 20000,
    });
  });
  test('CLI board operations appear live in the open project window', async ({
    launchInstance,
  }) => {
    const testId = Date.now().toString();
    const instanceName = `cli-live-board-${testId}`;
    const socketPath = getTestSocketPath(instanceName);

    const inst = await launchInstance({ name: instanceName, timeout: 60000 });
    await waitForEditorReady(inst.window, { timeout: 30000 });

    const sdId = await inst.window.evaluate(async () => {
      return (
        window as unknown as { electronAPI: { sd: { list: () => Promise<{ id: string }[]> } } }
      ).electronAPI.sd
        .list()
        .then((sds) => sds[0]!.id);
    });
    const project = await inst.window.evaluate(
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
      { sdId, name: 'CLI Live Board Test', slugPrefix: 'clbd' }
    );

    const projectItem = inst.window.locator('text=CLI Live Board Test').first();
    await expect(projectItem).toBeVisible({ timeout: 10000 });
    await projectItem.click();
    // OS window creation: no observable signal for Electron BrowserWindow spawn
    await inst.window.waitForTimeout(1000);
    const windows = inst.app.windows();
    const projectWindow = windows[windows.length - 1]!;
    await projectWindow.waitForLoadState('domcontentloaded');
    await expect(projectWindow.locator('text=Main Board').first()).toBeVisible({ timeout: 10000 });

    const patch = (body: Record<string, unknown>) =>
      cliRequest(socketPath, 'PATCH', `/cli/projects/${project.slugPrefix}`, body);
    const openMenu = async () => {
      await projectWindow.locator('.MuiChip-root').first().click();
      return projectWindow.locator('[role="menu"]');
    };

    // CLI: create a custom board with a filtered column
    const addRes = await patch({
      operation: 'addBoard',
      board: {
        name: 'Live Triage',
        boardType: 'custom',
        columns: [{ name: 'Live Urgent', filter: { priorities: [1, 2] } }],
      },
    });
    expect(addRes.statusCode).toBe(200);
    const boardId = (addRes.body as { board: { id: string } }).board.id;

    // The new board shows up in the selector without a reload; selecting it shows its column
    let menu = await openMenu();
    await expect(menu.locator('text=Live Triage')).toBeVisible({ timeout: 20000 });
    await menu.locator('text=Live Triage').click();
    await expect(projectWindow.locator('text=Live Urgent').first()).toBeVisible({
      timeout: 20000,
    });

    // CLI: add a column to the open board
    const colRes = await patch({
      operation: 'addColumn',
      boardId,
      column: { name: 'Live Blocked', filter: { blockerFilter: ['has-uncompleted'] } },
    });
    expect(colRes.statusCode).toBe(200);
    await expect(projectWindow.locator('text=Live Blocked').first()).toBeVisible({
      timeout: 20000,
    });

    // CLI: rename the board
    const renameRes = await patch({
      operation: 'updateBoard',
      boardId,
      updates: { name: 'Live Triage Renamed' },
    });
    expect(renameRes.statusCode).toBe(200);
    await expect(projectWindow.locator('text=Live Triage Renamed').first()).toBeVisible({
      timeout: 20000,
    });

    // CLI: delete it again; the selector falls back to the remaining board
    const delRes = await patch({ operation: 'removeBoard', boardId });
    expect(delRes.statusCode).toBe(200);
    await expect(projectWindow.locator('text=Live Triage Renamed')).toHaveCount(0, {
      timeout: 20000,
    });
    menu = await openMenu();
    await expect(menu.locator('text=Main Board')).toBeVisible();
  });
});
